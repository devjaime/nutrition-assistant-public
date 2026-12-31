/**
 * What Rulo, the mascot, says and when. Pure rules: backend/reminders.ts looks up the data and sends.
 *
 * A notification shows on a locked phone, so it never carries names, conditions, medication, weight, tests or symptoms.
 * It invites and never scolds: nothing about missed meals, lost streaks or eating less, and no reminder to weigh in.
 */
import { T, type Text } from "./i18n.ts";
import { MEALS, type Meal } from "./types.ts";

export const REMINDERS = ["breakfast", "lunch", "snack", "dinner", "shopping", "menu", "pause"] as const;
export type Reminder = (typeof REMINDERS)[number];
export const isMeal = (k: Reminder): k is Meal => (MEALS as readonly string[]).includes(k);
export interface Choices { on: Reminder[]; times: Record<Reminder, string>; /** 0 is Sunday. */ shoppingDay: number; /** Writes the name of the dish, which others can read on the locked phone. */ showDish: boolean }
/** The online scheduler wakes up at these times, and the free plan may add up to 15 minutes. */
export const TIMES = Array.from({ length: 32 }, (_, i) => `${String(7 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
export const DEFAULTS: Choices = {
  on: ["breakfast", "lunch", "dinner", "shopping", "menu"],
  times: { breakfast: "08:30", lunch: "13:30", snack: "17:30", dinner: "20:30", shopping: "11:00", menu: "10:00", pause: "21:30" }, shoppingDay: 6, showDish: false,
};

const minutes = (time: string) => +time.slice(0, 2) * 60 + +time.slice(3);
/** Long enough for a second try when the first one fails, short enough not to announce lunch in the afternoon. */
const WINDOW = 50;
/** Reminders for this moment. `changed` is when the person last chose: what was already past that day waits for the next one. */
export function dueNow(c: Choices, now: { date: string; time: string }, changed?: { date: string; time: string }): Reminder[] {
  return c.on.filter((k) => {
    const late = minutes(now.time) - minutes(c.times[k]);
    if (late < 0 || late > WINDOW || (changed?.date === now.date && changed.time > c.times[k])) return false;
    return k !== "shopping" || new Date(now.date).getUTCDay() === c.shoppingDay;
  });
}

export interface Facts {
  date: string; /** Logged feeling unwell today. */ unwell: boolean; /** Logged a serious symptom today. */ urgent: boolean;
  /** Day of the menu, from 1, and how many it has. null = no menu for this person. */ menu: { day: number; days: number } | null;
  eaten: Meal[]; dish?: Text; /** Products still to buy. */ left: number; paused: boolean;
}
export interface Message { title: Text; body: Text; url: string }

/** The same lines serve for cooking, ordering and eating out. */
const LINES: Record<Reminder, [Text, Text][]> = {
  breakfast: [
    [T("Good morning", "Buenos días"), T("Breakfast is waiting. I already stretched twice.", "El desayuno te espera. Yo ya me estiré dos veces.")],
    [T("Up we get", "Arriba"), T("Something tasty to start the day?", "¿Algo rico para partir el día?")],
    [T("It smells like breakfast", "Huele a desayuno"), T("Sit down for a while. The day can wait five minutes.", "Siéntate un rato. El día puede esperar cinco minutos.")],
  ],
  lunch: [
    [T("Lunch time", "Hora de almuerzo"), T("Your plate is on the menu. I will keep you company.", "Tu plato está en el menú. Yo te acompaño.")],
    [T("My whiskers say lunch", "Mis bigotes dicen almuerzo"), T("Take a look at what is on today.", "Mira lo que toca hoy.")],
    [T("A break to eat", "Una pausa para comer"), T("Leave what you are doing for a while. It will still be there.", "Deja lo que estás haciendo un rato. Ahí va a seguir.")],
  ],
  snack: [
    [T("Snack time", "Hora de la colación"), T("Something small and tasty for the afternoon.", "Algo chico y rico para la tarde.")],
    [T("Psst", "Psst"), T("There is a snack on today's menu.", "Hay una colación en el menú de hoy.")],
    [T("Afternoon stop", "Parada de la tarde"), T("Shall we have something?", "¿Comemos algo?")],
  ],
  dinner: [
    [T("Dinner time", "Hora de la cena"), T("The last plate of the day. Slowly, it tastes better.", "El último plato del día. Con calma sabe mejor.")],
    [T("Dinner is close", "Se acerca la cena"), T("Tell me about your day while we eat.", "Cuéntame tu día mientras comemos.")],
    [T("The table is calling", "La mesa llama"), T("Take a look at what is for dinner.", "Mira lo que hay para la cena.")],
  ],
  shopping: [
    [T("Off to the shops", "Vamos de compras"), T("I have the basket ready.", "Ya tengo listo el canasto.")],
    [T("Shopping day", "Día de compras"), T("The list is ready, store by store.", "La lista está lista, local por local.")],
  ],
  menu: [[T("A new menu?", "¿Menú nuevo?"), T("The 28 days are ending. Let us build the next ones with what is left at home.", "Se terminan los 28 días. Armemos los que vienen con lo que quedó en casa.")]],
  pause: [
    [T("One minute for you", "Un minuto para ti"), T("Let us breathe together. I close my eyes first.", "Respiremos juntos. Yo cierro los ojos primero.")],
    [T("How was today?", "¿Cómo estuvo hoy?"), T("A short pause before going to sleep.", "Una pausa corta antes de dormir.")],
  ],
};
const lineOf = (k: Reminder, date: string) => LINES[k][Math.floor(Date.parse(date) / 864e5) % LINES[k].length];
/** What Rulo says in the app about the next meal. */
export const mealLine = (meal: Meal, date: string): Text => lineOf(meal, date)[1];

/** The notification, or null when there is nothing worth interrupting for. */
export function messageFor(k: Reminder, f: Facts, c: Choices): Message | null {
  if (f.urgent || (f.unwell && !isMeal(k))) return null;
  const [title, body] = lineOf(k, f.date), running = !!f.menu && f.menu.day <= f.menu.days;
  if (isMeal(k)) {
    if (!running || f.eaten.includes(k)) return null;
    if (f.unwell) return { title: LINES[k][0][0], body: T("No hurry today. At your own pace.", "Hoy sin apuro. A tu ritmo."), url: "/#today" };
    return { title, body: c.showDish && f.dish ? T(`Today: ${f.dish.en}.`, `Hoy: ${f.dish.es}.`) : body, url: "/#today" };
  }
  if (k === "shopping") return f.left ? { title, body: T(`${body.en} ${f.left === 1 ? "1 product" : `${f.left} products`} to go.`, `${body.es} ${f.left === 1 ? "Queda 1 producto" : `Quedan ${f.left} productos`}.`), url: "/#shop" } : null;
  // The day before the last, and once more if it ended without a new one.
  if (k === "menu") return f.menu && [f.menu.days - 1, f.menu.days + 1].includes(f.menu.day) ? { title, body, url: "/#menu" } : null;
  return f.paused ? null : { title, body, url: "/#today" };
}
export const HELLO: Message = { title: T("Hi, I am Rulo", "Hola, soy Rulo"), body: T("This is how I will let you know. See you at the next meal.", "Así te voy a avisar. Nos vemos en la próxima comida."), url: "/#today" };
