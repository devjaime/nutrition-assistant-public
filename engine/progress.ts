/**
 * What a person has done, for the day, week, month and year. It counts what they logged and never scores their body:
 * weight is left out for minors and for people with an eating disorder, and no message praises eating less.
 */
import { T, type Text } from "./i18n.ts";
import { streakOf } from "./rewards.ts";
import { MEALS, type Meal } from "./types.ts";

export const PERIODS = ["day", "week", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];
export interface History {
  weighIns: { date: string; kg: number }[]; meals: { date: string; meal: Meal }[];
  logs: { date: string; kind: string }[]; reflections: { date: string; mood: number }[];
}
/** One bar of the chart: a meal, a day or a month. */
export interface Bucket { from: string; to: string; meal?: Meal; done: number; planned: number; mood: number | null }
export interface Progress {
  period: Period; from: string; to: string;
  mealsDone: number; mealsPlanned: number; activeDays: number; days: number;
  /** Days in a row with something logged, up to today or yesterday. A saver can cover a missed day, see rewards.ts. */
  streak: number;
  reflections: number; averageMood: number | null; feelings: number; offPlan: number;
  weight: { first: number; last: number; change: number; points: { date: string; kg: number }[] } | null;
  buckets: Bucket[]; message: Text;
}

const DAY_MS = 864e5;
export const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);
const LENGTH = { day: 1, week: 7, month: 30 };

function startOf(period: Period, today: string): string {
  if (period !== "year") return addDays(today, 1 - LENGTH[period]);
  const d = new Date(Date.parse(today)); // the first day of the month, 11 months ago
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11, 1)).toISOString().slice(0, 10);
}

/** `menuDates` are the days on which this person had a menu to follow. */
export function progress(h: History, period: Period, today: string, menuDates: Set<string>, o: { hideWeight?: boolean } = {}): Progress {
  const from = startOf(period, today), inside = (x: { date: string }) => x.date >= from && x.date <= today;
  const meals = h.meals.filter(inside), logs = h.logs.filter(inside), reflections = h.reflections.filter(inside), kgs = h.weighIns.filter(inside).sort((a, b) => (a.date < b.date ? -1 : 1));
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
  const dates: string[] = []; for (let d = from; d <= today; d = addDays(d, 1)) dates.push(d);
  // A meal counts as planned if there was a menu that day, or if the person ticked it.
  const doneOn = new Map<string, number>(); for (const m of meals) doneOn.set(m.date, (doneOn.get(m.date) ?? 0) + 1);
  const plannedOn = (d: string) => (menuDates.has(d) ? MEALS.length : doneOn.get(d) ?? 0);
  const bucket = (ds: string[]): Bucket => ({ from: ds[0], to: ds.at(-1)!, done: ds.reduce((s, d) => s + (doneOn.get(d) ?? 0), 0), planned: ds.reduce((s, d) => s + plannedOn(d), 0), mood: mean(reflections.filter((r) => ds.includes(r.date)).map((r) => r.mood)) });
  const buckets: Bucket[] = period === "day" ? MEALS.map((meal) => ({ ...bucket([today]), meal, done: +meals.some((m) => m.meal === meal), planned: +(plannedOn(today) > 0) }))
    : period === "year" ? [...new Set(dates.map((d) => d.slice(0, 7)))].map((m) => bucket(dates.filter((d) => d.startsWith(m)))) : dates.map((d) => bucket([d]));

  const logged = new Set([...h.meals, ...h.logs, ...h.reflections, ...h.weighIns].map((x) => x.date));
  const { streak } = streakOf(logged, today);
  const mealsPlanned = buckets.reduce((s, b) => s + b.planned, 0), activeDays = dates.filter((d) => logged.has(d)).length, offPlan = logs.filter((l) => l.kind === "off_plan").length;
  const r: Omit<Progress, "message"> = {
    period, from, to: today, mealsDone: meals.length, mealsPlanned, activeDays, days: dates.length, streak,
    reflections: reflections.length, averageMood: mean(reflections.map((x) => x.mood)), feelings: logs.length - offPlan, offPlan,
    weight: o.hideWeight || !kgs.length ? null : { first: kgs[0].kg, last: kgs.at(-1)!.kg, change: Math.round((kgs.at(-1)!.kg - kgs[0].kg) * 10) / 10, points: kgs.map(({ date, kg }) => ({ date, kg })) },
    buckets,
  };
  return { ...r, message: messageFor(r) };
}

function messageFor(p: Omit<Progress, "message">): Text {
  const share = p.mealsPlanned ? p.mealsDone / p.mealsPlanned : 0;
  if (p.feelings >= 3) return T("You have told us several times that you do not feel well. Look after yourself first: the menu can wait.", "Nos has contado varias veces que no te sientes bien. Cuídate primero: el menú puede esperar.");
  if (!p.activeDays) return T("Nothing logged here yet. Start with one meal, whichever comes next.", "Todavía no hay registros aquí. Parte con una comida, la que venga.");
  if (p.period === "day") return p.mealsDone >= 4 ? T("You ate all four meals of the day. That is looking after yourself.", "Hiciste las cuatro comidas del día. Eso es cuidarte.") : p.mealsDone ? T("One meal at a time. The next one counts too.", "Una comida a la vez. La próxima también cuenta.") : T("You showed up today, and that already counts.", "Hoy apareciste, y eso ya cuenta.");
  // One good day is not a habit yet.
  if (p.activeDays < 4 && share >= 0.4) return T("Good start. Each day you log shows you a little more.", "Buen comienzo. Cada día que registras te muestra un poco más.");
  if (share >= 0.8) return T("Following the menu is turning into a habit.", "Seguir el menú se te está haciendo costumbre.");
  if (p.offPlan && share >= 0.4) return T("You ate off plan and came back. Coming back is the part that matters.", "Comiste fuera del plan y volviste. Volver es lo que importa.");
  if (share >= 0.4) return T("You are at it more days than not. Keep the pace that suits you.", "Vas más días que menos. Sigue al ritmo que te acomode.");
  return T("Every logged day counts, even the untidy ones.", "Cada día registrado cuenta, también los desordenados.");
}
