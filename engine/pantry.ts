/** What is left at home halfway through a plan: what was bought minus what was eaten. Used to rebuild the menu without buying again. */
import type { Pantry, Batch } from "./shopping.ts";
import type { Household, Plan } from "./plan.ts";
import type { Catalog } from "./types.ts";

export type AtHome = number | { grams: number; weeks: number };

/**
 * `daysEaten`: days of the plan that already went by. `bought(week, food)`: whether that line of the list was bought.
 * Anything that expires in less than half a week is not counted.
 */
export function leftovers(catalog: Catalog, household: Pick<Household, "pantry">, plan: Plan, daysEaten: number, bought: (week: number, food: string) => boolean): Record<string, AtHome> {
  const home: Pantry = new Map(); // `expires` in weeks since the start of the plan
  const add = (id: string, l: Batch) => home.set(id, [...(home.get(id) ?? []), l]);
  for (const [id, x] of Object.entries(household.pantry ?? {})) if (catalog.foods[id]) add(id, typeof x === "number" ? { grams: x, expires: Math.max(1, catalog.foods[id].weeks) } : { grams: x.grams, expires: x.weeks });
  const currentWeek = daysEaten / 7;
  const enters = (w: number) => { for (const l of plan.purchases[w]?.lines ?? []) if (catalog.foods[l.food] && bought(w + 1, l.food)) add(l.food, { grams: l.grams, expires: w + catalog.foods[l.food].weeks }); };
  // Someone may tick purchases for a week that has not started yet.
  for (let d = 0; d < Math.max(daysEaten, 28); d++) {
    if (d % 7 === 0) enters(d / 7);
    if (d >= daysEaten) continue;
    for (const c of plan.days[d]?.meals ?? []) for (const { dish } of c.perPerson) for (const i of dish.ingredients) {
      const id = i.food;
      if (!catalog.foods[id]) continue; // removed from the catalog after this plan was made
      let missing = i.grams / catalog.foods[id].edible;
      for (const l of (home.get(id) ?? []).sort((a, b) => a.expires - b.expires)) { const used = Math.min(l.grams, missing); l.grams -= used; missing -= used; }
    }
  }
  const r: Record<string, AtHome> = {};
  for (const [id, batches] of home) {
    const alive = batches.filter((l) => l.expires - currentWeek >= 0.5 && l.grams >= 1);
    if (!alive.length) continue;
    // One batch per food is kept, with the earliest expiry: that way it never promises too much.
    r[id] = { grams: Math.round(alive.reduce((s, l) => s + l.grams, 0)), weeks: Math.max(1, Math.floor(Math.min(...alive.map((l) => l.expires)) - currentWeek)) };
  }
  return r;
}
