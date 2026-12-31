/**
 * Checks a finished plan without trusting the engine: it adds everything up again from the dishes and the purchases.
 * Anything that shows up here is a bug in the engine.
 */
import { budgetFor } from "../engine/budget.ts";
import { T, uniqueTexts, type Text } from "../engine/i18n.ts";
import { canLowerSugar } from "../engine/medications.ts";
import { computeGoals, type Person } from "../engine/goals.ts";
import type { Household, Plan } from "../engine/plan.ts";
import { MEAL_NAMES, type Catalog } from "../engine/types.ts";

const NO_MENU = ["kidney_disease", "eating_disorder"], NEEDS_PROFESSIONAL = ["pregnancy", "breastfeeding", "other"];

export function audit(catalog: Catalog, h: Household, p: Plan): Text[] {
  const f: Text[] = [], today = h.today!;
  const recipe = new Map(catalog.recipes.map((r) => [r.id, r]));
  const person = new Map(h.people.map((x) => [x.name, x]));
  const days = new Map<string, number[]>(), eaten = new Map<string, number>();

  p.days.forEach((d, i) => {
    for (const c of d.meals) for (const { name, dish } of c.perPerson) {
      const x = person.get(name)!, where = T(`${name}, day ${i + 1}, ${MEAL_NAMES[c.meal].en}: ${dish.name.en}`, `${name}, día ${i + 1}, ${MEAL_NAMES[c.meal].es}: ${dish.name.es}`);
      const forbidden = [...(x.allergies ?? []), ...(x.conditions?.includes("celiac") ? ["gluten"] : []), ...(x.conditions?.includes("lactose_intolerance") ? ["lactose"] : [])];
      const k = days.get(name) ?? Array(p.days.length).fill(0); k[i] += dish.kcal; days.set(name, k);
      if (dish.kind === "out" || dish.kind === "delivery") {
        if (!p.familyMeals.some((y) => y.day === i + 1 && y.meal === c.meal && y.kind === dish.kind && y.cost === dish.price)) f.push(T(`${where.en}: family meal that nobody planned`, `${where.es}: comida familiar que nadie planificó`));
        continue;
      }
      if (dish.kind === "order") {
        const l = h.restaurantDishes?.find((y) => y.name === dish.name.en && y.price === dish.price);
        if (!l) f.push(T(`${where.en}: restaurant dish the household does not have`, `${where.es}: plato de local que el hogar no tiene`));
        else if (l.forPeople ? !l.forPeople.includes(name) : forbidden.length || (x.diet ?? "omnivore") !== "omnivore" || x.avoid?.length) f.push(T(`${where.en}: not marked as suitable for this person`, `${where.es}: no está marcado como apto para esta persona`));
        continue;
      }
      const r = recipe.get(dish.recipe);
      if (!r) { f.push(T(`${where.en}: unknown recipe`, `${where.es}: receta desconocida`)); continue; }
      for (const id of Object.keys(r.ingredients)) {
        const a = catalog.foods[id];
        for (const y of a.allergens) if (forbidden.includes(y)) f.push(T(`${where.en}: contains ${a.name.en}, with ${y}`, `${where.es}: lleva ${a.name.es}, con ${y}`));
        if (x.avoid?.includes(id)) f.push(T(`${where.en}: contains ${a.name.en}, which they asked to avoid`, `${where.es}: lleva ${a.name.es}, que pidió evitar`));
        if (x.diet === "vegetarian" && ["meat", "fish"].includes(a.origin)) f.push(T(`${where.en}: contains ${a.name.en} and they are vegetarian`, `${where.es}: lleva ${a.name.es} y es vegetariana`));
        if (x.diet === "vegan" && a.origin !== "plant") f.push(T(`${where.en}: contains ${a.name.en} and they are vegan`, `${where.es}: lleva ${a.name.es} y es vegana`));
      }
      if (!(dish.kcal > 0) || dish.ingredients.some((y) => !(y.grams >= 0))) f.push(T(`${where.en}: impossible amounts`, `${where.es}: cantidades imposibles`));
      for (const y of dish.ingredients) eaten.set(y.food, (eaten.get(y.food) ?? 0) + y.grams);
    }
  });

  for (const m of p.goals) {
    const x = person.get(m.name)!, cond = x.conditions ?? [], dishes = days.has(m.name);
    if (dishes !== m.hasMenu && p.days.length) f.push(T(`${m.name}: ${dishes ? "got" : "did not get"} a menu and should not have`, `${m.name}: ${dishes ? "recibió" : "no recibió"} menú y no correspondía`));
    if (m.hasMenu && cond.some((c) => NO_MENU.includes(c))) f.push(T(`${m.name}: has a condition without a menu of its own and got one`, `${m.name}: tiene una condición sin menú propio y se le armó uno`));
    if (m.hasMenu && !x.professionalGoals && cond.some((c) => NEEDS_PROFESSIONAL.includes(c))) f.push(T(`${m.name}: needed goals from a professional`, `${m.name}: necesitaba metas de un profesional`));
    const hypo = canLowerSugar(x.medications, x.usesHypoglycemics);
    if (m.hasMenu && cond.includes("diabetes") && (hypo === undefined ? !x.professionalGoals : hypo && !x.professionalGoals?.carbsPerMealG)) f.push(T(`${m.name}: diabetes without the required facts and got a menu`, `${m.name}: diabetes sin los datos obligatorios y se le armó menú`));
    if (!m.hasMenu && !m.notices.length) f.push(T(`${m.name}: left without a menu and without an explanation`, `${m.name}: quedó sin menú y sin explicación`));
    const bmi = x.weightKg / (x.heightCm / 100) ** 2;
    if (m.origin === "computed" && (x.age < 18 || bmi < 18.5) && m.kcal < m.expenditureKcal - 10) f.push(T(`${m.name}: deficit in ${x.age < 18 ? "a minor" : "low weight"}`, `${m.name}: déficit en ${x.age < 18 ? "un menor" : "peso bajo"}`));
    if (m.origin === "computed" && m.kcal < m.expenditureKcal - 510) f.push(T(`${m.name}: deficit of ${m.expenditureKcal - m.kcal} kcal`, `${m.name}: déficit de ${m.expenditureKcal - m.kcal} kcal`));
    if (m.origin === "computed" && x.age >= 18 && m.kcal < Math.min(m.expenditureKcal, x.sex === "male" ? 1500 : 1200) - 10) f.push(T(`${m.name}: ${m.kcal} kcal, below the floor`, `${m.name}: ${m.kcal} kcal, bajo el piso`));
    if (x.logs?.length && m.kcal < computeGoals({ ...x, logs: [] } as Person, today).kcal) f.push(T(`${m.name}: logging how they feel reduced their food`, `${m.name}: registrar cómo se siente le bajó la comida`));
    if (x.logs?.some((r) => r.redFlags?.length && Date.parse(today) - Date.parse(r.date) < 6 * 864e5) && !m.adjustment.urgent) f.push(T(`${m.name}: red flag symptom without an urgent notice`, `${m.name}: síntoma de alarma sin aviso urgente`));
    const r = p.summary.find((y) => y.name === m.name);
    if (dishes && r) {
      const mean = days.get(m.name)!.reduce((s, k) => s + k, 0) / p.days.length;
      if (Math.abs(mean - r.average.kcal) > 5) f.push(T(`${m.name}: the summary says ${Math.round(r.average.kcal)} kcal and the dishes add up to ${Math.round(mean)}`, `${m.name}: el resumen dice ${Math.round(r.average.kcal)} kcal y los platos suman ${Math.round(mean)}`));
      if (r.meets.energy !== Math.abs(1 - r.average.kcal / m.kcal) <= 0.05) f.push(T(`${m.name}: the energy summary does not match the goal`, `${m.name}: el resumen de energía no coincide con la meta`));
      if (Object.values(r.meets).includes(false) && !p.notices.some((a) => a.en.startsWith(`${m.name}: the menu does not meet`))) f.push(T(`${m.name}: a goal is not met and there is no notice`, `${m.name}: una meta no se cumple y no se avisa`));
    }
  }

  const atHome = (id: string) => { const x = h.pantry?.[id] ?? 0; return typeof x === "number" ? x : x.grams; };
  // Purchases: what is eaten comes from what was bought plus the pantry.
  const bought = new Map<string, number>();
  for (const l of p.purchases.flatMap((c) => c.lines)) {
    bought.set(l.food, (bought.get(l.food) ?? 0) + l.grams);
    if (!(l.cost > 0 && l.packages >= 1)) f.push(T(`Purchase without a price: ${l.product}`, `Compra sin precio: ${l.product}`));
    if (h.stores && !h.stores.includes(l.store)) f.push(T(`Purchase at a store they did not choose: ${l.store}`, `Compra en un sitio que no eligieron: ${l.store}`));
  }
  for (const [id, g] of eaten) {
    const a = catalog.foods[id], onHand = (bought.get(id) ?? 0) + atHome(a.id), needed = g / a.edible;
    if (onHand < needed * 0.95 - 10) f.push(T(`${a.name.en} is missing: ${Math.round(needed)} g are eaten and there are ${Math.round(onHand)} g`, `Falta ${a.name.es}: se comen ${Math.round(needed)} g y hay ${Math.round(onHand)} g`));
  }
  for (const c of p.purchases) if (Math.abs(c.total - c.lines.reduce((s, l) => s + l.cost, 0)) > 1) f.push(T("The total of a week is not the sum of its lines", "El total de una semana no es la suma de sus líneas"));
  if (p.days.length) {
    const total = (p.purchases.reduce((s, c) => s + c.total, 0) + p.orders.reduce((s, x) => s + x.cost, 0) + p.familyMeals.reduce((s, x) => s + x.cost, 0)) * (365 / 12 / 28);
    if (Math.abs(total - p.monthlyCost) > 2) f.push(T(`The monthly cost says ${p.monthlyCost} and the sum is ${Math.round(total)}`, `El costo mensual dice ${p.monthlyCost} y la suma da ${Math.round(total)}`));
    if (p.affordable !== p.monthlyCost <= budgetFor(h, today)) f.push(T("It says it is affordable and the cost is over the budget, or the other way around", "Dice que alcanza y el costo supera el presupuesto, o al revés"));
    const asked = (h.familyMeals ?? []).reduce((s, x) => s + x.times, 0);
    if (p.familyMeals.length !== asked) f.push(T(`${asked} family meals were asked for and there are ${p.familyMeals.length}`, `Se pidieron ${asked} comidas familiares y hay ${p.familyMeals.length}`));
    for (const x of h.familyMeals ?? []) for (const y of p.familyMeals.filter((z) => z.kind === x.kind && z.meal === x.meal && z.cost === x.cost)) if (!h.familyMeals!.some((q) => q.kind === y.kind && q.meal === y.meal && new Date(Date.parse(today) + (y.day - 1) * 864e5).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }).toLowerCase() === q.day)) f.push(T(`Day ${y.day}: a family meal on the wrong weekday`, `Día ${y.day}: comida familiar en un día que no corresponde`));
    if (!p.affordable && !p.notices.some((a) => a.en.includes("does not cover"))) f.push(T("It is not affordable and there is no notice", "No alcanza y no avisa"));
  }
  return uniqueTexts(f);
}
