/**
 * The free plan and the paid one. The subscription belongs to the household, not to a person: the budget, the menu and the shopping are one.
 * Off unless `NUTRITION_PLANS=on`, and then a household without a row in `subscriptions` is on the free plan.
 * Nothing here charges money. Until a payment provider is chosen there are two ways to the paid plan: a trial and a gift from the administration.
 * Health is never behind the paid plan: allergies, notices, tests, goals and what someone logs, nor downloading or deleting data. See docs/plans.md.
 */
import { z } from "zod";
import { T } from "../engine/i18n.ts";
import type { Plan } from "../engine/plan.ts";
import { addDays } from "../engine/progress.ts";
import type { Db } from "./db.ts";
import { ApiError, type Service } from "./service.ts";

export type PlanId = "free" | "family";
/** `null` is without a limit of its own: the app's limits still apply. */
export interface Limits { people: number; /** Days of the menu in view, counting today. */ menuDays: number | null; stores: number | null; /** Days between one menu and the next when nothing changed. */ rebuildDays: number | null; compareStores: boolean; spending: boolean; longProgress: boolean }
export const LIMITS: Record<PlanId, Limits> = {
  free: { people: 2, menuDays: 3, stores: 1, rebuildDays: 7, compareStores: false, spending: false, longProgress: false },
  family: { people: 10, menuDays: null, stores: null, rebuildDays: null, compareStores: true, spending: true, longProgress: true },
};
/** Example amounts in Chilean pesos, with VAT, for the whole household. Nobody is charged. */
export const PRICES = { month: 1000, year: 10000 };
export const TRIAL_DAYS = 30;
export const PlanInputs = { gift: z.strictObject({ until: z.iso.date().optional() }) };

export interface Subscription { on: boolean; plan: PlanId; /** Why it is on the paid plan. */ kind: "trial" | "gift" | null; /** Last day of the paid plan. Empty when it has no end. */ until: string | null; trialAvailable: boolean; trialDays: number; limits: Limits; prices: typeof PRICES; /** Whether it can be bought today. */ forSale: boolean }

const paid = (m: { en: string; es: string }) => new ApiError(402, m);
const weekOf = (day: number) => Math.ceil(day / 7);

export function createPlans(db: Db, s: Service, on = false) {
  const p = {
    on,
    async of(household: string): Promise<Subscription> {
      const [x] = on ? await db.q("select kind, until::text, trial_used from subscriptions where household_id = $1", [household]) : [];
      const active = !on || (!!x?.kind && (x.until === null || x.until >= s.today())), plan: PlanId = active ? "family" : "free";
      return { on, plan, kind: active ? x?.kind ?? null : null, until: active ? x?.until ?? null : null, trialAvailable: on && !active && !x?.trial_used, trialDays: TRIAL_DAYS, limits: LIMITS[plan], prices: PRICES, forSale: false };
    },
    /** Once per household, without a card, and it ends by itself. */
    async startTrial(household: string) {
      if (!on) throw new ApiError(409, T("Here everything is already included.", "Aquí ya está todo incluido."));
      if ((await p.of(household)).plan === "family") throw new ApiError(409, T("Your family already has the Family plan.", "Tu familia ya tiene el plan Familia."));
      const [x] = await db.q(`insert into subscriptions (household_id, kind, until, trial_used) values ($1, 'trial', $2, true)
        on conflict (household_id) do update set kind = 'trial', until = excluded.until, trial_used = true, changed_at = now() where not subscriptions.trial_used returning household_id`, [household, addDays(s.today(), TRIAL_DAYS - 1)]);
      if (!x) throw new ApiError(409, T("Your family already used the trial.", "Tu familia ya usó la prueba."));
      return p.of(household);
    },
    /** From the administration: the paid plan without paying, with or without an end. */
    async give(household: string, { until }: z.infer<typeof PlanInputs.gift>) {
      await s.houseOf(db.q, household);
      if (until && until < s.today()) throw new ApiError(400, T("That date already went by.", "Esa fecha ya pasó."));
      await db.q("insert into subscriptions (household_id, kind, until) values ($1, 'gift', $2) on conflict (household_id) do update set kind = 'gift', until = excluded.until, changed_at = now()", [household, until ?? null]);
      return p.of(household);
    },
    /** Back to the free plan. No data is deleted. */
    async end(household: string) {
      await s.houseOf(db.q, household);
      await db.q("update subscriptions set kind = null, until = null, changed_at = now() where household_id = $1", [household]);
      return p.of(household);
    },

    /** Before a household route runs: refuses what the free plan does not have. */
    async check(household: string, route: string, params: string[], body: any, filter: { period?: string }) {
      if (!on || !["add_person", "update_household", "create_plan", "purchases", "mark_purchase", "spending", "progress"].includes(route)) return;
      const { limits: l } = await p.of(household);
      if (route === "add_person" && l.people < LIMITS.family.people && (await db.q("select count(*)::int as n from people where household_id = $1", [household]))[0].n >= l.people) throw paid(T(`The free plan is for up to ${l.people} people. With the Family plan you can add up to ${LIMITS.family.people}.`, `El plan gratis es para hasta ${l.people} personas. Con el plan Familia pueden ser hasta ${LIMITS.family.people}.`));
      if (route === "update_household" && l.stores && (body?.settings?.stores?.length ?? 0) > l.stores) throw paid(T("The free plan uses one supermarket. The Family plan combines them all.", "El plan gratis usa un supermercado. El plan Familia los combina todos."));
      if (route === "spending" && !l.spending) throw paid(T("Following what you spend is part of the Family plan.", "El seguimiento del gasto es parte del plan Familia."));
      if (route === "progress" && !l.longProgress && ["month", "year"].includes(filter.period ?? "")) throw paid(T("Progress by month and year is part of the Family plan.", "El progreso por mes y año es parte del plan Familia."));
      if ((route === "purchases" || route === "mark_purchase") && l.menuDays && +params[0] > weekOf((await s.plan(household)).day + l.menuDays - 1)) throw paid(T("The free plan shows this week's list. The Family plan shows the whole month.", "El plan gratis muestra la lista de esta semana. El plan Familia muestra el mes completo."));
      if (route === "create_plan") await beforeMenu(household, l);
    },
    /** Takes out of an answer what the free plan does not show, and tells the app which plan the household has. */
    async filter(household: string, route: string, r: any): Promise<any> {
      if (!on || !["household", "plan", "create_plan", "budget"].includes(route)) return r;
      const sub = await p.of(household), l = sub.limits;
      if (route === "household") return { ...r, subscription: sub };
      if (route === "budget") return l.spending ? r : { ...r, months: r.months.map((m: object) => ({ ...m, spent: null })) };
      return { ...r, plan: menuFor(r.plan, r.day ?? 1, l) };
    },
  };

  async function beforeMenu(household: string, l: Limits) {
    const h = await s.household(household), v = l.rebuildDays ? await s.plan(household).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; }) : null;
    // When something about the family changed, such as an allergy or a condition, the menu can always be built again.
    if (v && l.rebuildDays && !h.menuOutdated && v.plan.days.length && v.day <= l.rebuildDays) throw paid(T(`The free plan builds a menu every ${l.rebuildDays} days, or when something about your family changes. The Family plan builds it whenever you want.`, `El plan gratis arma un menú cada ${l.rebuildDays} días, o cuando algo cambia en tu familia. El plan Familia lo rehace cuando quieras.`));
    const stores: string[] = h.settings.stores ?? ["santaisabel", "jumbo", "lider"];
    // Lider only has the prices of the family's own receipts, so on its own it is used only if it is the one they chose.
    if (l.stores && (stores.length > l.stores || !h.settings.stores)) await s.updateHousehold(household, { settings: { stores: [stores.find((x) => x !== "lider") ?? stores[0]] as any } });
  }
  return p;
}
export type Plans = ReturnType<typeof createPlans>;

/** The days outside the view stay in their place, empty, so that the day of the menu still counts the same. */
export function menuFor(plan: Plan, day: number, l: Limits): Plan {
  const until = l.menuDays ? day + l.menuDays - 1 : Infinity;
  return {
    ...plan, days: plan.days.map((d, i) => (i + 1 > until ? { ...d, meals: [] } : d)),
    purchases: plan.purchases.map((x, i) => (i + 1 > weekOf(until) ? { ...x, lines: [] } : x)), ...(!l.compareStores && { byStore: [] }),
  };
}
