/**
 * Streak, points, levels, goals of the day and stickers. Everything is worked out from what the person logged, so nothing
 * extra is stored, and unticking something takes back exactly what it gave.
 *
 * What it rewards on purpose: logging, regular meals, coming back and stopping to think. Eating less, weighing in and losing
 * weight give nothing. Eating off plan counts like any other meal. Feeling unwell keeps the streak and rests the goals.
 * It is switched off for people with an eating disorder.
 */
import { T, type Text } from "./i18n.ts";
import type { Meal } from "./types.ts";

const next = (date: string, n = 1) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);

/** A missed day uses up a saver, if there is one, and the streak goes on. One is earned for every 7 days with something logged. */
export const SAVER_EVERY = 7, MAX_SAVERS = 2;
export interface Streak { streak: number; best: number; savers: number; /** Days left to earn the next saver. */ saverIn: number; saved: Set<string>; /** Days on which someone came back after losing the streak. */ back: string[]; /** Streak at the end of each day. */ on: Map<string, number> }
export function streakOf(logged: Set<string>, today: string): Streak {
  const s: Streak = { streak: 0, best: 0, savers: 0, saverIn: SAVER_EVERY, saved: new Set(), back: [], on: new Map() };
  const first = [...logged].filter((d) => d <= today).sort()[0]; if (!first) return s;
  let lost = false;
  for (let d = first; d <= today; d = next(d)) {
    if (logged.has(d)) {
      s.streak++; s.best = Math.max(s.best, s.streak); if (lost) { s.back.push(d); lost = false; }
      if (--s.saverIn === 0) { s.saverIn = SAVER_EVERY; s.savers = Math.min(MAX_SAVERS, s.savers + 1); }
    } else if (d < today && s.streak) { // today is not over yet
      if (s.savers) { s.savers--; s.saved.add(d); } else { s.streak = 0; lost = true; }
    }
    s.on.set(d, s.streak);
  }
  return s;
}

const POINTS = { meal: 10, pause: 10, goal: 5 }, MEALS_A_DAY = 4;
const LEVELS: [number, Text][] = [
  [0, T("Seed", "Semilla")], [100, T("Sprout", "Brote")], [300, T("Leaf", "Hoja")], [700, T("Flower", "Flor")], [1500, T("Fruit", "Fruto")], [3000, T("Harvest", "Cosecha")],
  [5500, T("Kitchen garden", "Huerta")], [9000, T("Market stall", "Puesto de feria")], [15000, T("Long table", "Mesa larga")], [24000, T("Whole market", "Feria completa")],
];

export interface RewardHistory { weighIns: { date: string }[]; meals: { date: string; meal: Meal }[]; logs: { date: string; kind: string }[]; reflections: { date: string; note?: string | null }[] }
export interface Goal { id: string; text: Text; have: number; need: number }
export interface Sticker { id: string; food: string; name: Text; how: Text; have: number; need: number; earnedOn: string | null }
export interface Rewards {
  /** false = hidden for this person's health. The rest comes empty. */
  available: boolean; today: string;
  streak: number; bestStreak: number; savers: number; saverIn: number;
  points: number; pointsToday: number; level: { number: number; name: Text; from: number; to: number | null };
  /** Someone who logged feeling unwell today has no goals to meet. */
  resting: boolean; goals: Goal[]; week: { date: string; state: "active" | "saved" | "missed" | "open" }[]; stickers: Sticker[];
}
interface Day { menu: number; other: number; meals: number; pause: boolean; note: boolean; unwell: boolean }

function goalsOf(date: string, d: Day, hasMenu: boolean): Goal[] {
  if (d.unwell) return [];
  const pause: Goal = { id: "pause", text: T("Take a one-minute pause", "Haz una pausa de un minuto"), have: +d.pause, need: 1 };
  if (!hasMenu) return [pause];
  const third: Goal[] = [
    { id: "two_meals", text: T("Log two meals, from the menu or not", "Registra dos comidas, del menú o no"), have: d.meals, need: 2 }, { id: "write", text: T("Write a line in your diary", "Escribe una línea en tu diario"), have: +d.note, need: 1 },
    { id: "three_meals", text: T("Log three meals, from the menu or not", "Registra tres comidas, del menú o no"), have: d.meals, need: 3 },
  ];
  return [{ id: "one_meal", text: T("Log a meal", "Registra una comida"), have: d.meals, need: 1 }, pause, third[Math.floor(Date.parse(date) / 864e5) % third.length]].map((g) => ({ ...g, have: Math.min(g.have, g.need) }));
}

/** `menuDates` are the days on which this person had a menu to follow. */
export function rewards(h: RewardHistory, today: string, menuDates: Set<string>, o: { off?: boolean } = {}): Rewards {
  if (o.off) h = { weighIns: [], meals: [], logs: [], reflections: [] };
  const days = new Map<string, Day>(), at = (date: string) => days.get(date) ?? days.set(date, { menu: 0, other: 0, meals: 0, pause: false, note: false, unwell: false }).get(date)!;
  const past = <X extends { date: string }>(xs: X[]) => xs.filter((x) => x.date <= today);
  for (const m of past(h.meals)) at(m.date).menu++;
  for (const l of past(h.logs)) if (l.kind === "off_plan") at(l.date).other++; else at(l.date).unwell = true;
  for (const r of past(h.reflections)) { at(r.date).pause = true; if (r.note) at(r.date).note = true; }
  for (const d of days.values()) d.meals = Math.min(MEALS_A_DAY, d.menu + d.other);
  const s = streakOf(new Set([...days.keys(), ...past(h.weighIns).map((x) => x.date)]), today), sorted = [...days].sort(([a], [b]) => (a < b ? -1 : 1));
  const pointsOf = (date: string, d: Day) => d.meals * POINTS.meal + +d.pause * POINTS.pause + goalsOf(date, { ...d, unwell: false }, menuDates.has(date)).filter((g) => g.have >= g.need).length * POINTS.goal;
  const points = sorted.reduce((sum, [date, d]) => sum + pointsOf(date, d), 0), empty: Day = { menu: 0, other: 0, meals: 0, pause: false, note: false, unwell: false }, now = days.get(today) ?? empty;
  const level = LEVELS.findLastIndex(([from]) => points >= from);

  /** Day on which a running count reached `need`. */
  const reached = (need: number, count: (d: Day) => number) => { let sum = 0; for (const [date, d] of sorted) if ((sum += count(d)) >= need) return date; return null; };
  const total = (need: number, count: (d: Day) => number) => ({ need, have: Math.min(need, sorted.reduce((sum, [, d]) => sum + count(d), 0)), earnedOn: reached(need, count) });
  const inRow = (need: number) => ({ need, have: Math.min(need, s.best), earnedOn: [...s.on].find(([, n]) => n >= need)?.[0] ?? null });
  const once = (date: string | undefined | null) => ({ need: 1, have: +!!date, earnedOn: date ?? null }), full = sorted.find(([, d]) => d.meals === MEALS_A_DAY);
  const stickers: Sticker[] = [
    { id: "first_meal", food: "tomato", name: T("First plate", "Primer plato"), how: T("Log your first meal", "Registra tu primera comida"), ...total(1, (d) => d.meals) },
    { id: "full_day", food: "wholemeal_bread", name: T("Table set", "Mesa puesta"), how: T("Log the four meals of a day, from the menu or not", "Registra las cuatro comidas de un día, del menú o no"), need: MEALS_A_DAY, have: full ? MEALS_A_DAY : Math.max(0, ...sorted.map(([, d]) => d.meals)), earnedOn: full?.[0] ?? null },
    { id: "first_pause", food: "grape", name: T("Deep breath", "Respiro"), how: T("Take your first pause", "Haz tu primera pausa"), ...total(1, (d) => +d.pause) },
    { id: "next_one", food: "banana", name: T("The next one", "La próxima"), how: T("Eat off plan one day and go on with the menu the next", "Come fuera del plan un día y sigue con el menú al siguiente"), ...once(sorted.find(([date, d]) => d.menu && days.get(next(date, -1))?.other)?.[0]) },
    { id: "streak_3", food: "lemon", name: T("Three in a row", "Tres seguidos"), how: T("Log something 3 days in a row", "Registra algo 3 días seguidos"), ...inRow(3) },
    { id: "streak_7", food: "orange", name: T("Whole week", "Semana entera"), how: T("Log something 7 days in a row", "Registra algo 7 días seguidos"), ...inRow(7) },
    { id: "came_back", food: "carrot", name: T("Back again", "De vuelta"), how: T("Come back after some days away", "Vuelve después de unos días sin registrar"), ...once(s.back[0]) },
    { id: "pauses_10", food: "strawberry", name: T("Ten pauses", "Diez pausas"), how: T("Take a pause on 10 days", "Haz una pausa en 10 días"), ...total(10, (d) => +d.pause) },
    { id: "meals_50", food: "apple", name: T("Fifty plates", "Cincuenta platos"), how: T("Log 50 meals", "Registra 50 comidas"), ...total(50, (d) => d.meals) },
    { id: "streak_30", food: "avocado", name: T("A month", "Un mes"), how: T("Log something 30 days in a row", "Registra algo 30 días seguidos"), ...inRow(30) },
    { id: "meals_250", food: "peach", name: T("Full pantry", "Despensa llena"), how: T("Log 250 meals", "Registra 250 comidas"), ...total(250, (d) => d.meals) },
    { id: "streak_100", food: "watermelon", name: T("A hundred", "Cien"), how: T("Log something 100 days in a row", "Registra algo 100 días seguidos"), ...inRow(100) },
  ];
  return {
    available: !o.off, today, streak: s.streak, bestStreak: s.best, savers: s.savers, saverIn: s.saverIn, points, pointsToday: pointsOf(today, now),
    level: { number: level + 1, name: LEVELS[level][1], from: LEVELS[level][0], to: LEVELS[level + 1]?.[0] ?? null },
    resting: now.unwell, goals: o.off ? [] : goalsOf(today, now, menuDates.has(today)), stickers: o.off ? [] : stickers,
    week: Array.from({ length: 7 }, (_, i) => next(today, i - 6)).map((date) => ({ date, state: s.saved.has(date) ? "saved" : days.has(date) || h.weighIns.some((x) => x.date === date) ? "active" : date === today ? "open" : "missed" })),
  };
}
