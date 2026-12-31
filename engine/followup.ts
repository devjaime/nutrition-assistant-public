/**
 * How the person feels and what they ate off plan -> adjustment for the following days.
 * Two fixed rules: hunger or discomfort never leads to more restriction, and going off plan is never made up for by eating less.
 */
import { T, type Text } from "./i18n.ts";

export type Symptom = "hunger" | "headache" | "fatigue" | "dizziness" | "nausea" | "other_discomfort";
export type RedFlag = "fainting" | "confusion" | "chest_pain" | "one_sided_weakness" | "sudden_headache" | "persistent_vomiting" | "seizure";
export interface LogEntry {
  date: string;
  kind: Symptom | "off_plan";
  redFlags?: RedFlag[];
  approxKcal?: number; // only for "off_plan", optional
}
export interface Adjustment {
  /** 1 = full deficit, 0 = no deficit. */
  deficit: number;
  /** Extra energy above the goal, as a fraction. */
  extra: number;
  urgent: boolean;
  /** Daily average eaten off plan, so the body is not blamed for what the food explains. */
  offPlanKcal: number;
  messages: Text[];
}

const DAY_MS = 864e5;

export function adjust(logs: LogEntry[], today: string, options: { hypoglycemics?: boolean } = {}): Adjustment {
  const a: Adjustment = { deficit: 1, extra: 0, urgent: false, offPlanKcal: 0, messages: [] };
  const h = Date.parse(today);
  const recent = (days: number) => logs.filter((r) => { const d = h - Date.parse(r.date); return d > -DAY_MS && d < days * DAY_MS; });
  const week = recent(7), fortnight = recent(14);
  const days = (f: (r: LogEntry) => boolean, de = week) => new Set(de.filter(f).map((r) => r.date.slice(0, 10))).size;

  const offPlan = fortnight.filter((r) => r.kind === "off_plan");
  a.offPlanKcal = offPlan.reduce((s, r) => s + Math.max(0, r.approxKcal ?? 0), 0) / 14;

  const symptoms = week.filter((r) => r.kind !== "off_plan");
  if (week.some((r) => r.redFlags?.length)) {
    a.urgent = true; a.deficit = 0;
    a.messages.push(T("What you logged can be serious. Get emergency care now, or in Chile call SAMU on 131. Do not wait for the menu to change.", "Lo que registraste puede ser grave. Busca atención de urgencia ahora o llama al SAMU, 131. No esperes a que cambie el menú."));
    return a;
  }
  if (symptoms.length && options.hypoglycemics) {
    a.urgent = true; a.deficit = 0;
    a.messages.push(T("Hunger, dizziness or headache can be low blood sugar. Measure your glucose now and follow your care team's instructions. If you do not improve, or someone notices you are confused, call emergency services (131 in Chile).", "Hambre, mareo o dolor de cabeza pueden ser una baja de azúcar. Mide tu glucosa ahora y sigue la indicación de tu equipo de salud. Si no mejoras o alguien te nota confuso, llamen al 131."));
    return a;
  }

  const hunger = days((r) => r.kind === "hunger"), discomfort = days((r) => r.kind !== "hunger" && r.kind !== "off_plan");
  if (hunger >= 4) { a.deficit = 0; a.extra = 0.08; a.messages.push(T("You were hungry on several days, so the menu increases the amount of food.", "Tuviste hambre varios días, así que el menú sube la cantidad de comida.")); }
  else if (hunger >= 2) { a.deficit = 0.5; a.extra = 0.04; a.messages.push(T("You were hungry on more than one day, so the menu slightly increases the amount of food.", "Tuviste hambre más de un día, así que el menú sube un poco la cantidad de comida.")); }
  else if (hunger === 1) a.messages.push(T("If you get hungry again, log it: after two days the menu increases the amount.", "Si vuelves a tener hambre, regístralo: con dos días el menú sube la cantidad."));

  if (discomfort >= 3) {
    a.deficit = 0;
    a.messages.push(T("You have felt unwell for several days. We have stopped cutting calories and recommend seeing a professional.", "Llevas varios días con malestar. Dejamos de bajar calorías y te recomendamos consultar a un profesional."));
  } else if (discomfort >= 1) {
    a.deficit = Math.min(a.deficit, 0.5);
    a.messages.push(T("Because you felt unwell, the menu eases the calorie cut. Drink water, do not skip meals, and see a professional if it continues.", "Por el malestar, el menú suaviza la baja de calorías. Toma agua, no te saltes comidas y consulta si sigue."));
  }

  const outings = days((r) => r.kind === "off_plan", fortnight);
  if (outings >= 4) {
    a.deficit = Math.min(a.deficit, 0.5);
    a.messages.push(T("You ate off plan several times. It may be too demanding, so we are making it easier to follow.", "Comiste varias veces fuera del plan. Puede que esté muy exigente, así que lo hacemos más fácil de seguir."));
  } else if (outings) a.messages.push(T("Eating off plan is part of life. Carry on with the next meal as it was, without making up for it.", "Comer fuera del plan es parte de la vida. Sigue con la próxima comida como estaba, sin compensar."));
  return a;
}
