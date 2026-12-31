/** Writes docs/cases.md: made-up households for a nutritionist to review. */
import fs from "node:fs";
import { buildPlan, type Household } from "../engine/plan.ts";
import { catalog } from "../tools/households.ts";

const a = { name: "Person A", age: 38, sex: "female", weightKg: 66, heightCm: 162, activity: "low" } as const;
const b = { name: "Person B", age: 40, sex: "male", weightKg: 95, heightCm: 174, activity: "moderate", targetWeightKg: 80 } as const;
const c = { name: "Person C", age: 8, sex: "female", weightKg: 27, heightCm: 128, activity: "moderate" } as const;
const d = { name: "Person D", age: 14, sex: "male", weightKg: 54, heightCm: 164, activity: "moderate" } as const;
const e = { name: "Person E", age: 70, sex: "female", weightKg: 72, heightCm: 155, activity: "low" } as const;

const cases: [string, Household][] = [
  ["Adult living alone, no conditions", { people: [a], monthlyBudget: 160000 }],
  ["Obesity, prediabetes and high blood pressure, wants to lose weight", { people: [{ ...b, conditions: ["overweight", "prediabetes", "hypertension"] }], monthlyBudget: 260000 }],
  ["Diabetes without insulin and high cholesterol, age 70", { people: [{ ...e, conditions: ["diabetes", "high_cholesterol"], usesHypoglycemics: false }], monthlyBudget: 220000 }],
  ["Diabetes with insulin and goals from the care team", { people: [{ ...b, conditions: ["diabetes"], usesHypoglycemics: true, professionalGoals: { kcal: 1900, proteinG: 90, carbsPerMealG: { breakfast: 45, lunch: 60, dinner: 50, snack: 20 } } }], monthlyBudget: 260000 }],
  ["Celiac disease", { people: [{ ...a, conditions: ["celiac"] }], monthlyBudget: 200000 }],
  ["Family of four: one eats a regular diet and another is vegetarian", { people: [a, { ...b, noDiet: true }, c, { ...d, diet: "vegetarian" }], monthlyBudget: 560000, readyMealsPerWeek: 1 }],
];

const n = (x: number) => Math.round(x).toLocaleString("en-US");
let md = "# Cases for a nutritionist to review\n\nMade-up people. Generated with `node tests/cases.ts`. Questions: are the goals right? Are the menus reasonable? Do the notices say what they should?\n";
for (const [title, household] of cases) {
  const p = buildPlan(catalog, { ...household, today: "2026-12-30" });
  md += `\n## ${title}\n\nBudget $${n(p.monthlyBudget)}, estimated cost $${n(p.monthlyCost)} a month${p.affordable ? "" : " (not enough)"}.\n\n| Person | | kcal | Protein g | Fiber g | Sodium mg | Saturated % | Carbohydrates % | Fruit and vegetables g |\n|---|---|---|---|---|---|---|---|---|\n`;
  for (const r of p.summary) {
    const m = p.goals.find((x) => x.name === r.name)!, y = r.average;
    if (!m.regular) md += `| ${r.name} | goal | ${n(m.kcal)} | ${m.proteinMinG} | ${m.fiberMinG} | ${n(m.sodiumMaxMg)} | ${Math.round(m.saturatedMax * 100)} | ${m.carbsMax ? Math.round(m.carbsMax * 100) : ""} | ${m.produceMinG} |\n`;
    md += `| ${r.name} | menu | ${n(y.kcal)} | ${n(y.protein)} | ${n(y.fiber)} | ${n(y.sodium)} | ${((y.saturated * 900) / y.kcal).toFixed(1)} | ${n((y.carbs * 400) / y.kcal)} | ${n(y.produce)} |\n`;
  }
  for (const r of p.summary) {
    md += `\n**${r.name}, first week**\n\n| Day | Breakfast | Lunch | Dinner | Snack |\n|---|---|---|---|---|\n`;
    p.days.slice(0, 7).forEach((x, i) => {
      const dishes = x.meals.map((y) => y.perPerson.find((q) => q.name === r.name)!.dish);
      md += `| ${i + 1} | ${dishes.map((z) => `${z.name.en} (${z.kcal} kcal, ${z.carbsG} g carb.)`).join(" | ")} |\n`;
    });
  }
  if (p.notices.length) md += `\nNotices:\n${p.notices.map((x) => `- ${x.en}`).join("\n")}\n`;
}
fs.writeFileSync(new URL("../docs/cases.md", import.meta.url), md);
