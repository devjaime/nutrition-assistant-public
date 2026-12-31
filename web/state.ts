/** What the app knows, the calls to the API, and the texts in the chosen language. Every answer carries both languages, so switching never asks again. */
import type { Goals, Person } from "../engine/goals.ts";
import { isText, money, num, T, type Lang, type Text } from "../engine/i18n.ts";
import type { LabTest } from "../engine/labs.ts";
import type { Household as Settings, Plan } from "../engine/plan.ts";
import type { Meal } from "../engine/types.ts";

export type Profile = Omit<Person, "labs" | "logs" | "weighIns" | "eatenKcal">;
export interface Member { id: string; profile: Profile; consent: { grantedBy: string; isGuardian: boolean; date: string }; weightKg: number; goals: Goals }
export type HouseholdSettings = Omit<Settings, "people" | "today" | "pantry" | "ownPrices">;
export interface HouseholdData { id: string; name: string; lang: Lang; settings: HouseholdSettings; today: string; people: Member[]; atHome: Record<string, { grams: number; weeks: number }>; menuOutdated: boolean }
export interface PlanData { id: string; startsOn: string; day: number; mealsDone: { personId: string; date: string; meal: Meal }[]; plan: Plan }
export interface Line { food: string; name: Text; product: string; store: string; url: string; packages: number; grams: number; cost: number; done: boolean; actualPrice: number | null }
export interface List { week: number; total: number; lines: Line[] }
export interface HistoryData {
  weighIns: { date: string; kg: number }[]; labs: { test: LabTest; value: number; date: string }[]; meals: { date: string; meal: Meal }[];
  logs: { id: string; date: string; kind: string; redFlags: string[] | null; approxKcal: number | null }[]; reflections: { date: string; mood: number; question: string | null; note: string | null }[];
}
export interface FoodName { id: string; name: Text; group: string; allergens: string[] }

interface State { key: string; lang: Lang; household: HouseholdData | null; plan: PlanData | null; person: string; offline: boolean; ready: boolean; toast: { text: Text; bad?: boolean; id: number } | null }
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* full or blocked: the app works without the copy */ } } };
const startLang = (): Lang => { const l = store.get("lang"); return l === "en" || l === "es" ? l : /^en/i.test(navigator.language) ? "en" : "es"; };
export const state: State = { key: store.get("key") ?? "", lang: startLang(), household: null, plan: null, person: store.get("person") ?? "", offline: false, ready: false, toast: null };
const listeners = new Set<() => void>();
export const onChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export function set(x: Partial<State>) {
  Object.assign(state, x);
  if (x.lang) { store.set("lang", x.lang); document.documentElement.lang = x.lang; }
  if (x.person !== undefined) store.set("person", x.person);
  if (x.key !== undefined) { if (x.key) store.set("key", x.key); else forget(); }
  for (const f of listeners) f();
}
/** Removes from this phone everything about the family. */
function forget() { try { for (const k of Object.keys(localStorage)) if (k !== "lang") localStorage.removeItem(k); } catch { /* nothing was saved */ } }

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

export async function reload() {
  if (!state.key) return set({ ready: true });
  try {
    const household = await read<HouseholdData>("/household"), plan = await read<PlanData>("/plan").catch((e) => { if (e instanceof Failure && e.status === 404) return null; throw e; });
    set({ household, plan, ready: true, person: household.people.some((p) => p.id === state.person) ? state.person : household.people[0]?.id ?? "" });
  } catch (e) {
    if (e instanceof Failure && e.status === 401) set({ key: "", household: null, plan: null, ready: true });
    else set({ ready: true });
    failed(e);
  }
}

export const me = (): Member | undefined => state.household?.people.find((p) => p.id === state.person) ?? state.household?.people[0];
/** Dish of a person on a day of the menu, counted from 1. */
export const mealsOf = (name: string, dayNumber: number) => (state.plan?.plan.days[dayNumber - 1]?.meals ?? []).flatMap((m) => { const p = m.perPerson.find((y) => y.name === name); return p ? [{ meal: m.meal, dish: p.dish, cook: m.cook, perPerson: m.perPerson }] : []; });
export const isDone = (personId: string, date: string, meal: Meal) => !!state.plan?.mealsDone.some((m) => m.personId === personId && m.date === date && m.meal === meal);
export async function markMeal(personId: string, date: string, meal: Meal, done: boolean) {
  const before = state.plan!.mealsDone, others = before.filter((m) => !(m.personId === personId && m.date === date && m.meal === meal));
  set({ plan: { ...state.plan!, mealsDone: done ? [...others, { personId, date, meal }] : others } });
  try { await call("PUT", `/people/${personId}/meals/${date}/${meal}`, { done }); } catch (e) { set({ plan: { ...state.plan!, mealsDone: before } }); failed(e); }
}
export const STORE_NAMES: Record<string, string> = { jumbo: "Jumbo", santaisabel: "Santa Isabel", lider: "Lider" };
