/** The budget over time, and the part of it kept for eating out or ordering in with the whole family. */
import type { Meal } from "./types.ts";

/** From `month` (YYYY-MM) on, or only in that month when `once` is true. */
export interface BudgetChange { month: string; amount: number; once?: boolean }
export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
/** A meal the family does not cook. `times` counts in 4 weeks, and `cost` is what the whole family pays each time. */
export interface FamilyMeal { kind: "out" | "delivery"; day: Weekday; meal: Extract<Meal, "lunch" | "dinner">; times: number; cost: number }
/** Share of the day's energy we assume for one of these meals. Our choice, to be reviewed. */
export const FAMILY_MEAL_SHARE = 0.4;

const DAY_MS = 864e5;
interface Budgeted { monthlyBudget: number; budgetChanges?: BudgetChange[] }

export function budgetOfMonth(h: Budgeted, month: string): number {
  const xs = h.budgetChanges ?? [], only = xs.find((x) => x.once && x.month === month);
  if (only) return only.amount;
  return xs.filter((x) => !x.once && x.month <= month).reduce((a, x) => (x.month >= a.month ? x : a), { month: "", amount: h.monthlyBudget }).amount;
}
/** Monthly budget for the days of a plan: when it runs over two months, each day counts with its own. */
export function budgetFor(h: Budgeted, from: string, days = 28): number {
  if (!h.budgetChanges?.length) return h.monthlyBudget;
  let s = 0;
  for (let d = 0; d < days; d++) s += budgetOfMonth(h, new Date(Date.parse(from) + d * DAY_MS).toISOString().slice(0, 7));
  return Math.round(s / days);
}
/** The new list after a change. One entry per month and kind, in order. */
export function changeBudget(xs: BudgetChange[] = [], x: BudgetChange): BudgetChange[] {
  // A change from a month on also replaces what was said only for that month.
  return [...xs.filter((y) => y.month !== x.month || (x.once && !y.once)), { month: x.month, amount: x.amount, ...(x.once && { once: true }) }].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : +!!a.once - +!!b.once));
}

/**
 * Which day of the plan gets each meal. The weeks are counted on the calendar, not from the start of the plan,
 * so rebuilding the menu does not move them. In any 28 days each one shows up exactly `times` times.
 */
export function familyMealSlots(meals: FamilyMeal[] = [], from: string, days = 28): { day: number; meal: FamilyMeal["meal"]; index: number }[] {
  const start = Math.floor(Date.parse(from) / DAY_MS), taken = new Set<string>(), slots = [];
  for (const [index, m] of meals.entries()) {
    const weeks = new Set([0, 2, 1, 3].filter((w) => !taken.has(`${w}:${m.day}:${m.meal}`)).slice(0, m.times));
    for (const w of weeks) taken.add(`${w}:${m.day}:${m.meal}`);
    for (let d = 0; d < days; d++) {
      const monday = start + d + 3; // 1 January 1970 was a Thursday
      if (monday % 7 === WEEKDAYS.indexOf(m.day) && weeks.has(Math.floor(monday / 7) % 4)) slots.push({ day: d, meal: m.meal, index });
    }
  }
  return slots.sort((a, b) => a.day - b.day);
}
/** Two different plans for the same day and meal have to share the four weeks. */
export function tooManyFamilyMeals(meals: FamilyMeal[] = []): FamilyMeal | null {
  const n = new Map<string, number>();
  for (const m of meals) { const k = `${m.day}:${m.meal}`; n.set(k, (n.get(k) ?? 0) + m.times); if (n.get(k)! > 4) return m; }
  return null;
}
