/** Made-up random households, with combinations nobody would think of by hand. Same seed, same households. */
import { same, TextError, type Text } from "../engine/i18n.ts";
import { random } from "../engine/menu.ts";
import { buildPlan, type Household } from "../engine/plan.ts";
import type { Catalog } from "../engine/types.ts";
import type { HouseholdJson } from "./schema.ts";
import { audit } from "./audit.ts";

export function randomHousehold(seed: number, today: string): HouseholdJson {
  const r = random(seed * 104729 + 3), prob = (x: number) => r() < x, between = (a: number, b: number) => a + r() * (b - a);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)], several = <T,>(xs: readonly T[], x: number) => xs.filter(() => prob(x));
  const daysAgo = (d: number) => new Date(Date.parse(today) - d * 864e5).toISOString().slice(0, 10);
  const people = Array.from({ length: 1 + Math.floor(r() * r() * 7) }, (_, i): HouseholdJson["people"][number] => {
    const age = i && prob(0.4) ? Math.floor(between(2, 18)) : Math.floor(between(18, 90)), cm = Math.round(age >= 16 ? between(148, 190) : 82 + age * 5.6 + between(-6, 8));
    const bmi = age >= 16 ? between(17, 42) : between(14, 23), weightKg = Math.max(9, Math.round(bmi * (cm / 100) ** 2 * 10) / 10);
    return {
      name: `P${i + 1}`, age, sex: pick(["female", "male"]), weightKg, heightCm: cm, activity: pick(["low", "low", "moderate", "high"]),
      ...(prob(0.35) && { targetWeightKg: Math.round(weightKg * between(0.7, 1.15)) }), ...(prob(0.15) && { noDiet: true }),
      tastes: several(["vegetables", "meats", "fat", "desserts", "sweet", "savory"], 0.15), diet: pick(["omnivore", "omnivore", "omnivore", "omnivore", "vegetarian", "vegan"]),
      favorites: several(["lentils", "avena", "tallarines", "fish", "avocado", "yogurt", "huevos", "fruit", "sushi", "ceviche"], 0.12),
      allergies: several(["gluten", "milk", "egg", "peanut", "tree_nuts", "soy", "fish"], 0.05), avoid: several(["pork", "broccoli", "avocado", "tuna", "lentils"], 0.05),
      conditions: several(["overweight", "prediabetes", "diabetes", "hypertension", "high_cholesterol", "celiac", "lactose_intolerance", "kidney_disease", "pregnancy", "breastfeeding", "eating_disorder", "other"], 0.05),
      medications: several(["metformin", "insulin", "glibenclamida", "losartan"], 0.06),
      ...(prob(0.4) && { usesHypoglycemics: prob(0.4) }),
      ...(prob(0.12) && { professionalGoals: { kcal: Math.round(between(1300, 2600)), proteinG: Math.round(between(50, 110)), ...(prob(0.6) && { carbsPerMealG: { breakfast: 45, lunch: 60, dinner: 50, snack: 20 } }) } }),
      ...(prob(0.25) && { labs: [{ test: pick(["fasting_glucose", "hba1c", "ldl", "triglycerides", "egfr"]), value: Math.round(between(4, 220) * 10) / 10, date: daysAgo(Math.floor(between(0, 500))), confirmed: prob(0.9) }] }),
      ...(prob(0.35) && { logs: Array.from({ length: 1 + Math.floor(r() * 6) }, () => ({ kind: pick(["hunger", "hunger", "headache", "fatigue", "dizziness", "off_plan"]), date: daysAgo(Math.floor(between(0, 20))), ...(prob(0.06) && { redFlags: ["fainting" as const] }) })) }),
    };
  });
  return {
    people, today, monthlyBudget: Math.round(people.length * between(70000, 260000)), seed: 1 + Math.floor(r() * 1000), cooking: pick(["shared", "flexible", "individual"]),
    readyMealsPerWeek: pick([0, 0, 1, 2]), ordersPerWeek: pick([0, 0, 1, 2]), ...(prob(0.2) && { stores: [pick(["jumbo", "santaisabel"])] }), ...(prob(0.3) && { pantry: { rice: 1000, lentils: 500, sunflower_oil: 400 } }),
    ...(prob(0.35) && { familyMeals: [{ kind: "out", day: pick(["saturday", "sunday"]), meal: "lunch", times: pick([1, 2, 4]), cost: Math.round(people.length * between(8000, 20000)) }, ...(prob(0.5) ? [{ kind: "delivery" as const, day: "friday" as const, meal: "dinner" as const, times: 2, cost: Math.round(people.length * between(5000, 12000)) }] : [])] }),
    ...(prob(0.25) && { budgetChanges: [{ month: today.slice(0, 7), amount: Math.round(people.length * between(70000, 260000)), once: prob(0.5) }] }),
    restaurantDishes: [{ name: "Pollo con papas", restaurant: "Place A", price: 5990, kcal: 950 }, { name: "Vegan bowl", restaurant: "Place B", price: 6990, kcal: 600, forPeople: ["P1", "P3"], nutrition: { protein: 20, fat: 20, saturated: 3, carbs: 80, fiber: 12, sodium: 700 } }],
  };
}

export interface Finding { seed: number; kind: "failure" | "error"; detail: Text[] }
export interface Trial { households: number; hasMenu: number; withoutMenu: number; notAffordable: number; noRecipes: { seed: number; detail: Text }[]; findings: Finding[]; seconds: number }

export function randomTest(catalog: Catalog, n: number, from: number, today: string, progress?: (i: number) => void): Trial {
  const t = Date.now(), out: Trial = { households: n, hasMenu: 0, withoutMenu: 0, notAffordable: 0, noRecipes: [], findings: [], seconds: 0 };
  for (let i = 0; i < n; i++) {
    const seed = from + i, h = randomHousehold(seed, today) as Household;
    try {
      const p = buildPlan(catalog, h, { steps: 4000 + 2000 * h.people.length });
      if (p.days.length) out.hasMenu++; else out.withoutMenu++;
      if (!p.affordable) out.notAffordable++;
      const f = audit(catalog, h, p);
      if (f.length) out.findings.push({ seed, kind: "failure", detail: f });
    } catch (e) {
      const text = e instanceof TextError ? e.text : same((e as Error).message);
      if (/recipes left for/.test(text.en)) out.noRecipes.push({ seed, detail: text }); else out.findings.push({ seed, kind: "error", detail: [text] });
    }
    progress?.(i + 1);
  }
  out.seconds = Math.round((Date.now() - t) / 100) / 10;
  return out;
}
