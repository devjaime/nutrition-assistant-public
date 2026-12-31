/** Administration: what the CLI, the MCP server and the backoffice need beyond a single household. */
import { z } from "zod";
import { budgetOfMonth } from "../engine/budget.ts";
import type { CatalogKind } from "../engine/catalog.ts";
import { T } from "../engine/i18n.ts";
import type { Catalog, Food, Product, Recipe } from "../engine/types.ts";
import { catalog as builtIn } from "../tools/households.ts";
import { ALLERGENS, MealId, STORES } from "../tools/schema.ts";
import type { Db, Query } from "./db.ts";
import { ApiError, notFound, type Service } from "./service.ts";

const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,59}$/i), text = z.strictObject({ en: z.string().trim().min(1).max(600), es: z.string().trim().min(1).max(600) });
const amount = z.number().min(0).max(10000);
const FoodInput = z.strictObject({
  name: text, group: z.enum(["vegetable", "tuber", "fruit", "legume", "grain", "poultry", "red_meat", "fish", "egg", "dairy", "fat", "condiment", "sweet", "other", "ready"]),
  edible: z.number().positive().max(1).describe("Share left after peeling and boning"), weeks: z.number().int().min(1).max(104).describe("Weeks it keeps"),
  allergens: z.array(z.enum([...ALLERGENS, "lactose", "unknown"])), origin: z.enum(["plant", "dairy", "egg", "meat", "fish"]),
  per100: z.strictObject({ kcal: amount, protein: amount, fat: amount, saturated: amount, carbs: amount, fiber: amount, sodium: amount.max(50000) }), source: z.string().min(1).max(300),
});
const ProductInput = z.strictObject({ food: id, store: z.enum(STORES), name: z.string().trim().min(1).max(200), grams: z.number().positive().max(50_000), price: z.number().int().positive().max(1_000_000), url: z.string().max(500).refine((x) => !x || /^https:\/\//.test(x), "https").optional(), capturedAt: z.string().max(40).optional(), allergens: z.array(z.string()).optional(), sample: z.boolean().optional() });
const RecipeInput = z.strictObject({ name: text, meal: MealId, minutes: z.number().int().min(0).max(600), steps: text, ingredients: z.record(id, z.number().positive().max(2000)).refine((x) => Object.keys(x).length > 0), ready: z.boolean().optional() });
/** Changing an entry sends only the fields that change. A new one needs them all. */
export const AdminInputs = { food: FoodInput.partial(), product: ProductInput.partial(), recipe: RecipeInput.partial() };
const FULL = { food: FoodInput, product: ProductInput, recipe: RecipeInput };

const find = (c: Catalog, kind: CatalogKind, key: string): Food | Product | Recipe | undefined => (kind === "food" ? c.foods[key] : kind === "product" ? c.products.find((p) => p.id === key) : c.recipes.find((r) => r.id === key));
const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const has = (q: string | undefined, ...xs: string[]) => !q || xs.some((x) => plain(x).includes(plain(q)));
const DAY_MS = 864e5;

export type AdminFilter = Partial<Record<"q" | "food" | "store" | "meal" | "limit" | "period", string>>;

export function createAdmin(db: Db, s: Service) {
  const limit = (f: AdminFilter, max: number) => Math.min(max, Math.max(1, Math.floor(Number(f.limit)) || max));
  const changed = async (q: Query, kind: CatalogKind) => new Map((await q("select id, data is null as hidden from catalog_changes where kind = $1", [kind])).map((x) => [x.id, x.hidden ? "hidden" : "changed"]));
  const currentPlans = async () => (await db.q("select p.id, p.household_id, h.data_key, h.data, p.starts_on::text, p.summary from plans p join households h on h.id = p.household_id where p.ends_on is null order by p.created_at desc")).map((p) => {
    const box = db.vault.box(p.household_id, p.data_key), x = box.open(p.summary, `plans.summary:${p.id}`);
    return { id: p.id, household_id: p.household_id as string, name: box.open(p.data, `households:${p.household_id}`).name, starts_on: p.starts_on, cost: x.monthlyCost, budget: x.monthlyBudget, affordable: x.affordable, days: x.days, notices: x.notices };
  });
  /** Sealed names of the households, by id. */
  const names = async () => new Map((await db.q("select id, data_key, data from households")).map((h) => [h.id as string, db.vault.box(h.id, h.data_key).open(h.data, `households:${h.id}`).name as string]));
  const planRow = (p: any) => ({ id: p.id, householdId: p.household_id, household: p.name, startsOn: p.starts_on, day: Math.round((Date.parse(s.today()) - Date.parse(p.starts_on)) / DAY_MS) + 1, days: p.days, monthlyCost: p.cost, monthlyBudget: p.budget, affordable: p.affordable, notices: p.notices });

  const notInUse = async (q: Query, food: string) => {
    const c = await s.catalogNow(q), uses = [...c.recipes.filter((r) => food in r.ingredients && !r.lactoseFree).map((r) => r.id), ...c.products.filter((p) => p.food === food).map((p) => p.id)];
    if (uses.length) throw new ApiError(409, T(`Some recipes or products still use it: ${uses.slice(0, 8).join(", ")}.`, `Todavía lo usan recetas o productos: ${uses.slice(0, 8).join(", ")}.`));
  };

  const a = {
    /** The first screen of the backoffice. */
    async overview() {
      const [n] = await db.q(`select (select count(*)::int from households) as households, (select count(*)::int from people) as people, (select count(*)::int from plans) as "plansMade",
        (select count(*)::int from plans where ends_on is null) as "currentPlans", (select count(*)::int from prices) as "householdPrices", (select count(*)::int from catalog_changes) as "catalogChanges",
        (select count(*)::int from weigh_ins where date > $1::date - 30) as "weighInsLast30Days", (select count(*)::int from logs where date > $1::date - 30) as "logsLast30Days"`, [s.today()]);
      const c = await s.catalogNow(db.q), plans = (await currentPlans()).map(planRow), dates = c.products.map((p) => p.capturedAt.slice(0, 10)).sort();
      const byStore = [...new Set(c.products.map((p) => p.store))].map((store) => { const ps = c.products.filter((p) => p.store === store); return { store, products: ps.length, foods: new Set(ps.map((p) => p.food)).size, oldestPrice: ps.map((p) => p.capturedAt).sort()[0].slice(0, 10) }; });
      const priced = new Set(c.products.map((p) => p.food));
      return {
        date: s.today(), ...n, overBudget: plans.filter((p) => !p.affordable).length, finishedPlans: plans.filter((p) => p.day > p.days).length,
        catalog: { foods: Object.keys(c.foods).length, products: c.products.length, recipes: c.recipes.filter((r) => !r.lactoseFree).length, foodsWithoutPrice: Object.keys(c.foods).filter((i) => !priced.has(i)), oldestPrice: dates[0] ?? null, newestPrice: dates.at(-1) ?? null, byStore },
        spending: await a.spending(), activity: await a.activity({ limit: "10" }),
      };
    },
    async households() {
      const rows = await db.q(`select h.id, h.data_key, h.data, h.lang, h.created_at::text as created, (select count(*)::int from people p where p.household_id = h.id) as people,
        (select max(at)::text from activity x where x.household_id = h.id) as last from households h order by h.created_at, h.id`);
      const plans = new Map((await currentPlans()).map((p) => [p.household_id, planRow(p)]));
      return rows.map((h) => { const p = plans.get(h.id), f = db.vault.box(h.id, h.data_key).open(h.data, `households:${h.id}`); return { id: h.id, name: f.name, lang: h.lang, people: h.people, monthlyBudget: budgetOfMonth(f.settings, s.today().slice(0, 7)), plan: p ? { startsOn: p.startsOn, day: p.day, monthlyCost: p.monthlyCost, affordable: p.affordable } : null, createdAt: h.created, lastActivity: h.last }; });
    },
    plans: async () => (await currentPlans()).map(planRow),
    /** Actual spending against the estimate, per household, for the current plans. */
    async spending() {
      const rows = await db.q("select p.id, p.household_id, c.week, c.food, c.actual_price from purchases c join plans p on p.id = c.plan_id where p.ends_on is null order by c.week"), known = await names(), weeks = new Map<string, any[]>();
      for (const p of await db.q("select p.id, p.household_id, p.data, h.data_key from plans p join households h on h.id = p.household_id where p.ends_on is null and exists (select 1 from purchases c where c.plan_id = p.id)")) weeks.set(p.id, db.vault.box(p.household_id, p.data_key).open(p.data, `plans:${p.id}`).plan.purchases);
      const r = new Map<string, { householdId: string; household: string; products: number; estimated: number; actual: number }>();
      for (const c of rows) {
        const l = weeks.get(c.id)?.[c.week - 1]?.lines.find((x: any) => x.food === c.food);
        if (!l) continue;
        const h = r.get(c.household_id) ?? { householdId: c.household_id, household: known.get(c.household_id)!, products: 0, estimated: 0, actual: 0 };
        h.products++; h.estimated += l.cost; h.actual += c.actual_price ?? l.cost; r.set(c.household_id, h);
      }
      return [...r.values()].sort((a, b) => a.household.localeCompare(b.household));
    },
    async activity(f: AdminFilter) {
      const known = await names();
      return (await db.q(`select at::text, actor, action, household_id as "householdId", target from activity order by id desc limit $1`, [limit(f, 200)])).map(({ target, ...x }) => ({ ...x, household: known.get(x.householdId) ?? null, target }));
    },

    async foods(f: AdminFilter) {
      const c = await s.catalogNow(db.q), ch = await changed(db.q, "food"), offers = new Map<string, number>(), recipes = new Map<string, number>();
      for (const p of c.products) offers.set(p.food, (offers.get(p.food) ?? 0) + 1);
      for (const r of c.recipes) for (const i of Object.keys(r.ingredients)) recipes.set(i, (recipes.get(i) ?? 0) + 1);
      return Object.values(c.foods).filter((x) => has(f.q, x.id, x.name.en, x.name.es)).slice(0, limit(f, 500)).map((x) => ({ id: x.id, name: x.name, group: x.group, kcal: x.per100.kcal, products: offers.get(x.id) ?? 0, recipes: recipes.get(x.id) ?? 0, changed: ch.has(x.id) }));
    },
    async products(f: AdminFilter) {
      const c = await s.catalogNow(db.q), ch = await changed(db.q, "product");
      return c.products.filter((p) => (!f.food || p.food === f.food) && (!f.store || p.store === f.store) && has(f.q, p.id!, p.name, p.food))
        .slice(0, limit(f, 500)).map((p) => ({ id: p.id, name: p.name, food: p.food, store: p.store, grams: p.grams, price: p.price, pricePerKg: Math.round((p.price / p.grams) * 1000), capturedAt: p.capturedAt.slice(0, 10), changed: ch.has(p.id!), ...(p.sample && { sample: true }) }));
    },
    async recipes(f: AdminFilter) {
      const c = await s.catalogNow(db.q), ch = await changed(db.q, "recipe");
      return c.recipes.filter((r) => !r.lactoseFree && (!f.meal || r.meal === f.meal) && (!f.food || f.food in r.ingredients) && has(f.q, r.id, r.name.en, r.name.es)).slice(0, limit(f, 500)).map((r) => {
        const kcal = Object.entries(r.ingredients).reduce((t, [i, g]) => t + (c.foods[i].per100.kcal * g) / 100, 0);
        return { id: r.id, name: r.name, meal: r.meal, minutes: r.minutes, kcal: Math.round(kcal), ready: !!r.ready, changed: ch.has(r.id) };
      });
    },
    async entry(kind: CatalogKind, key: string, q: Query = db.q) { // inside a transaction, pass its own `q`
      const x = find(await s.catalogNow(q), kind, key);
      if (!x) throw notFound(T(`There is no ${kind} "${key}".`, `No existe "${key}" en la lista de ${{ food: "alimentos", product: "productos", recipe: "recetas" }[kind]}.`));
      return x;
    },
    /** Creates or changes an entry. The result has to be complete and point only to things that exist. */
    save: (kind: CatalogKind, key: string, x: object) => db.tx(async (q) => {
      if (!id.safeParse(key).success || (kind === "recipe" && key.endsWith("_lf"))) throw new ApiError(400, T("That id does not work. Use letters, numbers, hyphens or underscores.", "Ese id no sirve. Usa letras, números o guiones."));
      const c = await s.catalogNow(q), old = find(c, kind, key) as any, merged: any = { ...(old ?? {}), ...x };
      if (kind === "product" && (!merged.capturedAt || "price" in x && !("capturedAt" in x))) merged.capturedAt = s.today();
      if ("price" in x && !("sample" in x)) delete merged.sample; // a price someone writes is no longer an example
      const { id: _, lactoseFree: __, ...fields } = merged, r = FULL[kind].safeParse(fields);
      if (!r.success) { const list = r.error.issues.map((i) => i.path.join(".") || "*").join(", "); throw new ApiError(400, T(`These fields are missing or not valid: ${list}.`, `Estos campos faltan o no son válidos: ${list}.`)); }
      const data: any = { id: key, ...(kind === "product" && { url: "" }), ...r.data }, unknown = (kind === "recipe" ? Object.keys(data.ingredients) : kind === "product" ? [data.food] : []).filter((i: string) => !c.foods[i]);
      if (unknown.length) throw new ApiError(400, T(`I do not know these foods: ${unknown.join(", ")}.`, `No conozco estos alimentos: ${unknown.join(", ")}.`));
      await q("insert into catalog_changes (kind, id, data) values ($1, $2, $3::jsonb) on conflict (kind, id) do update set data = excluded.data, updated_at = now()", [kind, key, JSON.stringify(data)]);
      if (kind === "product") await q("delete from store_prices where product_id = $1", [key]); // what was just written counts until the next check
      return data;
    }),
    /** Takes an entry out of the app. `restore` brings back the ones that came with it. */
    remove: (kind: CatalogKind, key: string) => db.tx(async (q) => {
      await a.entry(kind, key, q);
      if (kind === "food") await notInUse(q, key);
      await q("insert into catalog_changes (kind, id, data) values ($1, $2, null) on conflict (kind, id) do update set data = null, updated_at = now()", [kind, key]);
      return { ok: true };
    }),
    async restore(kind: CatalogKind, key: string) {
      if (kind === "food" && !builtIn.foods[key]) await notInUse(db.q, key); // it only exists because of the change
      const gone = await db.q("delete from catalog_changes where kind = $1 and id = $2 returning id", [kind, key]);
      if (!gone.length) throw notFound(T(`"${key}" has no changes to undo.`, `"${key}" no tiene cambios que deshacer.`));
      return { ok: true, stillExists: !!find(await s.catalogNow(db.q), kind, key) };
    },
    record: (actor: "household" | "admin", action: string, household: string | null, target: string | null, account: string | null = null) => db.q("insert into activity (actor, action, household_id, target, account_id) values ($1, $2, $3, $4, $5)", [actor, action, household, target, account]),
  };
  return a;
}
export type Admin = ReturnType<typeof createAdmin>;
