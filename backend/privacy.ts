/**
 * Who sees what inside a household, when people have accounts.
 * Everyone sees the menu, the portions, the shopping and what each person cannot eat: that is needed to cook safely.
 * Health data (body, conditions, medication, tests, goals, diary, progress) is seen by the person, and by the others only if that person
 * chose so. For people without an account, whoever manages the household takes care of it.
 */
import type { Goals } from "../engine/goals.ts";
import { T, type Text } from "../engine/i18n.ts";
import type { Plan } from "../engine/plan.ts";
import type { Db } from "./db.ts";
import { ApiError, type Service } from "./service.ts";

export interface Viewer { account: string; household: string; role: "owner" | "member"; person: string | null }
interface Someone { id: string; name: string; hasAccount: boolean; see: boolean; edit: boolean }

/**
 * What each route of a household needs. `see` and `edit` are about the person in the address. A route that is not here is refused.
 * `admin` says what the administration gets online: `result` = the answer, `done` = only that it was done, `no` = nothing.
 */
export const RULES: Record<string, { who: "all" | "owner" | "see" | "edit" | "nobody"; admin: "result" | "done" | "no" }> = {
  household: { who: "all", admin: "result" }, update_household: { who: "all", admin: "done" }, delete_household: { who: "nobody", admin: "done" }, export: { who: "all", admin: "no" },
  add_person: { who: "owner", admin: "done" }, update_person: { who: "edit", admin: "done" }, delete_person: { who: "owner", admin: "done" },
  add_labs: { who: "edit", admin: "done" }, add_log: { who: "edit", admin: "done" }, add_weigh_in: { who: "edit", admin: "done" }, remove_log: { who: "edit", admin: "done" }, mark_meal: { who: "edit", admin: "done" },
  add_reflection: { who: "edit", admin: "done" }, remove_reflection: { who: "edit", admin: "done" }, history: { who: "see", admin: "no" }, progress: { who: "see", admin: "no" }, rewards: { who: "see", admin: "no" },
  create_plan: { who: "all", admin: "done" }, plan: { who: "all", admin: "no" }, today: { who: "all", admin: "no" },
  purchases: { who: "all", admin: "result" }, mark_purchase: { who: "all", admin: "done" }, spending: { who: "all", admin: "result" }, add_price: { who: "all", admin: "done" }, foods: { who: "all", admin: "result" }, prices: { who: "all", admin: "result" },
  reminders_key: { who: "all", admin: "no" }, save_reminders: { who: "edit", admin: "no" }, remove_reminders: { who: "all", admin: "no" }, test_reminder: { who: "all", admin: "no" },
  subscription: { who: "all", admin: "result" }, start_trial: { who: "owner", admin: "no" },
  budget: { who: "all", admin: "no" }, set_budget: { who: "all", admin: "done" }, remove_budget: { who: "all", admin: "done" }, add_eating_out: { who: "all", admin: "done" }, remove_eating_out: { who: "all", admin: "done" },
};

export function createPrivacy(db: Db, s: Service) {
  async function peopleFor(v: Viewer): Promise<Someone[]> {
    const { box } = await s.houseOf(db.q, v.household), withAccount = new Set((await db.q("select person_id from accounts where household_id = $1", [v.household])).map((x) => x.person_id));
    return (await s.peopleOf(db.q, v.household, box)).map((p) => {
      const hasAccount = withAccount.has(p.id), edit = p.id === v.person || (v.role === "owner" && !hasAccount);
      return { id: p.id, name: p.name, hasAccount, edit, see: edit || (hasAccount && p.sharing === "household") };
    });
  }
  return {
    peopleFor,
    async check(v: Viewer, route: string, person: string | undefined) {
      const who = RULES[route]?.who ?? "nobody";
      if (who === "nobody") throw new ApiError(403, T("This cannot be done from here.", "Esto no se puede hacer desde aquí."));
      if (who === "owner" && v.role !== "owner") throw new ApiError(403, T("Only who manages the family can do this.", "Solo quien administra la familia puede hacer esto."));
      if (route === "delete_person" && person === v.person) throw new ApiError(409, T("To delete your own data, delete your account.", "Para borrar tus propios datos, borra tu cuenta."));
      if (who !== "see" && who !== "edit") return;
      const p = (await peopleFor(v)).find((x) => x.id === person);
      if (!p) throw new ApiError(404, T("That person does not exist.", "No existe esa persona."));
      if (!p[who]) throw new ApiError(403, who === "see" ? T(`${p.name} keeps their health data private.`, `${p.name} mantiene en privado sus datos de salud.`) : T(`Only ${p.name} can change this.`, `Solo ${p.name} puede cambiar esto.`));
    },
    /** Takes out of an answer what the viewer should not see. */
    async filter(v: Viewer, route: string, r: any): Promise<unknown> {
      if (!["household", "plan", "create_plan", "today", "export"].includes(route)) return r;
      const people = await peopleFor(v), hidden = people.filter((p) => !p.see), at = new Map(people.map((p) => [p.id, p])), sees = new Set(people.filter((p) => p.see).map((p) => p.name)), all = people.map((p) => p.name);
      if (route === "household") return { ...r, me: { ...v }, people: r.people.map((p: any) => { const x = at.get(p.id); return x?.see ? { ...p, hasAccount: x.hasAccount, canEdit: x.edit } : hide(p, !!x?.hasAccount); }) };
      if (route === "today") return hidden.length ? { ...r, notices: noticesFor(r.notices, sees, all) } : r;
      if (route === "export") {
        const mine = (xs: any[]) => xs.filter((x) => sees.has(x.name));
        return { ...r, consents: mine(r.consents), reminders: mine(r.reminders), household: { ...r.household, people: mine(r.household.people) }, weighIns: mine(r.weighIns), mealsDone: mine(r.mealsDone), reflections: mine(r.reflections), plans: r.plans.map(({ input: _, plan, ...p }: any) => ({ ...p, plan: planFor(plan, sees, all) })) };
      }
      return { ...r, plan: planFor(r.plan, sees, all), ...(r.mealsDone && { mealsDone: r.mealsDone.filter((m: any) => at.get(m.personId)?.see) }) };
    },
  };
}
export type Privacy = ReturnType<typeof createPrivacy>;

/** Someone else's card: the name and what they cannot eat. The rest is empty, not zero that means something: `hidden` says so. */
function hide(p: any, hasAccount: boolean) {
  const { name, diet, allergies, avoid } = p.profile, g: Goals = p.goals;
  return { id: p.id, hidden: true, hasAccount, canEdit: false, profile: { name, ...(diet && { diet }), ...(allergies && { allergies }), ...(avoid && { avoid }) }, goals: { name, hasMenu: g.hasMenu, avoidAllergens: g.avoidAllergens, avoid: g.avoid, notices: [], labs: [], guidelines: [], toReview: [], pending: [] } };
}
export function planFor(plan: Plan, sees: Set<string>, all: string[]): Plan {
  return { ...plan, goals: plan.goals.filter((g) => sees.has(g.name)), summary: plan.summary.filter((x) => sees.has(x.name)), notices: noticesFor(plan.notices, sees, all) };
}
/** Notices say who they are about before the colon: "Ana: ...", "Ana, Luis: ...". One that names someone hidden in any other way is left out. */
export function noticesFor(notices: Text[], sees: Set<string>, all: string[]): Text[] {
  const names = [...all].sort((a, b) => b.length - a.length), hidden = names.filter((n) => !sees.has(n));
  const one = (text: string): string | null => {
    let rest = text; const found: string[] = [];
    for (;;) { const n = names.find((x) => rest.startsWith(`${x}: `) || rest.startsWith(`${x}, `)); if (!n) break; found.push(n); const end = rest[n.length] === ":"; rest = rest.slice(n.length + 2); if (end) { const mine = found.filter((x) => sees.has(x)); return mine.length ? `${mine.join(", ")}: ${rest}` : null; } }
    if (/^(The menu and the cost do not include|El menú y el gasto no incluyen) /.test(text)) return text; // everyone sees who has no menu
    return hidden.some((n) => text.includes(n)) ? null : text;
  };
  return notices.flatMap((t) => { const en = one(t.en), es = one(t.es); return en !== null && es !== null ? [{ en, es }] : []; });
}
