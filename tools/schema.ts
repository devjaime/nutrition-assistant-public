/** Exact shape of a household. Rejects misspelled fields instead of ignoring them. */
import { z } from "zod";
import { WEEKDAYS } from "../engine/budget.ts";
import { CONDITIONS, type Condition } from "../engine/conditions.ts";
import { T, TextError } from "../engine/i18n.ts";
import { LAB_TESTS, type LabTest } from "../engine/labs.ts";

const date = z.iso.date().describe("YYYY-MM-DD");
export const ALLERGENS = ["gluten", "milk", "egg", "peanut", "tree_nuts", "soy", "fish", "sesame"] as const;
export const STORES = ["jumbo", "santaisabel", "lider"] as const;
const allergen = z.enum(ALLERGENS);
export const MealId = z.enum(["breakfast", "lunch", "dinner", "snack"]);
export const SYMPTOMS = ["hunger", "headache", "fatigue", "dizziness", "nausea", "other_discomfort", "off_plan"] as const;
const redFlag = z.enum(["fainting", "confusion", "chest_pain", "one_sided_weakness", "sudden_headache", "persistent_vomiting", "seizure"]);

export const LogEntry = z.strictObject({ date, kind: z.enum(SYMPTOMS), redFlags: z.array(redFlag).optional(), approxKcal: z.number().min(0).max(6000).optional().describe("Only for off_plan") });
export const LabResult = z.strictObject({
  test: z.enum(Object.keys(LAB_TESTS) as [LabTest, ...LabTest[]]), value: z.number(), date,
  confirmed: z.boolean().describe("true only if the person checked the value against their report"),
});
export const Person = z.strictObject({
  name: z.string().min(1), age: z.number(), sex: z.enum(["female", "male"]), weightKg: z.number(), heightCm: z.number(),
  activity: z.enum(["low", "moderate", "high"]),
  objective: z.enum(["maintain", "lose", "gain"]).optional(), targetWeightKg: z.number().optional(),
  tastes: z.array(z.enum(["vegetables", "meats", "fat", "desserts", "sweet", "savory"])).optional(),
  favorites: z.array(z.string().trim().min(2).max(40)).max(30).optional().describe("Foods or dishes they like, in everyday English or Spanish: lentils, papas fritas, avocado, pescado"),
  noDiet: z.boolean().optional().describe("true = regular diet, no nutrition goals"),
  diet: z.enum(["omnivore", "vegetarian", "vegan"]).optional(), allergies: z.array(allergen).optional(),
  avoid: z.array(z.string()).optional().describe("Ids of foods they do not eat, for example pork or broccoli"),
  conditions: z.array(z.enum(Object.keys(CONDITIONS) as [Condition, ...Condition[]])).optional(),
  usesHypoglycemics: z.boolean().optional().describe("Insulin or other medication that can lower blood sugar too much. Leave out if unknown"),
  medications: z.array(z.string().trim().min(3).max(60)).max(20).optional().describe("Names of the medications they take, for example metformin. The engine only uses the ones it knows and reports the rest"),
  pending: z.array(z.string().trim().min(2).max(200)).max(20).optional().describe("Facts the person has not confirmed yet. Do not take them as true"),
  labs: z.array(LabResult).optional(), logs: z.array(LogEntry).optional(),
  professionalGoals: z.strictObject({
    kcal: z.number(), proteinG: z.number().optional(), sodiumMaxMg: z.number().optional(),
    carbsPerMealG: z.strictObject({ breakfast: z.number(), lunch: z.number(), dinner: z.number(), snack: z.number() }).partial().optional(),
  }).optional().describe("Only what a nutritionist or doctor set"),
  weighIns: z.array(z.strictObject({ date, kg: z.number() })).optional(), eatenKcal: z.number().optional(),
});
export const Month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).describe("YYYY-MM");
const budget = z.number().int().positive().max(100_000_000);
export const BudgetChange = z.strictObject({ month: Month, amount: budget.describe("Chilean pesos a month"), once: z.boolean().optional().describe("true = only that month. Otherwise, from that month on") });
export const FamilyMeal = z.strictObject({
  kind: z.enum(["out", "delivery"]), day: z.enum(WEEKDAYS), meal: z.enum(["lunch", "dinner"]),
  times: z.number().int().min(1).max(4).describe("How many times every 4 weeks"), cost: z.number().int().positive().max(5_000_000).describe("What the whole family pays each time, in Chilean pesos"),
});
export const Household = z.strictObject({
  people: z.array(Person).min(1).max(10), monthlyBudget: z.number().describe("Chilean pesos per month"),
  budgetChanges: z.array(BudgetChange).max(60).optional().describe("Budgets that differ in some months"),
  familyMeals: z.array(FamilyMeal).max(6).optional().describe("Meals out or ordered for the whole family, for example Sunday lunch. Their cost comes out of the budget"),
  today: date.optional(), stores: z.array(z.enum(STORES)).optional(),
  pantry: z.record(z.string(), z.union([z.number(), z.strictObject({ grams: z.number(), weeks: z.number().describe("How many more weeks it keeps") })])).optional().describe("Grams already at home, by food id"),
  seed: z.number().int().optional(), cooking: z.enum(["shared", "flexible", "individual"]).optional(),
  readyMealsPerWeek: z.number().int().min(0).max(7).optional(), ordersPerWeek: z.number().int().min(0).max(7).optional(),
  restaurantDishes: z.array(z.strictObject({
    name: z.string(), restaurant: z.string(), app: z.string().optional(), price: z.number(), kcal: z.number(), meal: MealId.optional(),
    nutrition: z.strictObject({ protein: z.number(), fat: z.number(), saturated: z.number(), carbs: z.number(), fiber: z.number(), sodium: z.number() }).partial().optional(),
    produceG: z.number().optional(), forPeople: z.array(z.string()).optional(),
  })).optional(),
  ownPrices: z.array(z.strictObject({ food: z.string(), store: z.string(), name: z.string(), grams: z.number(), price: z.number(), url: z.string().default(""), capturedAt: z.string() })).optional(),
});
export type HouseholdJson = z.infer<typeof Household>;

/** Zod's own messages come in the reader's language too. */
export function issues(e: z.ZodError, sep = "; ", bullet = "") {
  const list = (lang: "en" | "es") => { const say = z.locales[lang]().localeError; return e.issues.map((i) => { const m = say(i as never); return `${bullet}${i.path.join(".") || "*"}: ${typeof m === "string" ? m : m?.message ?? i.message}`; }).join(sep); };
  return T(list("en"), list("es"));
}
export function parseHousehold(x: unknown): HouseholdJson {
  const r = Household.safeParse(x);
  if (!r.success) { const t = issues(r.error, "\n", "- "); throw new TextError(T(`The household has data that does not fit:\n${t.en}`, `El hogar tiene datos que no calzan:\n${t.es}`)); }
  return r.data;
}
