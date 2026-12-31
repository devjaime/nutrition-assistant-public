/**
 * Chooses 28 days of meals, with a separate menu per person and a single family budget.
 * Same input, same menu: randomness uses a fixed seed.
 */
import { T, TextError } from "./i18n.ts";
import { findFavorite } from "./favorites.ts";
import type { Goals, Person, Diet, Taste } from "./goals.ts";
import { monthCost, type Pantry } from "./shopping.ts";
import { MEAL_NAMES, MEALS, NUTRIENTS, type Catalog, type Nutrition, type Product, type Recipe } from "./types.ts";

export const DAYS = 28, WEEKS = 4, FACTOR_MIN = 0.5, FACTOR_MAX = 1.9;
export type CookingMode = "shared" | "flexible" | "individual";
/** How much each extra dish to cook at the same meal weighs. */
const EXTRA_DISH: Record<CookingMode, number> = { shared: 0.45, flexible: 0.12, individual: 0 };

export interface Card { recipe: Recipe; n: Nutrition; fv: number; legume: boolean; fish: boolean; red: boolean; animal: boolean; heavy: string[]; base: string; ingredients: [number, number][] }
export interface Portion { factor: number; nutrition: Nutrition; produce: number; carbs: number[] }
/** [person][day][meal] */
export type Month = Card[][][];

export function random(seed: number) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function allowed(catalog: Catalog, r: Recipe, m: Pick<Goals, "name" | "avoidAllergens" | "avoid" | "guidelines">, diet: Diet = "omnivore"): boolean {
  if (r.order) {
    // We do not know the ingredients of a restaurant dish: with restrictions, only if the family marked it for that person.
    const restricted = m.avoidAllergens.length > 0 || m.avoid.length > 0 || diet !== "omnivore";
    if (r.order.forPeople ? !r.order.forPeople.includes(m.name) : restricted) return false;
    return !(r.order.estimated && m.guidelines.length); // with a condition, its nutrition facts are needed
  }
  if (r.lactoseFree && !m.avoidAllergens.includes("lactose")) return false;
  return Object.keys(r.ingredients).every((id) => {
    const a = catalog.foods[id];
    if (m.avoid.includes(id) || a.allergens.some((x) => m.avoidAllergens.includes(x))) return false;
    if (a.allergens.includes("unknown") && m.avoidAllergens.length) return false;
    if (a.group === "ready" && m.guidelines.includes("celiac")) return false; // the data has no "gluten-free" seal
    if (diet === "vegetarian") return ["plant", "dairy", "egg"].includes(a.origin);
    if (diet === "vegan") return a.origin === "plant";
    return true;
  });
}

/** Ingredients that get tiresome if they show up twice on the same day. */
const HEAVY = new Set(["rice", "pasta", "potato", "oats", "quinoa", "egg", "lentils", "beans", "chickpeas", "tuna", "chicken_breast", "chicken_thigh"]);
/** What a dish is, in the eyes of whoever eats it. The first match wins. */
const DISH_BASES: [string, string[]][] = [
  ["oats", ["oats"]], ["quinoa", ["quinoa"]], ["yogurt", ["yogurt"]], ["pan", ["marraqueta", "wholemeal_bread"]], ["egg", ["egg"]], ["rice", ["rice"]],
];

export function toCard(catalog: Catalog, recipe: Recipe, index: Map<string, number>): Card {
  const n = Object.fromEntries(NUTRIENTS.map((k) => [k, recipe.order?.nutrition[k] ?? 0])) as Nutrition;
  let fv = recipe.order?.produce ?? 0;
  const g = (group: string) => Object.entries(recipe.ingredients).reduce((s, [i, x]) => s + (catalog.foods[i].group === group ? x : 0), 0);
  for (const [i, x] of Object.entries(recipe.ingredients)) {
    const a = catalog.foods[i];
    for (const k of NUTRIENTS) n[k] += (a.per100[k] * x) / 100;
    if (a.group === "vegetable" || a.group === "fruit") fv += x;
  }
  return { recipe, n, fv, legume: g("legume") >= 40, fish: g("fish") >= 50, red: g("red_meat") >= 50, animal: g("red_meat") + g("poultry") + g("fish") >= 50 || !!recipe.ready || !!recipe.order, base: DISH_BASES.find((b) => b[1].some((i) => i in recipe.ingredients))?.[0] ?? "other", heavy: Object.keys(recipe.ingredients).filter((i) => HEAVY.has(i)), ingredients: Object.entries(recipe.ingredients).map(([i, x]) => [index.get(i)!, x]) };
}

/** How far a dish is from someone's tastes: 0 fits, 1 does not. Each taste only counts at the meals where it applies. */
export function mismatch(catalog: Catalog, f: Card, tastes: Taste[] = []): number {
  const m = f.recipe.meal, isMain = m === "lunch" || m === "dinner", g = f.recipe.ingredients;
  const grams = (ok: (id: string) => boolean) => Object.entries(g).reduce((s, [i, x]) => s + (ok(i) ? x : 0), 0);
  const group = (x: string) => (i: string) => catalog.foods[i].group === x;
  const savory = grams((i) => ["marraqueta", "wholemeal_bread", "egg", "tomato", "hummus", "quesillo", "gouda", "avocado", "potato"].includes(i)) > 0;
  let c = 0;
  for (const x of tastes) {
    if (x === "vegetables" && isMain) c += Math.max(0, 1 - grams(group("vegetable")) / 220);
    if (x === "meats" && isMain) c += f.animal ? 0 : 1;
    if (x === "fat") c += Math.max(0, 1 - (f.n.fat * 9) / f.n.kcal / 0.35);
    if (x === "desserts" && m === "snack") c += grams(group("sweet")) > 0 || !savory && grams(group("dairy")) >= 80 && grams((i) => group("fruit")(i)) > 0 ? 0 : 1;
    if (x === "sweet" && !isMain) c += savory ? 1 : 0;
    if (x === "savory" && !isMain) c += savory ? 0 : 1;
  }
  return c;
}

const fixed = (f: Card) => !!f.recipe.order;

/** The same relative portion for everything cooked that day. Restaurant orders cannot be scaled. */
export function dayPortion(day: Card[], kcalGoal: number): Portion {
  let free = 0, fixedKcal = 0;
  for (const f of day) if (fixed(f)) fixedKcal += f.n.kcal; else free += f.n.kcal;
  const factor = Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, (kcalGoal - fixedKcal) / free));
  const nutrition = { kcal: 0, protein: 0, fat: 0, saturated: 0, carbs: 0, fiber: 0, sodium: 0 };
  const carbs: number[] = [];
  let produce = 0;
  for (const f of day) {
    const x = fixed(f) ? 1 : factor;
    for (const k of NUTRIENTS) nutrition[k] += x * f.n[k];
    produce += x * f.fv;
    carbs.push(x * f.n.carbs);
  }
  return { factor, nutrition, produce, carbs };
}

export function average(days: Card[][], kcalGoal: number, ps: Portion[] = days.map((d) => dayPortion(d, kcalGoal))) {
  const n = { kcal: 0, protein: 0, fat: 0, saturated: 0, carbs: 0, fiber: 0, sodium: 0 }, avgCarbs = [0, 0, 0, 0];
  let fv = 0, deviation = 0;
  const t = ps.length;
  for (const p of ps) {
    for (const k of NUTRIENTS) n[k] += p.nutrition[k] / t;
    fv += p.produce / t;
    p.carbs.forEach((c, i) => (avgCarbs[i] += c / t));
  }
  for (const p of ps) p.carbs.forEach((c, i) => (deviation += Math.abs(c - avgCarbs[i]) / (4 * t)));
  return { n, fv, avgCarbs, deviation, ps };
}

/** 0 is perfect. Each term measures how far the weekly average is from the goal. */
export function nutritionPenalty(week: Card[][], m: Goals, portions?: Portion[]): number {
  const { n, fv, deviation, ps } = average(week, m.kcal, portions);
  const missing = (v: number, goal: number) => Math.max(0, 1 - v / goal), excess = (v: number, cap: number) => Math.max(0, v / cap - 1);
  if (m.regular) return 20 * Math.abs(1 - n.kcal / m.kcal) + 80 * Math.max(0, Math.abs(1 - n.kcal / m.kcal) - 0.035) + 4 * missing(n.protein, m.proteinMinG) + 3 * missing(fv, m.produceMinG * 0.6);
  let c = 20 * Math.abs(1 - n.kcal / m.kcal) + 12 * missing(n.protein, m.proteinMinG) + 8 * missing(n.fiber, m.fiberMinG)
    + 10 * missing(fv, m.produceMinG) + 9 * excess(n.sodium, m.sodiumMaxMg * 0.98) + 20 * excess((n.saturated * 9) / n.kcal, m.saturatedMax * 0.98)
    + 3 * excess((n.fat * 9) / n.kcal, 0.35) + 2 * missing((n.fat * 9) / n.kcal, 0.2);
  if (m.sodiumIdealMg) c += 1.5 * excess(n.sodium, m.sodiumIdealMg);
  if (m.carbsMax) c += 45 * excess((n.carbs * 4) / n.kcal, m.carbsMax);
  if (m.carbsPerMealG) {
    // Set by a professional: every meal of every day counts, not the average.
    ps.forEach((p, d) => MEALS.forEach((k, i) => { const g = m.carbsPerMealG![k]; if (g !== undefined && !week[d][i].recipe.order?.family) c += Math.max(0, Math.abs(p.carbs[i] - g) - 5) / 40; }));
  } else if (m.evenCarbs) c += Math.max(0, deviation - 6) / 10;
  return c;
}

function varietyPenalty(s: Card[][], previousWeek: Card[][] | null, regular: boolean, eatsMeat: boolean): number {
  let c = 0, legumes = 0, fishCount = 0, red = 0, animal = 0;
  const times = new Map<string, number>(), mains = new Map<string, number>(), breakfasts = new Map<string, number>();
  s.forEach((day, d) => {
    breakfasts.set(day[0].base, (breakfasts.get(day[0].base) ?? 0) + 1);
    if (day[1].legume && day[2].legume) c += 0.9;
    day.forEach((f, m) => {
      const id = f.recipe.id, isMain = m === 1 || m === 2, t = isMain ? mains : times;
      t.set(id, (t.get(id) ?? 0) + 1);
      if (d && s[d - 1][m] === f) c += isMain ? 0.8 : 0.4;
      if (isMain) { animal += +f.animal; legumes += +f.legume; }
      fishCount += +f.fish; red += +f.red;
    });
  });
  for (const day of s) { const seen = new Set<string>(); for (const f of day) for (const i of f.heavy) { if (seen.has(i)) c += 0.35; seen.add(i); } }
  for (const v of mains.values()) c += v > 2 ? (v - 2) * 1.8 + 0.8 : v === 2 ? 0.8 : 0;
  for (const v of times.values()) c += Math.max(0, v - 2) * 0.6;
  // Oats, bread, egg or yogurt: none should take over almost every breakfast.
  for (const v of breakfasts.values()) c += Math.max(0, v - 3) * 0.9;
  if (previousWeek) for (const id of mains.keys()) if (previousWeek.some((d) => d[1].recipe.id === id || d[2].recipe.id === id)) c += 0.2;
  // People on a regular diet get fewer legumes and more dishes with meat, chicken or fish.
  c += 1.1 * Math.max(0, legumes - (regular ? 2 : eatsMeat ? 4 : 7)) + (eatsMeat ? 0.9 * Math.max(0, (regular ? 7 : 5) - animal) : 0);
  return c + (regular ? 0 : 0.4 * Math.max(0, 2 - legumes) + 0.3 * Math.max(0, 1 - fishCount)) + 0.4 * Math.max(0, red - (regular ? 5 : 3));
}

export interface MonthOptions {
  budget: number; seed: number; cooking: CookingMode; pantry: Pantry;
  readyMealsPerWeek: number; ordersPerWeek: number; steps?: number;
  /** Meals already decided, one recipe per person. The search does not change them. */
  fixed?: { day: number; meal: number; recipes: Recipe[] }[];
}
export interface MenuPerson { person: Person; goals: Goals }

/** Simulated annealing over the whole month, using real package prices. */
export function chooseMonth(catalog: Catalog, products: Product[], eaters: MenuPerson[], o: MonthOptions): { month: Month; cost: number } {
  const priced = new Set(products.map((p) => p.food));
  const ids = Object.keys(catalog.foods).filter((i) => priced.has(i) || o.pantry.has(i));
  const index = new Map(ids.map((i, k) => [i, k]));
  const usable = catalog.recipes.filter((r) => Object.keys(r.ingredients).every((i) => priced.has(i))).map((r) => toCard(catalog, r, index));
  const lists = eaters.map(({ person, goals }) => {
    const ok = usable.filter((f) => allowed(catalog, f.recipe, goals, person.diet));
    return MEALS.map((m) => {
      let l = ok.filter((f) => (f.recipe.ready ? m === "dinner" && o.readyMealsPerWeek > 0 : f.recipe.order ? f.recipe.meal === m && o.ordersPerWeek > 0 : f.recipe.meal === m));
      // Less usual recipes for that time of day: only used when restrictions leave few options.
      const regulars = l.filter((f) => !f.recipe.id.endsWith("_fallback"));
      if (regulars.length >= 6) l = regulars;
      if (!l.length) throw new TextError(T(`There are no ${MEAL_NAMES[m].en} recipes left for ${goals.name} with these restrictions.`, `No quedan recetas de ${MEAL_NAMES[m].es} para ${goals.name} con estas restricciones.`));
      return l;
    });
  });
  const allowedSets = lists.map((l) => l.map((x) => new Set(x)));
  const r = random(o.seed * 7919 + 17), draw = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const P = eaters.length, W = WEEKS;

  const month: Month = lists.map((l) => Array.from({ length: DAYS }, () => l.map((x) => draw(x))));
  const locked = new Set<number>();
  for (const { day, meal, recipes } of o.fixed ?? []) { locked.add(day * 4 + meal); recipes.forEach((x, p) => { month[p][day][meal] = toCard(catalog, x, index); }); }

  // Grams per food and week, and cost of each food over the month.
  const options = ids.map((i) => products.filter((p) => p.food === i));
  const eat = new Float64Array(ids.length * W), costOf = new Float64Array(ids.length);
  const batches = ids.map((i) => o.pantry.get(i) ?? []);
  let orders = 0;
  const portions = month.map((days, p) => days.map((d) => dayPortion(d, eaters[p].goals.kcal)));
  const addDay = (p: number, d: number, sign: number, touched: Set<number>) => {
    const day = month[p][d], f = portions[p][d].factor, w = Math.floor(d / 7);
    for (const x of day) {
      if (x.recipe.order) { orders += sign * x.recipe.order.price; continue; }
      for (const [i, g] of x.ingredients) { eat[i * W + w] += sign * g * f; touched.add(i); }
    }
  };
  const recost = (t: Iterable<number>) => {
    for (const i of t) costOf[i] = monthCost(options[i], catalog.foods[ids[i]].edible, catalog.foods[ids[i]].weeks, batches[i], eat, i * W);
  };
  const all = new Set<number>();
  for (let p = 0; p < P; p++) for (let d = 0; d < DAYS; d++) addDay(p, d, 1, all);
  recost(all);

  const misfit = eaters.map(({ person }) => new Map(usable.map((f) => [f, mismatch(catalog, f, person.tastes)])));
  const tasteScore = (p: number, w: number) => { let c = 0; for (const d of weekOf(p, w)) d.forEach((f, m) => (c += (m === 1 || m === 2 ? 0.6 : 0.3) * (misfit[p].get(f) ?? 0))); return c; };
  // A favorite asks to appear on some days of the week, not in every dish. If that person cannot eat it, it does not count.
  const favorites = eaters.map(({ person }, p) => (person.favorites ?? []).map((t) => { const f = findFavorite(catalog, t); return { ...f, recipes: new Set([...f.recipes].filter((id) => lists[p].some((l) => l.some((x) => x.recipe.id === id)))) }; }).filter((f) => f.recipes.size));
  const favoritesScore = (p: number, w: number) => { let c = 0; for (const f of favorites[p]) c += Math.max(0, f.timesPerWeek - weekOf(p, w).filter((d) => d.some((x) => f.recipes.has(x.recipe.id))).length); return 0.7 * Math.min(1, 8 / favorites[p].length) * c; };
  const eatsMeat = lists.map((l) => l[1].some((f) => f.animal && !f.recipe.ready && !f.recipe.order));
  const weekOf = (p: number, w: number) => month[p].slice(w * 7, w * 7 + 7);
  const scorePerson = (p: number, w: number) => nutritionPenalty(weekOf(p, w), eaters[p].goals, portions[p].slice(w * 7, w * 7 + 7)) + varietyPenalty(weekOf(p, w), w ? weekOf(p, w - 1) : null, eaters[p].goals.regular, eatsMeat[p]) + tasteScore(p, w) + favoritesScore(p, w);
  /** What the household shares during the week: different dishes to cook and times ready food is bought. */
  const scoreHousehold = (w: number) => {
    let c = 0, readyCount = 0, orderCount = 0;
    for (let d = w * 7; d < w * 7 + 7; d++) {
      let hasReady = false, hasOrder = false;
      for (let m = 0; m < 4; m++) {
        const seen = new Set<string>();
        for (let p = 0; p < P; p++) {
          const x = month[p][d][m].recipe;
          if (x.order) hasOrder ||= !x.order.family; else if (x.ready) hasReady = true;
          if (!x.order) seen.add(x.id);
        }
        if (seen.size > 1) c += (m === 1 || m === 2 ? 1 : 0.4) * EXTRA_DISH[o.cooking] * (seen.size - 1);
      }
      readyCount += +hasReady; orderCount += +hasOrder;
    }
    return P * (c + 1.5 * Math.max(0, readyCount - o.readyMealsPerWeek) + 3 * Math.max(0, orderCount - o.ordersPerWeek)
      + 0.8 * Math.max(0, o.readyMealsPerWeek - readyCount) + 2 * Math.max(0, o.ordersPerWeek - orderCount));
  };
  const personScore = eaters.map((_, p) => Array.from({ length: W }, (_, w) => scorePerson(p, w)));
  const householdScore = Array.from({ length: W }, (_, w) => scoreHousehold(w));
  const weight = P * W;
  const cost = () => { let s = orders; for (const c of costOf) s += c; return s; };
  const costScore = (c: number) => { const x = c / o.budget; return weight * (0.8 * x + 60 * Math.max(0, x - 0.985)); };
  let spending = cost(), e = personScore.flat().reduce((a, b) => a + b, 0) + householdScore.reduce((a, b) => a + b, 0) + costScore(spending);
  const snapshot = () => month.map((x) => x.map((d) => [...d]));
  let best = snapshot(), bestE = e, bestCost = spending;
  const steps = o.steps ?? 60000 + 30000 * P;

  for (let i = 0; i < steps; i++) {
    const T = 1.6 * (1 - i / steps) ** 2 + 0.004;
    const d = Math.floor(r() * DAYS), m = Math.floor(r() * 4), w = Math.floor(d / 7), roll = r(), who = Math.floor(r() * P);
    if (locked.has(d * 4 + m)) continue;
    // Changes one person's dish, copies someone else's, or gives the same one to everyone who can eat it.
    let next: Card, affected = [who];
    if (P > 1 && roll < 0.35) { next = draw(lists[who][m]); affected = eaters.map((_, p) => p).filter((p) => allowedSets[p][m].has(next)); }
    else if (P > 1 && roll < 0.5) { next = month[Math.floor(r() * P)][d][m]; if (!allowedSets[who][m].has(next)) continue; }
    else next = draw(lists[who][m]);
    affected = affected.filter((p) => month[p][d][m] !== next);
    if (!affected.length) continue;

    const oldOnes = affected.map((p) => month[p][d][m]), touched = new Set<number>(), ordersBefore = orders;
    for (const p of affected) addDay(p, d, -1, touched);
    const portionsBefore = affected.map((p) => portions[p][d]);
    for (const p of affected) { month[p][d][m] = next; portions[p][d] = dayPortion(month[p][d], eaters[p].goals.kcal); }
    for (const p of affected) addDay(p, d, 1, touched);
    const list = [...touched], before = list.map((k) => costOf[k]);
    recost(list);
    let e2 = e, spending2 = spending + orders - ordersBefore;
    list.forEach((k, j) => (spending2 += costOf[k] - before[j]));
    e2 += costScore(spending2) - costScore(spending);
    const h2 = scoreHousehold(w); e2 += h2 - householdScore[w];
    const changes: [number, number, number][] = [];
    for (const p of affected) for (const s of w < W - 1 ? [w, w + 1] : [w]) { const v = scorePerson(p, s); changes.push([p, s, v]); e2 += v - personScore[p][s]; }

    if (e2 <= e || r() < Math.exp((e - e2) / T)) {
      e = e2; spending = spending2; householdScore[w] = h2;
      for (const [p, s, v] of changes) personScore[p][s] = v;
      if (e < bestE - 1e-9 && i > steps * 0.5) { bestE = e; bestCost = spending; best = snapshot(); }
    } else {
      const junk = new Set<number>();
      for (const p of affected) addDay(p, d, -1, junk);
      affected.forEach((p, j) => { month[p][d][m] = oldOnes[j]; portions[p][d] = portionsBefore[j]; });
      for (const p of affected) addDay(p, d, 1, junk);
      list.forEach((k, j) => (costOf[k] = before[j]));
      orders = ordersBefore;
    }
  }
  return { month: best, cost: bestCost };
}
