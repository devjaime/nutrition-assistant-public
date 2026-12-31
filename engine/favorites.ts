import type { Catalog, Recipe } from "./types.ts";

/** What the family writes in their own words, in English or Spanish, mapped to the dishes that have it. */
export interface Favorite { text: string; recipes: Set<string>; timesPerWeek: number }

const GROUPS: [string[], (a: Catalog["foods"][string]) => boolean, number][] = [
  [["carne roja", "carne de vacuno", "vacuno", "bistec", "asado", "red meat", "beef", "steak"], (a) => ["beef_round", "ground_beef"].includes(a.id), 2],
  [["carne", "meat"], (a) => ["poultry", "red_meat"].includes(a.group), 3],
  [["pescado", "marisco", "fish", "seafood"], (a) => a.group === "fish", 2],
  [["verdura", "ensalada", "vegetable", "veggie", "salad"], (a) => a.group === "vegetable", 5],
  [["fruta", "fruit"], (a) => a.group === "fruit", 5],
  [["legumbre", "legume", "pulse"], (a) => ["lentils", "beans", "chickpeas"].includes(a.id), 3],
  [["dulce", "postre", "sweet", "dessert"], (a) => a.group === "sweet", 1],
  [["pan", "bread"], (a) => ["marraqueta", "wholemeal_bread"].includes(a.id), 3],
  [["whole wheat bread", "brown bread"], (a) => a.id === "wholemeal_bread", 3],
  [["queso", "cheese"], (a) => ["quesillo", "gouda", "quesillo_lf", "gouda_lf"].includes(a.id), 3],
];
const STOP_WORDS = new Set(["de", "del", "con", "al", "a", "la", "el", "las", "los", "en", "y", "lata", "molde", "the", "of", "with", "and", "in"]);
export const words = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((x) => x && !STOP_WORDS.has(x))
  .map((x) => x.replace(/(es|s|e)$/, "").replace(/z$/, "c").replace(/y$/, "i"));

/** Looks for a group first, then a food and finally a dish. If nothing matches, `recipes` is empty. */
export function findFavorite(catalog: Catalog, text: string): Favorite {
  const q = words(text), same = (t: string) => words(t).join(" ") === q.join(" ");
  const madeWith = (ok: (a: Catalog["foods"][string]) => boolean) => (r: Recipe) => Object.entries(r.ingredients).some(([i, g]) => { const a = catalog.foods[i]; return a.group !== "ready" && ok(a) && (g >= 20 ||["condiment", "fat"].includes(a.group)); });
  const pick = (ok: (r: Recipe) => boolean, timesPerWeek: number): Favorite => ({ text, recipes: new Set(catalog.recipes.filter(ok).map((r) => r.id)), timesPerWeek });
  if (!q.length) return pick(() => false, 0);
  const group = GROUPS.find(([ns]) => ns.some(same));
  if (group) return pick(madeWith(group[1]), group[2]);
  const hasAll = (t: string) => { const ps = new Set(words(t)); return q.every((x) => ps.has(x)); };
  const foods = new Set(Object.values(catalog.foods).filter((a) => a.group !== "ready" && (hasAll(a.name.es) || hasAll(a.name.en))).map((a) => a.id));
  if (foods.size) return pick(madeWith((a) => foods.has(a.id)), 3);
  return pick((r) => hasAll(r.name.es) || hasAll(r.name.en), 1);
}
