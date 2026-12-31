/** From grams eaten to packages bought, carrying what is left from one week to the next. */
import type { Text } from "./i18n.ts";
import type { AtHome } from "./pantry.ts";
import type { Catalog, Product } from "./types.ts";

export interface PurchaseLine { food: string; name: Text; product: string; store: string; url: string; packages: number; grams: number; cost: number; sample?: boolean }
export interface Purchase { lines: PurchaseLine[]; total: number; unavailable: string[] }
export interface Batch { grams: number; expires: number }
export type Pantry = Map<string, Batch[]>;

export function initialPantry(catalog: Catalog, atHome: Record<string, AtHome> = {}): Pantry {
  return new Map(Object.entries(atHome).map(([id, x]) => [id, typeof x === "number" ? { grams: x, weeks: catalog.foods[id]?.weeks } : x] as const)
    .filter(([id, x]) => catalog.foods[id] && x.grams > 0).map(([id, x]) => [id, [{ grams: x.grams, expires: Math.max(1, x.weeks) }]]));
}

/** The product that covers what is missing at the lowest cost. On a tie, the one that brings more. */
export function bestOption(products: Product[], grams: number): { p: Product; n: number; cost: number } | null {
  let best: { p: Product; n: number; cost: number } | null = null;
  for (const p of products) {
    const n = Math.max(1, Math.ceil(grams / p.grams - 0.03)); // tolerates being 3% short
    const cost = n * p.price;
    if (!best || cost < best.cost || (cost === best.cost && n * p.grams > best.n * best.p.grams)) best = { p, n, cost };
  }
  return best;
}

/** Cost of one food over the whole month, given how much is eaten each week. Fast version of `buyWeek`. */
export function monthCost(options: Product[], edible: number, weeks: number, onHand: Batch[], eat: ArrayLike<number>, since: number): number {
  let total = 0;
  let batches = onHand.length ? onHand.map((l) => ({ ...l })) : [];
  for (let w = 0; w < 4; w++) {
    let missing = eat[since + w] / edible;
    for (const l of batches) if (l.expires > w && l.grams > 0) { const used = Math.min(l.grams, missing); l.grams -= used; missing -= used; }
    if (missing <= 0.5) continue;
    let best = Infinity, brings = 0;
    for (const p of options) {
      const n = Math.max(1, Math.ceil(missing / p.grams - 0.03)), c = n * p.price;
      if (c < best || (c === best && n * p.grams > brings)) { best = c; brings = n * p.grams; }
    }
    if (best === Infinity) continue;
    total += best;
    if (brings > missing) batches = [...batches, { grams: brings - missing, expires: w + weeks }];
  }
  return total;
}

/** `eat` is edible grams per food. Modifies the pantry. */
export function buyWeek(catalog: Catalog, eat: Map<string, number>, pantry: Pantry, week: number, stores?: string[]): Purchase {
  const lines: PurchaseLine[] = [], unavailable: string[] = [];
  for (const [id, edibleGrams] of eat) {
    const a = catalog.foods[id];
    let missing = edibleGrams / a.edible;
    const batches = (pantry.get(id) ?? []).filter((l) => l.expires > week).sort((x, y) => x.expires - y.expires);
    for (const l of batches) { const used = Math.min(l.grams, missing); l.grams -= used; missing -= used; }
    if (missing > 0.5) {
      const op = bestOption(catalog.products.filter((p) => p.food === id && (!stores || stores.includes(p.store))), missing);
      if (!op) unavailable.push(id);
      else {
        const g = op.n * op.p.grams;
        lines.push({ food: id, name: a.name, product: op.p.name, store: op.p.store, url: op.p.url, packages: op.n, grams: Math.round(g), cost: op.cost, ...(op.p.sample && { sample: true }) });
        if (g > missing) batches.push({ grams: g - missing, expires: week + a.weeks });
      }
    }
    pantry.set(id, batches.filter((l) => l.grams > 0.5));
  }
  return { lines, unavailable, total: lines.reduce((s, l) => s + l.cost, 0) };
}
