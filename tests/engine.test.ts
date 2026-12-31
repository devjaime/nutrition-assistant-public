import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { computeGoals, type Person } from "../engine/goals.ts";
import { interpret, type LabTest } from "../engine/labs.ts";
import { adjust } from "../engine/followup.ts";
import { buyWeek, monthCost, initialPantry } from "../engine/shopping.ts";
import { buildPlan, type Household, type Plan } from "../engine/plan.ts";
import { findFavorite } from "../engine/favorites.ts";
import { withChanges } from "../engine/catalog.ts";
import { isText, localize } from "../engine/i18n.ts";
import { leftovers } from "../engine/pantry.ts";
import type { Catalog } from "../engine/types.ts";

const TODAY = "2027-01-15";
const load = (n: string) => JSON.parse(fs.readFileSync(new URL(`../engine/data/${n}.json`, import.meta.url), "utf8"));
const catalog: Catalog = { foods: load("foods"), products: load("products"), recipes: load("recipes") };
const recipe = new Map(catalog.recipes.map((r) => [r.id, r]));
const ana: Person = { name: "Ana", age: 38, sex: "female", weightKg: 66, heightCm: 162, activity: "low" };
const luis: Person = { name: "Luis", age: 40, sex: "male", weightKg: 95, heightCm: 174, activity: "moderate", targetWeightKg: 80 };
const daughter: Person = { name: "Eva", age: 8, sex: "female", weightKg: 27, heightCm: 128, activity: "moderate" };
const labResult = (test: LabTest, value: number, extraFields = {}) => ({ test, value, date: "2026-12-01", confirmed: true, ...extraFields });
const entry = (kind: any, day: number, extraFields = {}) => ({ kind, date: `2027-01-${day}`, ...extraFields });
const plan = (h: Partial<Household>) => buildPlan(catalog, { people: [ana], monthlyBudget: 200000, today: TODAY, ...h });
const dishes = (p: Plan, name: string) => p.days.flatMap((d) => d.meals.flatMap((c) => c.perPerson.filter((x) => x.name === name).map((x) => x.dish)));
const allergens = (id: string) => Object.keys(recipe.get(id)?.ingredients ?? {}).flatMap((i) => catalog.foods[i].allergens);

test("Mifflin-St Jeor matches a case worked out by hand", () => {
  assert.equal(computeGoals(ana, TODAY).restingKcal, Math.round(660 + 1012.5 - 190 - 161));
});

test("losing weight respects the deficit cap and the floor", () => {
  const m = computeGoals(luis, TODAY);
  assert.equal(m.objective, "lose");
  assert.ok(m.expenditureKcal - m.kcal <= 505 && m.kcal >= 1500);
  assert.equal(m.firstTargetKg, 90.3);
  const small = computeGoals({ ...ana, weightKg: 60, heightCm: 150, age: 70, objective: "lose" }, TODAY);
  assert.ok(small.kcal >= 1200 && small.kcal >= small.restingKcal - 5);
});

test("no weight goals for minors or at low weight", () => {
  assert.equal(computeGoals({ ...daughter, objective: "lose" }, TODAY).objective, "maintain");
  assert.equal(computeGoals({ ...ana, weightKg: 47, objective: "lose" }, TODAY).objective, "maintain");
});

test("conditions that need a professional get no menu of their own", () => {
  for (const c of ["kidney_disease", "pregnancy", "breastfeeding", "eating_disorder", "other"] as const) assert.equal(computeGoals({ ...ana, conditions: [c] }, TODAY).hasMenu, false, c);
  const mp = { kcal: 2200, proteinG: 80 };
  const e = computeGoals({ ...ana, conditions: ["pregnancy"], professionalGoals: mp }, TODAY);
  assert.deepEqual([e.hasMenu, e.kcal, e.origin], [true, 2200, "professional"]);
  assert.equal(computeGoals({ ...ana, conditions: ["kidney_disease"], professionalGoals: mp }, TODAY).hasMenu, false);
  assert.equal(computeGoals({ ...ana, conditions: ["eating_disorder"] }, TODAY).bmi, null);
});

test("diabetes: asks about medication, and with insulin requires the care team's goals", () => {
  const d: Person = { ...luis, conditions: ["diabetes"] };
  assert.equal(computeGoals(d, TODAY).hasMenu, false);
  assert.equal(computeGoals({ ...d, usesHypoglycemics: false }, TODAY).hasMenu, true);
  assert.equal(computeGoals({ ...d, usesHypoglycemics: true }, TODAY).hasMenu, false);
  assert.equal(computeGoals({ ...d, usesHypoglycemics: true, professionalGoals: { kcal: 2000 } }, TODAY).hasMenu, false);
  const m = computeGoals({ ...d, usesHypoglycemics: true, professionalGoals: { kcal: 2000, carbsPerMealG: { breakfast: 45, lunch: 60, dinner: 50, snack: 20 } } }, TODAY);
  assert.deepEqual([m.hasMenu, m.kcal, m.objective], [true, 2000, "maintain"]);
  assert.equal(computeGoals({ ...daughter, conditions: ["diabetes"], usesHypoglycemics: false }, TODAY).hasMenu, false);
});

test("several conditions combine with the strictest rule", () => {
  const m = computeGoals({ ...luis, conditions: ["prediabetes", "hypertension", "high_cholesterol", "celiac"] }, TODAY);
  assert.deepEqual([m.saturatedMax, m.sodiumIdealMg, m.carbsMax], [0.06, 1500, 0.45]);
  assert.deepEqual(m.avoidAllergens, ["gluten"]);
});

test("labs: ranges and edges", () => {
  const level = (a: LabTest, v: number) => interpret([labResult(a, v)], ana, TODAY).readings[0].level;
  assert.deepEqual([69, 99, 100, 125, 126, 250].map((v) => level("fasting_glucose", v)), ["see_doctor_soon", "clear", "follow_up", "follow_up", "see_doctor", "see_doctor_soon"]);
  assert.deepEqual([5.6, 5.7, 6.4, 6.5].map((v) => level("hba1c", v)), ["clear", "follow_up", "follow_up", "see_doctor"]);
  assert.deepEqual([99, 100, 190].map((v) => level("ldl", v)), ["clear", "follow_up", "see_doctor"]);
  assert.equal(level("triglycerides", 500), "see_doctor_soon");
});

test("labs: only confirmed, possible, current, and the latest one", () => {
  const read = (xs: any[], p = ana) => interpret(xs, p, TODAY);
  assert.equal(read([labResult("hba1c", 6, { confirmed: false })]).readings.length, 0);
  assert.equal(read([labResult("hba1c", 60)]).readings.length, 0);
  assert.equal(read([labResult("hba1c", 6, { date: "2025-01-01" })]).readings.length, 0);
  assert.equal(read([labResult("hba1c", 6, { date: "2026-06-01" }), labResult("hba1c", 5.2)]).readings[0].value, 5.2);
  assert.equal(read([labResult("hba1c", 6)], daughter).guidelines.length, 0);
});

test("labs: adjust the guideline, and in the diabetes or kidney range they stop the menu", () => {
  assert.deepEqual(computeGoals({ ...ana, labs: [labResult("hba1c", 6)] }, TODAY).guidelines, ["prediabetes"]);
  assert.equal(computeGoals({ ...ana, labs: [labResult("hba1c", 7)] }, TODAY).hasMenu, false);
  assert.equal(computeGoals({ ...ana, labs: [labResult("hba1c", 7)], usesHypoglycemics: false }, TODAY).hasMenu, true);
  assert.equal(computeGoals({ ...ana, labs: [labResult("egfr", 50)], professionalGoals: { kcal: 1800 } }, TODAY).hasMenu, false);
});

test("hunger and discomfort never lower the energy", () => {
  const base = computeGoals(luis, TODAY).kcal;
  const withIt = (logs: any[]) => computeGoals({ ...luis, logs }, TODAY).kcal;
  assert.equal(withIt([entry("hunger", 14)]), base);
  const two = withIt([entry("hunger", 13), entry("hunger", 14)]), four = withIt([11, 12, 13, 14].map((d) => entry("hunger", d)));
  assert.ok(base < two && two < four);
  assert.ok(withIt([entry("headache", 14)]) > base);
  assert.equal(withIt([entry("off_plan", 14, { approxKcal: 1500 })]), base);
  assert.ok(withIt([10, 11, 12, 13].map((d) => entry("off_plan", d))) > base);
});

test("red flags and possible low blood sugar lead to asking for help", () => {
  const a = adjust([entry("dizziness", 14, { redFlags: ["fainting"] })], TODAY);
  assert.ok(a.urgent && a.messages[0].en.includes("131") && a.messages[0].es.includes("131"));
  const b = adjust([entry("headache", 14)], TODAY, { hypoglycemics: true });
  assert.ok(b.urgent && b.extra === 0 && b.messages[0].es.includes("glucosa"));
});

test("shopping covers what is missing, uses the pantry and does not carry over expired food", () => {
  const d: Catalog = { ...catalog, products: [{ food: "tomato", store: "x", name: "1 kg", grams: 1000, price: 1000, url: "", capturedAt: "" }] };
  const des = initialPantry(d, { tomato: 500 }), ap = d.foods.tomato.edible;
  assert.equal(buyWeek(d, new Map([["tomato", 400 * ap]]), des, 0).total, 0);
  assert.equal(buyWeek(d, new Map([["tomato", 1100 * ap]]), des, 1).total, 2000);
  assert.equal(buyWeek(d, new Map([["tomato", 800 * ap]]), des, 2).total, 1000, "tomatoes keep for a week");
});

const family: Household = {
  people: [{ ...ana, conditions: ["celiac"] }, { ...luis, conditions: ["prediabetes", "hypertension"] }, { ...daughter, diet: "vegetarian", allergies: ["peanut"] }],
  monthlyBudget: 420000, today: TODAY, readyMealsPerWeek: 1, ordersPerWeek: 1,
  restaurantDishes: [{ name: "Pollo con papas", restaurant: "Place", price: 5990, kcal: 700, forPeople: ["Luis"] }, { name: "Ensalada grande", restaurant: "Place", price: 5490, kcal: 550, forPeople: ["Ana", "Luis"], nutrition: { protein: 30, fat: 25, saturated: 5, carbs: 45, fiber: 9, sodium: 600 } }],
};
const pf = buildPlan(catalog, family);

test("each person gets dishes they can eat", () => {
  assert.ok(dishes(pf, "Ana").every((x) => !allergens(x.recipe).includes("gluten")));
  assert.ok(dishes(pf, "Ana").every((x) => x.kind !== "bought"));
  assert.ok(dishes(pf, "Eva").every((x) => x.kind !== "order" && !allergens(x.recipe).includes("peanut")
    && Object.keys(recipe.get(x.recipe)!.ingredients).every((i) => ["plant", "dairy", "egg"].includes(catalog.foods[i].origin))));
  assert.ok(dishes(pf, "Luis").every((x) => x.name.en !== "Pollo con papas"), "with a condition, dishes with estimated nutrition are not used");
});

test("menus differ per person, meet the energy goal and fit the budget", () => {
  const ids = (n: string) => dishes(pf, n).map((x) => x.recipe).join();
  assert.notEqual(ids("Ana"), ids("Luis"));
  assert.ok(pf.affordable && pf.monthlyCost <= 420000);
  for (const r of pf.summary) assert.ok(r.meets.energy && r.meets.protein && r.meets.produce && r.meets.sodium, JSON.stringify(r));
});

test("what is cooked is the sum of what each person eats, and the list covers it", () => {
  for (const d of pf.days) for (const c of d.meals) {
    const addUp = (xs: { ingredients: { grams: number }[] }[]) => xs.flatMap((x) => x.ingredients).reduce((s, i) => s + i.grams, 0);
    assert.ok(Math.abs(addUp(c.cook) - addUp(c.perPerson.map((x) => x.dish))) < 3);
  }
  assert.equal(pf.purchases.flatMap((c) => c.unavailable).length, 0);
  const total = pf.purchases.reduce((s, c) => s + c.total, 0) + pf.orders.reduce((s, x) => s + x.cost, 0);
  assert.ok(Math.abs(total * (365 / 12 / 28) - pf.monthlyCost) < 2);
});

test("someone without a diet eats regular food: they count in the cost and their allergies are respected", () => {
  const regular: Person = { ...luis, noDiet: true, allergies: ["egg"], conditions: ["prediabetes"] };
  const m = computeGoals(regular, TODAY);
  assert.deepEqual([m.objective, m.regular, m.hasMenu, m.carbsMax], ["maintain", true, true, null]);
  assert.equal(m.kcal, Math.round(m.expenditureKcal / 10) * 10);
  assert.equal(computeGoals({ ...regular, conditions: ["kidney_disease"] }, TODAY).hasMenu, false);
  const together = plan({ people: [ana, regular], monthlyBudget: 420000 }), solo = plan({});
  assert.ok(together.monthlyCost > solo.monthlyCost * 1.5);
  assert.ok(dishes(together, "Luis").every((x) => !allergens(x.recipe).includes("egg")));
  assert.deepEqual(Object.keys(together.summary[1].meets), ["energy"]);
});

test("tastes tilt the menu without breaking goals or allergies", () => {
  const withIt = (tastes: any[]) => plan({ people: [{ ...ana, tastes, allergies: ["peanut"] }], monthlyBudget: 230000 });
  const tally = (p: Plan, ok: (id: string) => boolean) => p.days.flatMap((d) => d.meals.filter((c) => c.meal === "lunch" || c.meal === "dinner").map((c) => c.perPerson[0].dish.recipe)).filter(ok).length;
  const meat = (id: string) => Object.keys(recipe.get(id)!.ingredients).some((i) => ["poultry", "meat", "fish"].includes(catalog.foods[i].origin));
  const base = withIt([]), meats = withIt(["meats"]), sweet = withIt(["sweet"]), savory = withIt(["savory"]);
  assert.ok(tally(meats, meat) > tally(base, meat));
  const withBread = (p: Plan) => dishes(p, "Ana").filter((x, i) => i % 4 === 0 && ["marraqueta", "wholemeal_bread", "egg"].some((k) => k in recipe.get(x.recipe)!.ingredients)).length;
  assert.ok(withBread(savory) > withBread(sweet));
  for (const p of [meats, sweet, savory]) {
    assert.ok(p.affordable && Object.values(p.summary[0].meets).every(Boolean), JSON.stringify(p.summary));
    assert.ok(dishes(p, "Ana").every((x) => !allergens(x.recipe).includes("peanut")));
  }
});

test("favorites: recognizes everyday words in both languages and reports what it does not know", () => {
  const n = (t: string) => findFavorite(catalog, t).recipes;
  assert.ok(["lentils", "palta", "Paltas", "aceite oliva", "avena", "papas fritas", "carnes rojas", "nueces", "sushi", "salmón", "huevos", "atún en lata", "porotos", "yogurt", "French fries", "red meat", "strawberries", "canned tuna", "whole wheat bread", "cheese", "desserts", "fish"].every((t) => n(t).size > 0));
  assert.ok([...n("carnes rojas")].every((id) => ["beef_round", "ground_beef"].some((k) => k in recipe.get(id)!.ingredients)));
  assert.ok([...n("papas fritas")].every((id) => /papas fritas/i.test(recipe.get(id)!.name.es)));
  for (const [en, es] of [["tomatoes", "tomate"], ["red meat", "carnes rojas"], ["French fries", "papas fritas"], ["bread", "pan"], ["fruit", "frutas"]]) assert.deepEqual(n(en), n(es), en);
  assert.equal(n("ceviche").size, 0); assert.equal(n("de la").size, 0);
});

test("favorites show up every week without breaking allergies, diet or budget", () => {
  const favorites = ["lentils", "avocado", "oats", "carnes rojas", "tallarines", "ceviche"];
  const p = plan({ people: [{ ...ana, favorites }], monthlyBudget: 230000 }), days = Object.fromEntries(p.summary[0].favorites.map((f) => [f.name, f.daysPerWeek]));
  assert.ok(p.affordable && Object.values(p.summary[0].meets).every(Boolean), JSON.stringify(p.summary));
  assert.ok(days.lentils >= 1.5 && days.avocado >= 2.5 && days.oats >= 2 && days["carnes rojas"] >= 1.5 && days.tallarines >= 1.5, JSON.stringify(days));
  assert.ok(p.notices.some((a) => a.es.includes("no pudimos incluir ceviche") && a.en.includes("could not include ceviche")));
  const v = plan({ people: [{ ...ana, diet: "vegetarian", favorites }], monthlyBudget: 230000 });
  assert.ok(dishes(v, "Ana").every((x) => Object.keys(recipe.get(x.recipe)!.ingredients).every((i) => ["plant", "dairy", "egg"].includes(catalog.foods[i].origin))));
  assert.ok(v.notices.some((a) => a.es.includes("carnes rojas, ceviche")));
});

test("lactose intolerance: lactose-free dairy; with a milk allergy, none", () => {
  const p = plan({ people: [{ ...ana, conditions: ["lactose_intolerance"], favorites: ["yogurt"] }, { ...luis, allergies: ["milk"] }, daughter], monthlyBudget: 450000 });
  assert.ok(dishes(p, "Ana").every((x) => !allergens(x.recipe).includes("lactose")));
  assert.ok(dishes(p, "Ana").some((x) => allergens(x.recipe).includes("milk")));
  assert.ok(dishes(p, "Luis").every((x) => !allergens(x.recipe).includes("milk")));
  assert.ok(dishes(p, "Eva").every((x) => !recipe.get(x.recipe)!.lactoseFree));
  // Bread made with whey does not work, even if bread naturally has none.
  const brands = new Map(catalog.products.map((x) => [x.name, x.allergens ?? []]));
  assert.ok(p.purchases.flatMap((s) => s.lines).every((i) => !(brands.get(i.product) ?? []).includes("lactose") || catalog.foods[i.food].group === "dairy"));
});

test("with prediabetes or diabetes no cake or jelly is offered", () => {
  const p = plan({ people: [{ ...ana, conditions: ["prediabetes"], favorites: ["dulces"] }], monthlyBudget: 260000 });
  assert.ok(dishes(p, "Ana").every((x) => !["pound_cake", "jelly"].some((k) => k in recipe.get(x.recipe)!.ingredients)));
});

test("medications: metformin alone allows the menu, insulin asks for the care team's goals, and unknown ones are reported", () => {
  const withIt = (medications: string[], extraFields = {}) => computeGoals({ ...ana, conditions: ["diabetes"], medications, ...extraFields }, TODAY);
  assert.ok(withIt(["Metformina 850 mg"]).hasMenu);
  assert.ok(!withIt(["metformina", "insulina glargina"]).hasMenu);
  assert.ok(!withIt(["insulina"], { usesHypoglycemics: false }).hasMenu); // the medication overrides a "no"
  assert.ok(!withIt(["metformina", "xyz"]).hasMenu);
  assert.ok(withIt(["metformina", "xyz"]).notices.some((a) => a.en.includes("do not know these medications: xyz")));
  assert.deepEqual(computeGoals({ ...luis, pending: ["la actividad"] }, TODAY).pending, ["la actividad"]);
});

test("variety: the example family does not eat legumes or oats almost every day", () => {
  const h = JSON.parse(fs.readFileSync(new URL("../examples/family.json", import.meta.url), "utf8")), p = buildPlan(catalog, { ...h, today: TODAY });
  assert.ok(p.affordable);
  assert.ok(p.summary.every((r) => Object.values(r.meets).every(Boolean)), JSON.stringify(p.summary.map((r) => r.meets)));
  const legume = (id: string) => Object.entries(recipe.get(id)?.ingredients ?? {}).reduce((s, [i, g]) => s + (catalog.foods[i].group === "legume" ? g : 0), 0) >= 40;
  for (const x of h.people) {
    const ps = dishes(p, x.name), perWeek = (ok: (id: string) => boolean, meals: number[]) => ps.filter((y, i) => meals.includes(i % 4) && ok(y.recipe)).length / 4;
    assert.ok(perWeek(legume, [1, 2]) <= (x.diet === "vegetarian" ? 8 : 5), x.name);
    assert.ok(perWeek((id) => "oats" in (recipe.get(id)?.ingredients ?? {}), [0]) <= 3.5, x.name);
  }
});

test("same input, same plan", () => {
  assert.deepEqual(buildPlan(catalog, { ...family, people: [ana] }), buildPlan(catalog, { ...family, people: [ana] }));
});

test("if the budget is not enough, it says so and by how much", () => {
  const p = plan({ monthlyBudget: 40000 });
  assert.equal(p.affordable, false);
  assert.equal(p.monthlyShortfall, p.monthlyCost - 40000);
  assert.ok(p.notices[0].es.includes("no alcanza"));
});

test("whoever needs a professional is left out of the menu and the purchases, and a notice says so", () => {
  const p = plan({ people: [ana, { ...luis, conditions: ["kidney_disease"] }] });
  assert.equal(dishes(p, "Luis").length, 0);
  assert.ok(p.notices[0].en.includes("Luis"));
  assert.equal(plan({ people: [{ ...ana, conditions: ["other"] }] }).days.length, 0);
});

test("carbohydrates per meal set by the care team", () => {
  const g = { breakfast: 50, lunch: 65, dinner: 55, snack: 20 };
  const p = plan({ monthlyBudget: 260000, people: [{ ...luis, conditions: ["diabetes"], usesHypoglycemics: true, professionalGoals: { kcal: 1900, carbsPerMealG: g } }] });
  const far = dishes(p, "Luis").filter((x, i) => Math.abs(x.carbsG - Object.values(g)[i % 4]) > 15).length;
  assert.equal(p.summary[0].meets.carbsPerMeal, far === 0);
  if (far) assert.ok(p.notices.some((a) => a.en.includes("Do not use this menu to calculate insulin")));
});

test("someone who does not eat something does not leave the others without it", () => {
  const p = plan({ people: [{ ...ana, allergies: ["gluten"] }, luis], monthlyBudget: 400000 });
  assert.ok(dishes(p, "Luis").some((x) => allergens(x.recipe).includes("gluten")));
  assert.ok(p.purchases.flatMap((c) => c.lines).filter((l) => l.food !== "x").every((l) => l.cost > 0));
});

test("uses own prices, for example from a Lider receipt", () => {
  const p = plan({ ownPrices: [{ food: "rice", store: "lider", name: "Arroz 1 kg", grams: 1000, price: 300, url: "", capturedAt: "2027-01-10" }] });
  assert.ok(p.purchases.flatMap((c) => c.lines).filter((l) => l.food === "rice").every((l) => l.store === "lider"));
});

test("impossible input is rejected with a clear message", () => {
  assert.throws(() => plan({ people: [{ ...ana, heightCm: 1.62 }] }), /height/);
  assert.throws(() => plan({ people: [ana, ana] }), /different name/);
  assert.throws(() => plan({ monthlyBudget: 0 }), /budget/);
});

test("the optimizer's fast cost matches the list", () => {
  const p = plan({});
  const eat = new Map<string, number>(); // rebuilds a week from the dishes
  for (const x of dishes(p, "Ana").slice(0, 28)) for (const i of x.ingredients) eat.set(i.food, (eat.get(i.food) ?? 0) + i.grams);
  for (const [id, a] of Object.entries(catalog.foods)) {
    if (!eat.has(id)) continue;
    const g = eat.get(id)!, ops = catalog.products.filter((q) => q.food === id);
    assert.equal(monthCost(ops, a.edible, a.weeks, [], [g, 0, 0, 0], 0), buyWeek(catalog, new Map([[id, g]]), new Map(), 0).total);
  }
});

test("mid-month, what is left at home is what was bought minus what was eaten", () => {
  const h = { people: [ana], monthlyBudget: 200000, today: TODAY, pantry: { rice: 2000 } }, p = buildPlan(catalog, h);
  const left = (d: number, si = true) => leftovers(catalog, h, p, d, (w) => si && w * 7 - 7 < d);
  const g = (x: any) => (x === undefined ? 0 : typeof x === "number" ? x : x.grams);
  const eaten = (n: number, food: string) => p.days.slice(0, n).flatMap((d) => d.meals.flatMap((c) => c.perPerson.flatMap((x) => x.dish.ingredients))).filter((i) => i.food === food).reduce((s, i) => s + i.grams, 0);
  const rice = catalog.foods.rice, bought = p.purchases.slice(0, 2).flatMap((c) => c.lines).filter((l) => l.food === "rice").reduce((s, l) => s + l.grams, 0);
  assert.ok(Math.abs(g(left(10).rice) - (2000 + bought - eaten(10, "rice") / rice.edible)) < 5);
  assert.deepEqual(Object.keys(left(5, false)), ["rice"], "if nothing was bought, only what was there is left");
  assert.ok(!Object.keys(left(7)).includes("lettuce") , "what already expired is not counted");
  const without = buildPlan(catalog, { ...h, pantry: {} }), rebuilt = buildPlan(catalog, { ...h, pantry: left(10) });
  assert.ok(rebuilt.monthlyCost < without.monthlyCost);
  assert.equal(leftovers(catalog, h, p, 0, () => false).rice !== undefined, true);
});

test("everything the engine says is in both languages", () => {
  const texts: { en: string; es: string }[] = [];
  const walk = (x: unknown) => { if (isText(x)) texts.push(x); else if (typeof x === "object" && x !== null) Object.values(x).forEach(walk); };
  walk(pf); walk(plan({ monthlyBudget: 40000 })); walk(plan({ people: [{ ...luis, conditions: ["diabetes"], usesHypoglycemics: true, medications: ["xyz"], logs: [entry("hunger", 14)], labs: [labResult("hba1c", 7)] }] }));
  assert.ok(texts.length > 1000);
  for (const t of texts) assert.ok(!/undefined|\[object|NaN/.test(t.en + t.es), t.en);
  const spanish = localize(pf, "es"), english = localize(pf, "en");
  assert.ok(!JSON.stringify(spanish).includes('"en":') && !JSON.stringify(english).includes('"es":'));
  assert.notEqual(spanish.days[0].meals[0].perPerson[0].dish.name, english.days[0].meals[0].perPerson[0].dish.name);
  // Notices in English carry no Spanish words left behind.
  for (const p of [pf, plan({ people: [{ ...luis, conditions: ["prediabetes", "hypertension"], medications: ["metformina"] }] })]) for (const n of p.notices) assert.ok(!/[áéíóúñ¿¡]| (el|los|las|para|con) /.test(n.en), n.en);
});

test("catalog changes: a new recipe, a new price and a hidden dish reach the plan", () => {
  const milk = catalog.recipes.find((r) => r.id === "oats_banana")!, rice = catalog.products.filter((p) => p.food === "rice");
  const c = withChanges(catalog, [
    { kind: "recipe", id: "oats_apple", data: null }, { kind: "recipe", id: "my_oats", data: { ...milk, id: "my_oats" } },
    { kind: "product", id: rice[0].id!, data: { ...rice[0], price: 1 } }, { kind: "food", id: "cucumber", data: null },
  ]);
  const ids = new Set(c.recipes.map((r) => r.id));
  assert.ok(!ids.has("oats_apple") && !ids.has("oats_apple_lf") && ids.has("my_oats") && ids.has("my_oats_lf"));
  assert.ok("milk_lf" in c.recipes.find((r) => r.id === "my_oats_lf")!.ingredients);
  assert.ok(c.recipes.every((r) => !("cucumber" in r.ingredients)) && c.products.every((p) => p.food !== "cucumber"));
  assert.equal(c.products.find((p) => p.id === rice[0].id)!.price, 1);
  assert.equal(catalog.products.find((p) => p.id === rice[0].id)!.price, rice[0].price);
  assert.ok(buildPlan(c, { people: [ana], monthlyBudget: 200000, today: TODAY }).days.length === 28);
});
