/** What the app knows, the calls to the API, and the texts in the chosen language. Every answer carries both languages, so switching never asks again. */
import type { Goals, Person } from "../engine/goals.ts";
import { isText, money, num, T, type Lang, type Text } from "../engine/i18n.ts";
import type { LabTest } from "../engine/labs.ts";
import type { Household as Settings, Plan } from "../engine/plan.ts";
import type { Rewards, Sticker } from "../engine/rewards.ts";
import type { Meal } from "../engine/types.ts";
import type { Subscription } from "../backend/plans.ts";

export type Profile = Omit<Person, "labs" | "logs" | "weighIns" | "eatenKcal">;
/** With accounts, someone who keeps their health data private comes `hidden`: only the name and what they cannot eat. */
export interface Member { id: string; profile: Profile; consent: { grantedBy: string; isGuardian: boolean; date: string }; weightKg: number; goals: Goals; hidden?: boolean; hasAccount?: boolean; canEdit?: boolean }
export interface Account { id: string; role: "owner" | "member"; person: string | null; email: string; /** How it can enter. */ password: boolean; google: boolean; sharing: "private" | "household" | null }
export type HouseholdSettings = Omit<Settings, "people" | "today" | "pantry" | "ownPrices">;
export interface HouseholdData { id: string; name: string; lang: Lang; settings: HouseholdSettings; today: string; budget: { month: string; amount: number }; people: Member[]; atHome: Record<string, { grams: number; weeks: number }>; menuOutdated: boolean; /** Only where there are plans. */ subscription?: Subscription }
export interface PlanData { id: string; startsOn: string; day: number; mealsDone: { personId: string; date: string; meal: Meal }[]; plan: Plan }
export interface Line { food: string; name: Text; product: string; store: string; url: string; packages: number; grams: number; cost: number; done: boolean; actualPrice: number | null; currentCost: number; priceDate: string | null; sample?: boolean }
export interface List { week: number; total: number; lines: Line[] }
export interface HistoryData {
  weighIns: { date: string; kg: number }[]; labs: { test: LabTest; value: number; date: string }[]; meals: { date: string; meal: Meal }[];
  logs: { id: string; date: string; kind: string; redFlags: string[] | null; approxKcal: number | null }[]; reflections: { date: string; mood: number; question: string | null; note: string | null }[];
}
export interface FoodName { id: string; name: Text; group: string; allergens: string[] }

export type Won = { kind: "sticker"; sticker: Sticker } | { kind: "level"; level: Rewards["level"] };
/** What to do with this phone's notifications when the family is closed on it. Set by app.tsx. */
let onLeave: (key: string) => void = () => {};
export const whenLeaving = (f: typeof onLeave) => { onLeave = f; };
/** What this site allows, and what Google just said about who is here. */
export interface Site { signUp: boolean; google: boolean; contact: string | null; identity: { email: string | null; confirmed: boolean } | null }
const CLOSED: Site = { signUp: false, google: false, contact: null, identity: null };
interface State { site: Site; /** Online, people enter with their own account. Without accounts, the household's key opens everything. */ accounts: boolean; me: Account | null; /** A link waiting to be used. */ link: string; key: string; lang: Lang; household: HouseholdData | null; plan: PlanData | null; person: string; offline: boolean; ready: boolean; toast: { text: Text; bad?: boolean; id: number } | null; rewards: { person: string; data: Rewards } | null; won: Won[] }
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* full or blocked: the app works without the copy */ } } };
const startLang = (): Lang => { const l = store.get("lang"); return l === "en" || l === "es" ? l : /^en/i.test(navigator.language) ? "en" : "es"; };
export const state: State = { site: CLOSED, accounts: store.get("accounts") === "1", me: null, link: "", key: store.get("key") ?? "", lang: startLang(), household: null, plan: null, person: store.get("person") ?? "", offline: false, ready: false, toast: null, rewards: null, won: [] };
const listeners = new Set<() => void>();
export const onChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export function set(x: Partial<State>) {
  const leaving = x.key === "" && (!!state.key || !!state.me), left = state.key;
  if (leaving) onLeave(left);
  Object.assign(state, x);
  if (x.lang) { store.set("lang", x.lang); document.documentElement.lang = x.lang; }
  if (x.person !== undefined) store.set("person", x.person);
  if (x.key !== undefined) { if (x.key) store.set("key", x.key); else forget(); }
  for (const f of listeners) f();
  if (x.person !== undefined && isIn() && state.rewards?.person !== me()?.id) void loadRewards();
}
/** Whether a family is open on this phone. */
export const isIn = () => (state.accounts ? !!state.me : !!state.key);
/** Closes the family here and removes its copies from this phone. */
export const leave = (more: Partial<State> = {}) => { set({ key: "", me: null, household: null, plan: null, rewards: null, won: [], person: "", ...more }); };
/** Removes from this phone everything about the family. */
function forget() { try { for (const k of Object.keys(localStorage)) if (k !== "lang" && k !== "accounts") localStorage.removeItem(k); } catch { /* nothing was saved */ } }

export const t = (en: string, es: string) => (state.lang === "en" ? en : es);
export const x = (text: Text) => text[state.lang];
export const n = (v: number, digits = 0) => num(v, state.lang, digits);
export const clp = (v: number) => money(v, state.lang);
const locale = () => (state.lang === "en" ? "en-US" : "es-CL");
export const day = (date: string, o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) => { const s = new Intl.DateTimeFormat(locale(), { timeZone: "UTC", ...o }).format(Date.parse(date)); return s[0].toUpperCase() + s.slice(1); };
export const list = (xs: string[]) => new Intl.ListFormat(locale(), { type: "conjunction" }).format(xs);

let toasts = 0;
export function toast(text: Text, bad = false) { const id = ++toasts; set({ toast: { text, bad, id } }); setTimeout(() => { if (state.toast?.id === id) set({ toast: null }); }, bad ? 6000 : 3200); }

export class Failure extends Error { text: Text; status: number; constructor(text: Text, status: number) { super(text.en); this.text = text; this.status = status; } }
const NO_SERVER = T("The assistant does not answer. Check that it is running and that you are on the same network.", "El asistente no responde. Revisa que esté andando y que estés en la misma red.");
export async function call<X = any>(method: string, path: string, body?: unknown, key = state.key): Promise<X> {
  let r: Response;
  try { r = await fetch(`${path}${path.includes("?") ? "&" : "?"}lang=all`, { method, headers: { ...(key && { authorization: `Bearer ${key}` }), ...(body !== undefined && { "content-type": "application/json" }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }); }
  catch { throw new Failure(NO_SERVER, 0); }
  const data: any = await r.json().catch(() => null);
  if (!r.ok || data === null) throw new Failure(isText(data?.error) ? data.error : r.ok || r.status >= 500 ? NO_SERVER : T(`Error ${r.status}`, `Error ${r.status}`), r.status);
  return data;
}
/** Like `call` for reading, but keeps the last answer on the phone to show it without a connection. */
export async function read<X>(path: string): Promise<X> {
  try { const r = await call<X>("GET", path); store.set(`copy:${path}`, JSON.stringify(r)); if (state.offline) set({ offline: false }); return r; }
  catch (e) {
    const copy = e instanceof Failure && e.status === 0 && store.get(`copy:${path}`);
    if (!copy) throw e;
    if (!state.offline) set({ offline: true });
    return JSON.parse(copy);
  }
}
export const failed = (e: unknown) => toast(e instanceof Failure ? e.text : T("Something went wrong. Try again.", "Algo salió mal. Prueba de nuevo."), true);

/** Finds out how people enter here, and opens the family if this phone was already in. */
export async function start(link = "") {
  try {
    const { accounts, me, ...site } = await read<{ accounts: boolean; me: Account | null } & Partial<Site>>("/session"), s = { accounts, me }; store.set("accounts", accounts ? "1" : "");
    store.set("copy:/session", JSON.stringify({ ...s, ...site, identity: null })); // what Google said is only for now
    state.site = { ...CLOSED, ...site };
    if (!s.accounts) state.accounts = false;
    if (!s.accounts) { if (link) { if (state.key !== link) set({ key: "" }); set({ key: link }); } }
    else {
      const old = state.key; // a key kept from before there were accounts opens the first one
      if (!s.me && (old || state.household)) leave();
      set({ accounts: true, me: s.me, link: link || (s.me ? "" : old) });
    }
  } catch (e) { if (link) set({ link }); if (!isIn()) failed(e); }
  await reload();
}
export async function reload() {
  if (!isIn()) return set({ ready: true });
  try {
    const household = await read<HouseholdData>("/household"), plan = await read<PlanData>("/plan").catch((e) => { if (e instanceof Failure && e.status === 404) return null; throw e; });
    set({ household, plan, ready: true, person: household.people.some((p) => p.id === state.person) ? state.person : state.me?.person ?? household.people[0]?.id ?? "" });
    void loadRewards();
  } catch (e) {
    if (e instanceof Failure && e.status === 401) leave({ ready: true });
    else set({ ready: true });
    failed(e);
  }
}

export const canEdit = (p = me()) => !!p && !p.hidden && p.canEdit !== false;
export const manages = () => !state.accounts || state.me?.role === "owner";
export const me = (): Member | undefined => state.household?.people.find((p) => p.id === state.person) ?? state.household?.people[0];
/** Dish of a person on a day of the menu, counted from 1. */
export const mealsOf = (name: string, dayNumber: number) => (state.plan?.plan.days[dayNumber - 1]?.meals ?? []).flatMap((m) => { const p = m.perPerson.find((y) => y.name === name); return p ? [{ meal: m.meal, dish: p.dish, cook: m.cook, perPerson: m.perPerson }] : []; });
export const isDone = (personId: string, date: string, meal: Meal) => !!state.plan?.mealsDone.some((m) => m.personId === personId && m.date === date && m.meal === meal);
export async function markMeal(personId: string, date: string, meal: Meal, done: boolean) {
  const before = state.plan!.mealsDone, others = before.filter((m) => !(m.personId === personId && m.date === date && m.meal === meal));
  set({ plan: { ...state.plan!, mealsDone: done ? [...others, { personId, date, meal }] : others } });
  try { await call("PUT", `/people/${personId}/meals/${date}/${meal}`, { done }); if (done) await loadRewards(true); else await loadRewards(); } catch (e) { set({ plan: { ...state.plan!, mealsDone: before } }); failed(e); }
}
/** Asks for the rewards again. With `cheer`, celebrates what is new; it is never used after someone says they feel unwell. */
let asked = 0, onGain: (points: number) => void = () => {};
export const whenPointsGrow = (f: typeof onGain) => { onGain = f; };
export async function loadRewards(cheer = false) {
  const p = me(), turn = ++asked; if (!p || p.hidden) return;
  try {
    const data = await read<Rewards>(`/people/${p.id}/rewards`); if (turn !== asked) return;
    const before = state.rewards?.person === p.id && state.rewards.data.today === data.today ? state.rewards.data : null; set({ rewards: { person: p.id, data } });
    if (!cheer || !before || !data.available || data.resting || rewardsHidden()) return;
    if (data.points > before.points) onGain(data.points - before.points);
    const won: Won[] = [...data.stickers.filter((s) => s.earnedOn && !before.stickers.find((o) => o.id === s.id)?.earnedOn).map((sticker): Won => ({ kind: "sticker", sticker })), ...(data.level.number > before.level.number ? [{ kind: "level", level: data.level } as const] : [])];
    if (won.length) setTimeout(() => set({ won: [...state.won, ...won] }), 900);
  } catch { /* the app works without them */ }
}
export const rewardsHidden = () => store.get("no-rewards") === "1";
export const setRewardsHidden = (v: boolean) => store.set("no-rewards", v ? "1" : "");
export const STORE_NAMES: Record<string, string> = { jumbo: "Jumbo", santaisabel: "Santa Isabel", lider: "Lider" };
