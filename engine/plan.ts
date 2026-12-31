/** Entry point: household -> goals, 28-day menu per person, purchases and notices. */
import { joinTexts, money, same, T, TextError, uniqueTexts, type Text } from "./i18n.ts";
import { budgetFor, FAMILY_MEAL_SHARE, familyMealSlots, tooManyFamilyMeals, type BudgetChange, type FamilyMeal } from "./budget.ts";
import { findFavorite } from "./favorites.ts";
import { computeGoals, validate, type Goals, type Person } from "./goals.ts";
import { chooseMonth, dayPortion, average, DAYS, WEEKS, type CookingMode, type Month } from "./menu.ts";
import { buyWeek, initialPantry, type Purchase } from "./shopping.ts";
import type { AtHome } from "./pantry.ts";
import { MEAL_NAMES, MEALS, NUTRIENTS, type Catalog, type Meal, type Nutrition, type Product, type Recipe } from "./types.ts";

/** A delivery or restaurant dish the family already knows, with the price they pay. */
export interface RestaurantDish {
  name: string; restaurant: string; app?: string; price: number; kcal: number; meal?: Meal;
  nutrition?: Partial<Nutrition>; produceG?: number;
  /** Names of those who can eat it. Required for people with allergies or a diet. */
  forPeople?: string[];
}
export interface Household {
  people: Person[]; monthlyBudget: number; today?: string;
  budgetChanges?: BudgetChange[]; familyMeals?: FamilyMeal[];
  stores?: string[]; pantry?: Record<string, AtHome>; seed?: number;
  cooking?: CookingMode; readyMealsPerWeek?: number;
  ordersPerWeek?: number; restaurantDishes?: RestaurantDish[];
  /** Own prices, for example from store receipts. */
  ownPrices?: Product[];
}
export interface Dish {
  recipe: string; name: Text; kind: "cook" | "bought" | "order" | "out" | "delivery"; restaurant?: string; price?: number; estimated?: boolean;
  portion: number; kcal: number; carbsG: number; ingredients: { food: string; name: Text; grams: number }[];
}
export interface ToCook { recipe: string; name: Text; minutes: number; steps: Text; kind: "cook" | "bought"; forPeople: string[]; ingredients: { food: string; name: Text; grams: number }[] }
export interface Day { meals: { meal: Meal; perPerson: { name: string; dish: Dish }[]; cook: ToCook[] }[] }
export interface Plan {
  goals: Goals[]; days: Day[];
  summary: { name: string; average: Nutrition & { produce: number }; carbsPerMeal: Record<Meal, number>; meets: Record<string, boolean>; favorites: { name: string; daysPerWeek: number }[] }[];
  purchases: Purchase[]; orders: { week: number; cost: number }[];
  /** Meals out or ordered for the whole family. `day` counts from 1. */
  familyMeals: { day: number; meal: Meal; kind: FamilyMeal["kind"]; cost: number }[]; monthlyFamilyMealsCost: number;
  /** What each of those meals could cost with this menu, on average, without going over the budget. */
  roomPerFamilyMeal: number | null;
  monthlyCost: number; monthlyOrdersCost: number; monthlyBudget: number; affordable: boolean; monthlyShortfall: number;
  byStore: { store: string; monthlyCost: number; unavailable: Text[] }[];
  notices: Text[]; pricesCapturedAt: string;
}

/** Names of what `meets` checks. */
export const GOAL_NAMES: Record<string, Text> = { energy: T("energy", "energía"), protein: T("protein", "proteínas"), fiber: T("fiber", "fibra"), produce: T("fruit and vegetables", "frutas y verduras"), sodium: T("sodium", "sodio"), saturated: T("saturated fat", "grasas saturadas"), carbs: T("carbohydrates", "carbohidratos"), carbsPerMeal: T("carbohydrates per meal", "carbohidratos por comida") };

const TO_MONTH = 365 / 12 / DAYS;
const total = (c: Purchase[]) => c.reduce((s, x) => s + x.total, 0);

function dishToRecipe(p: RestaurantDish, i: number): Recipe {
  // Without nutrition facts, a typical fast food split is used and marked as estimated.
  const estimated = !p.nutrition || NUTRIENTS.some((k) => k !== "kcal" && p.nutrition![k] === undefined);
  const k = p.kcal, typical: Nutrition = { kcal: k, protein: (k * 0.17) / 4, fat: (k * 0.38) / 9, saturated: (k * 0.13) / 9, carbs: (k * 0.45) / 4, fiber: k * 0.006, sodium: k * 1.4 };
  return {
    id: `order_${i}`, name: same(p.name), meal: p.meal ?? "dinner", minutes: 0, ingredients: {}, steps: same(""),
    order: { price: p.price, restaurant: p.restaurant, app: p.app, nutrition: { ...typical, ...p.nutrition, kcal: k }, produce: p.produceG ?? 0, estimated, forPeople: p.forPeople },
  };
}

const FAMILY_MEAL_NAMES: Record<FamilyMeal["kind"], Record<FamilyMeal["meal"], Text>> = {
  out: { lunch: T("Family lunch out", "Almuerzo afuera en familia"), dinner: T("Family dinner out", "Cena afuera en familia") },
  delivery: { lunch: T("Lunch delivered for the family", "Almuerzo a domicilio para la familia"), dinner: T("Dinner delivered for the family", "Cena a domicilio para la familia") },
};
/** Nobody knows yet what each person will order: it counts as a typical restaurant dish with a fixed share of their energy. */
function familyMealRecipe(x: FamilyMeal, index: number, kcalGoal: number): Recipe {
  const r = dishToRecipe({ name: "", restaurant: "", price: 0, kcal: Math.round(kcalGoal * FAMILY_MEAL_SHARE), meal: x.meal }, index);
  return { ...r, id: `family_${x.kind}_${x.meal}`, name: FAMILY_MEAL_NAMES[x.kind][x.meal], order: { ...r.order!, family: x.kind } };
}

export function eatPerWeek(month: Month, goals: Goals[]): Map<string, number>[] {
  const t = Array.from({ length: WEEKS }, () => new Map<string, number>());
  month.forEach((days, p) => days.forEach((day, d) => {
    const f = dayPortion(day, goals[p].kcal).factor, s = t[Math.floor(d / 7)];
    for (const x of day) for (const [i, g] of Object.entries(x.recipe.ingredients)) s.set(i, (s.get(i) ?? 0) + g * f);
  }));
  return t;
}

/** `steps` shortens the search. Only for tests: the menu is worse, but the rules still hold. */
export function buildPlan(input: Catalog, h: Household, trial: { steps?: number } = {}): Plan {
  if (!h.people?.length) throw new TextError(T("Add at least one person.", "Agrega al menos una persona."));
  const errors = h.people.flatMap(validate);
  if (new Set(h.people.map((p) => p.name)).size < h.people.length) errors.push(T("Use a different name for each person.", "Usa un nombre distinto para cada persona."));
  if (!(h.monthlyBudget > 0)) errors.push(T("Enter the monthly food budget.", "Ingresa el presupuesto mensual de comida."));
  const clash = tooManyFamilyMeals(h.familyMeals);
  if (clash) errors.push(T(`There are more than 4 family meals in 4 weeks for the same ${MEAL_NAMES[clash.meal].en}. Pick another day.`, `Hay más de 4 comidas familiares en 4 semanas para el mismo ${clash.meal === "lunch" ? "almuerzo" : "horario de cena"}. Elige otro día.`));
  for (const x of h.familyMeals ?? []) if (!(x.cost > 0) || !(x.times >= 1 && x.times <= 4)) errors.push(T("Family meals need a cost and between 1 and 4 times a month.", "Las comidas en familia necesitan un costo y entre 1 y 4 veces al mes."));
  for (const p of h.restaurantDishes ?? []) if (!(p.price > 0) || !(p.kcal >= 50 && p.kcal <= 4000)) errors.push(T(`${p.name}: enter the price and the approximate calories.`, `${p.name}: ingresa el precio y las calorías aproximadas.`));
  if (errors.length) throw new TextError(joinTexts(uniqueTexts(errors), " "));

  const today = h.today ?? new Date().toISOString().slice(0, 10);
  const monthlyBudget = budgetFor(h, today);
  const goals = h.people.map((p) => computeGoals(p, today));
  const eaters = h.people.map((person, i) => ({ person, goals: goals[i] })).filter((x) => x.goals.hasMenu);
  const notices = goals.flatMap((m) => m.notices.map((a) => T(`${m.name}: ${a.en}`, `${m.name}: ${a.es}`)));
  notices.push(...goals.filter((m) => m.toReview.length).map((m) => T(`${m.name}: before following this plan, check with their care team: ${m.toReview.map((x) => x.en).join("; ")}.`, `${m.name}: antes de seguir este plan, revisa con su equipo de salud: ${m.toReview.map((x) => x.es).join("; ")}.`)));
  notices.push(...goals.filter((m) => m.pending.length).map((m) => T(`${m.name}: still to confirm: ${m.pending.join("; ")}.`, `${m.name}: falta confirmar ${m.pending.join("; ")}.`)));
  const catalog: Catalog = { ...input, recipes: [...input.recipes, ...(h.restaurantDishes ?? []).map(dishToRecipe)] };

  // If someone is allergic, brands that name that allergen are dropped,
  // except in foods that naturally contain it: those never enter that person's menu anyway.
  const avoid = new Set(eaters.flatMap((x) => x.goals.avoidAllergens));
  const products = [...input.products, ...(h.ownPrices ?? []).filter((p) => input.foods[p.food] && p.price > 0 && p.grams > 0)]
    .filter((p) => !h.stores || h.stores.includes(p.store))
    .filter((p) => !p.allergens?.some((a) => avoid.has(a) && !input.foods[p.food].allergens.includes(a)));

  const empty = { goals, days: [], summary: [], purchases: [], orders: [], monthlyCost: 0, monthlyOrdersCost: 0, familyMeals: [], monthlyFamilyMealsCost: 0, roomPerFamilyMeal: null, monthlyBudget, affordable: true, monthlyShortfall: 0, byStore: [], notices, pricesCapturedAt: "" };
  if (!eaters.length) return empty;

  const gm = eaters.map((x) => x.goals), budget = monthlyBudget / TO_MONTH;
  const slots = familyMealSlots(h.familyMeals, today, DAYS), familyMeals = slots.map((x) => ({ day: x.day + 1, meal: x.meal, kind: h.familyMeals![x.index].kind, cost: h.familyMeals![x.index].cost }));
  const familyCost = familyMeals.reduce((s, x) => s + x.cost, 0);
  const options = {
    // If the family meals alone take the whole budget, the food at home is still the cheapest possible.
    budget: Math.max(budget - familyCost, budget * 0.05), fixed: slots.map((x) => ({ day: x.day, meal: MEALS.indexOf(x.meal), recipes: gm.map((m) => familyMealRecipe(h.familyMeals![x.index], x.index, m.kcal)) })), seed: h.seed ?? 1, cooking: h.cooking ?? "flexible", pantry: initialPantry(catalog, h.pantry),
    readyMealsPerWeek: h.readyMealsPerWeek ?? 0, ordersPerWeek: h.ordersPerWeek ?? 0, steps: trial.steps,
  };
  let { month, cost: spending } = chooseMonth(catalog, products, eaters, options);
  // Before saying it is not affordable, search more carefully.
  if (spending > options.budget && !trial.steps) month = chooseMonth(catalog, products, eaters, { ...options, steps: 120000 + 60000 * eaters.length }).month;
  const eat = eatPerWeek(month, gm);
  const buy = (stores?: string[]) => { const d = initialPantry(catalog, h.pantry); return eat.map((s, i) => buyWeek({ ...catalog, products }, s, d, i, stores)); };
  const purchases = buy();
  const orders = Array.from({ length: WEEKS }, (_, w) => ({ week: w + 1, cost: month.reduce((s, days) => s + days.slice(w * 7, w * 7 + 7).flat().reduce((t, f) => t + (f.recipe.order?.price ?? 0), 0), 0) }));
  const ordersCost = orders.reduce((s, x) => s + x.cost, 0), cost = total(purchases) + ordersCost + familyCost;
  const monthlyCost = Math.round(cost * TO_MONTH), affordable = monthlyCost <= monthlyBudget, monthlyShortfall = Math.max(0, monthlyCost - monthlyBudget);
  const roomPerFamilyMeal = slots.length ? Math.max(0, Math.floor((monthlyBudget - (cost - familyCost) * TO_MONTH) / TO_MONTH / slots.length / 1000) * 1000) : null;

  const summary = gm.map((m, p) => {
    const { n, fv, avgCarbs, ps } = average(month[p], m.kcal), pp = m.carbsPerMealG;
    const perMeal = Object.fromEntries(MEALS.map((k, i) => [k, Math.round(avgCarbs[i])])) as Record<Meal, number>;
    const meets: Record<string, boolean> = {
      energy: Math.abs(1 - n.kcal / m.kcal) <= 0.05, protein: n.protein >= m.proteinMinG * 0.97, fiber: n.fiber >= m.fiberMinG * 0.97,
      produce: fv >= m.produceMinG * 0.97, sodium: n.sodium <= m.sodiumMaxMg * 1.03, saturated: (n.saturated * 9) / n.kcal <= m.saturatedMax * 1.03,
    };
    const favorites = (eaters[p].person.favorites ?? []).map((t) => { const { recipes } = findFavorite(catalog, t); return { name: t, daysPerWeek: month[p].filter((d) => d.some((f) => recipes.has(f.recipe.id))).length / WEEKS }; });
    if (m.regular) return { name: m.name, average: { ...n, produce: fv }, carbsPerMeal: perMeal, meets: { energy: meets.energy }, favorites };
    if (m.carbsMax) meets.carbs = (n.carbs * 4) / n.kcal <= m.carbsMax * 1.03;
    if (pp) meets.carbsPerMeal = ps.every((d, j) => MEALS.every((k, i) => pp[k] === undefined || month[p][j][i].recipe.order?.family || Math.abs(d.carbs[i] - pp[k]!) <= 15));
    return { name: m.name, average: { ...n, produce: fv }, carbsPerMeal: perMeal, meets, favorites };
  });

  if (!affordable) notices.unshift(T(`The budget does not cover this menu. It is the cheapest we found, and it is about ${money(monthlyShortfall, "en")} a month short.`, `El presupuesto no alcanza para este menú. Es el más económico que encontramos y faltan cerca de ${money(monthlyShortfall, "es")} al mes.`));
  if (slots.length) {
    if (!affordable) notices.unshift(roomPerFamilyMeal ? T(`Eating out or ordering fits if each time costs up to about ${money(roomPerFamilyMeal, "en")} for the family.`, `Salir a comer o pedir alcanza si cada vez cuesta hasta cerca de ${money(roomPerFamilyMeal, "es")} para la familia.`) : T("With this budget there is nothing left for eating out or ordering. Try fewer times or raise the budget.", "Con este presupuesto no queda para salir a comer ni pedir. Prueba con menos veces o sube el presupuesto."));
    const careful = eaters.filter((x) => x.goals.guidelines.length || x.goals.avoidAllergens.length || (x.person.diet ?? "omnivore") !== "omnivore").map((x) => x.goals.name);
    if (careful.length) notices.push(T(`${careful.join(", ")}: on the days you eat out or order, the menu only estimates that meal. Ask what the dish contains and choose one that follows their care.`, `${careful.join(", ")}: los días que salen o piden, el menú solo estima esa comida. Pregunten qué lleva el plato y elijan uno que respete sus cuidados.`));
    const counted = eaters.filter((x) => x.goals.carbsPerMealG).map((x) => x.goals.name);
    if (counted.length) notices.push(T(`${counted.join(", ")}: the carbohydrates of the meals out or delivered are not calculated. Do not use the estimate for insulin.`, `${counted.join(", ")}: los carbohidratos de las comidas afuera o a domicilio no están calculados. No uses la estimación para la insulina.`));
  }
  if (eaters.length < goals.length) notices.unshift(T(`The menu and the cost do not include ${goals.filter((m) => !m.hasMenu).map((m) => m.name).join(" or ")}. Set part of the budget aside for their food.`, `El menú y el gasto no incluyen a ${goals.filter((m) => !m.hasMenu).map((m) => m.name).join(" ni a ")}. Reserva parte del presupuesto para su comida.`));
  for (const r of summary) {
    const absent = r.favorites.filter((f) => !f.daysPerWeek).map((f) => f.name);
    if (absent.length) notices.push(T(`${r.name}: we could not include ${absent.join(", ")}. There may be no recipe, it may not fit their diet or it may not fit the budget.`, `${r.name}: no pudimos incluir ${absent.join(", ")}. Puede faltar una receta, no calzar con su alimentación o no caber en el presupuesto.`));
    const badOnes = Object.entries(r.meets).filter(([, v]) => !v).map(([k]) => GOAL_NAMES[k]);
    if (badOnes.length) notices.push(T(`${r.name}: the menu does not meet the goal for ${badOnes.map((x) => x.en).join(", ")}.${r.meets.carbsPerMeal === false ? " Do not use this menu to calculate insulin." : ""}`, `${r.name}: el menú no cumple la meta de ${badOnes.map((x) => x.es).join(", ")}.${r.meets.carbsPerMeal === false ? " No uses este menú para calcular insulina." : ""}`));
  }
  if (slots.length && summary.some((r) => r.meets.carbs === false || r.meets.protein === false || r.meets.fiber === false || r.meets.produce === false || r.meets.saturated === false)) notices.push(T("What goes to eating out or ordering leaves less for the food at home, and that can cost some goals. With fewer or cheaper outings the menu has more room.", "Lo que se va en salir a comer o pedir deja menos para la comida de la casa, y eso puede costar algunas metas. Con menos salidas, o más baratas, el menú tiene más espacio."));
  if (eaters.some((x) => x.person.allergies?.length)) notices.push(T("There are allergies in the household: always check the label and the traces of each product.", "Hay alergias en el hogar: revisa siempre la etiqueta y las trazas de cada producto."));
  if (eaters.some((x) => x.goals.avoidAllergens.length) && eaters.length > 1) notices.push(T("Some dishes contain foods that someone cannot eat: use clean utensils and prepare that person's food first.", "Se cocinan platos con y sin los alimentos que alguien no puede comer: usa utensilios limpios y prepara primero lo de esa persona."));

  const name = (id: string) => catalog.foods[id].name;
  const days: Day[] = Array.from({ length: DAYS }, (_, d) => {
    const ps = eaters.map((x, p) => dayPortion(month[p][d], x.goals.kcal));
    return { meals: MEALS.map((meal, m) => {
      const cook = new Map<string, ToCook & { g: Map<string, number> }>();
      const perPerson = eaters.map((x, p) => {
        const f = month[p][d][m], r = f.recipe, factor = r.order ? 1 : ps[p].factor;
        const ingredients = Object.entries(r.ingredients).map(([id, g]) => ({ food: id, name: name(id), grams: Math.round(g * factor * 10) / 10 }));
        if (!r.order) {
          const c = cook.get(r.id) ?? { recipe: r.id, name: r.name, minutes: r.minutes, steps: r.steps, kind: r.ready ? "bought" as const : "cook" as const, forPeople: [] as string[], ingredients: [], g: new Map<string, number>() };
          c.forPeople.push(x.goals.name);
          for (const [id, g] of Object.entries(r.ingredients)) c.g.set(id, (c.g.get(id) ?? 0) + g * factor);
          cook.set(r.id, c);
        }
        return { name: x.goals.name, dish: {
          recipe: r.id, name: r.name, kind: r.order ? r.order.family ?? "order" as const : r.ready ? "bought" as const : "cook" as const,
          ...(r.order && (r.order.family ? { price: h.familyMeals![slots.find((x) => x.day === d && x.meal === meal)!.index].cost, estimated: true } : { restaurant: r.order.restaurant, price: r.order.price, estimated: r.order.estimated })),
          portion: Math.round(factor * 100) / 100, kcal: Math.round(f.n.kcal * factor), carbsG: Math.round(f.n.carbs * factor), ingredients,
        } };
      });
      return { meal, perPerson, cook: [...cook.values()].map(({ g, ...c }) => ({ ...c, ingredients: [...g].map(([id, x]) => ({ food: id, name: name(id), grams: Math.round(x * 10) / 10 })) })) };
    }) };
  });

  const byStore = [...new Set(products.map((p) => p.store))].map((store) => {
    const c = buy([store]);
    return { store, monthlyCost: Math.round((total(c) + ordersCost + familyCost) * TO_MONTH), unavailable: [...new Set(c.flatMap((y) => y.unavailable))].map(name) };
  });
  return {
    goals, days, summary, purchases, orders, monthlyCost, monthlyOrdersCost: Math.round(ordersCost * TO_MONTH), monthlyBudget, familyMeals, monthlyFamilyMealsCost: Math.round(familyCost * TO_MONTH), roomPerFamilyMeal, affordable, monthlyShortfall, byStore, notices,
    pricesCapturedAt: products.reduce((a, p) => (p.capturedAt < a ? p.capturedAt : a), products[0].capturedAt).slice(0, 10),
  };
}
