/** The food, product and recipe tables, plus the changes made from the administration (CLI or MCP). */
import { T } from "./i18n.ts";
import type { Catalog, Food, Product, Recipe } from "./types.ts";

export type CatalogKind = "food" | "product" | "recipe";
/** `data: null` hides an entry that came with the app. */
export interface CatalogChange { kind: CatalogKind; id: string; data: Food | Product | Recipe | null }

const LACTOSE_FREE: Record<string, string> = { semi_milk: "milk_lf", yogurt: "yogurt_lf", quesillo: "quesillo_lf", gouda: "gouda_lf" };

/** The same recipe with lactose-free dairy, or null if it has no dairy to swap. */
function lactoseFreeVersion(r: Recipe): Recipe | null {
  if (r.lactoseFree || !Object.keys(r.ingredients).some((i) => i in LACTOSE_FREE)) return null;
  return {
    ...r, id: `${r.id}_lf`, lactoseFree: true, steps: T(`${r.steps.en} Use lactose-free dairy.`, `${r.steps.es} Usa lácteos sin lactosa.`),
    ingredients: Object.fromEntries(Object.entries(r.ingredients).map(([i, g]) => [LACTOSE_FREE[i] ?? i, g])),
  };
}

export function withChanges(base: Catalog, changes: CatalogChange[]): Catalog {
  if (!changes.length) return base;
  const foods = new Map(Object.entries(base.foods)), products = new Map(base.products.map((p) => [p.id!, p])), recipes = new Map(base.recipes.map((r) => [r.id, r]));
  const put = <X>(m: Map<string, X>, id: string, x: X | null) => { if (x) m.set(id, x); else m.delete(id); };
  for (const c of changes) {
    if (c.kind === "food") put(foods, c.id, c.data as Food | null);
    else if (c.kind === "product") put(products, c.id, c.data as Product | null);
    else { const r = c.data as Recipe | null; put(recipes, c.id, r); put(recipes, `${c.id}_lf`, r && lactoseFreeVersion(r)); }
  }
  // Nothing may point to a food that is no longer there.
  return {
    foods: Object.fromEntries(foods), products: [...products.values()].filter((p) => foods.has(p.food)),
    recipes: [...recipes.values()].filter((r) => Object.keys(r.ingredients).every((i) => foods.has(i))),
  };
}
