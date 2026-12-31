/** Daily goals per person. Everything is deterministic and each rule cites its source in docs/engine.md. */

import { T, uniqueTexts, type Text } from "./i18n.ts";
import { canLowerSugar, readMedications } from "./medications.ts";
import { CONDITIONS, rulesOf, type Condition, type ConditionRules } from "./conditions.ts";
import { interpret, type LabResult, type Interpretation } from "./labs.ts";
import { adjust, type Adjustment, type LogEntry } from "./followup.ts";

export type Sex = "female" | "male";
export type Activity = "low" | "moderate" | "high";
export type Objective = "maintain" | "lose" | "gain";
export type Diet = "omnivore" | "vegetarian" | "vegan";

/** What they like most. It only breaks ties: it never overrides goals, allergies, conditions or budget. */
export type Taste = "vegetables" | "meats" | "fat" | "desserts" | "sweet" | "savory";

export interface WeighIn { date: string; kg: number }
/** Goals given by a professional. They override the computed ones. */
export interface ProfessionalGoals { kcal: number; proteinG?: number; sodiumMaxMg?: number; carbsPerMealG?: Partial<Record<"breakfast" | "lunch" | "dinner" | "snack", number>> }
export interface Person {
  name: string; age: number; sex: Sex; weightKg: number; heightCm: number; activity: Activity;
  objective?: Objective; targetWeightKg?: number;
  /** true = does not want to follow a diet: eats a "regular" one. Their cost still counts and their allergies are respected. */
  noDiet?: boolean;
  tastes?: Taste[];
  /** Foods or dishes they like, in their own words: "lentils", "palta". Looked up in engine/favorites.ts. */
  favorites?: string[];
  diet?: Diet; allergies?: string[]; avoid?: string[];
  conditions?: Condition[];
  /** Insulin or other medication that can lower blood sugar too much. Must be known if there is diabetes. */
  usesHypoglycemics?: boolean;
  /** Names of the medications they take. The ones the engine knows are in engine/medications.ts. */
  medications?: string[];
  /** Facts the family has not confirmed yet. The plan shows them until they are removed. */
  pending?: string[];
  labs?: LabResult[]; logs?: LogEntry[]; professionalGoals?: ProfessionalGoals;
  weighIns?: WeighIn[]; eatenKcal?: number;
}
export interface Goals {
  name: string; kcal: number; proteinMinG: number; fiberMinG: number; sodiumMaxMg: number; sodiumIdealMg: number | null;
  produceMinG: number; saturatedMax: number; carbsMax: number | null; evenCarbs: boolean;
  carbsPerMealG: ProfessionalGoals["carbsPerMealG"] | null;
  avoidAllergens: string[]; avoid: string[]; guidelines: Condition[];
  /** false = no menu is built for this person until what `notices` says is available. */
  hasMenu: boolean;
  /** Eats a "regular" diet: the engine estimates how much they eat for the purchases, but sets no nutrition goals. */
  regular: boolean;
  origin: "computed" | "professional";
  objective: Objective; firstTargetKg: number | null;
  bmi: number | null; restingKcal: number; expenditureKcal: number; adjustedByProgress: boolean;
  labs: Interpretation["readings"]; adjustment: Adjustment; notices: Text[];
  /** What should be checked with a professional before following the plan. */
  toReview: Text[]; pending: string[];
}

const PAL: Record<Activity, number> = { low: 1.5, moderate: 1.75, high: 2.0 };
const CHILD_FACTOR: Record<Activity, number> = { low: 0.85, moderate: 1, high: 1.15 };
const KCAL_PER_KG = 7700;

export function validate(p: Person): Text[] {
  const e: Text[] = [];
  const between = (v: number, a: number, b: number) => Number.isFinite(v) && v >= a && v <= b;
  if (!p.name?.trim()) e.push(T("The name is missing.", "Falta el nombre."));
  if (!["female", "male"].includes(p.sex)) e.push(T(`${p.name}: set the sex used by the energy expenditure formula.`, `${p.name}: indica el sexo que usa la fórmula de gasto energético.`));
  if (!(p.activity in PAL)) e.push(T(`${p.name}: set the activity level.`, `${p.name}: indica el nivel de actividad.`));
  if (!between(p.age, 2, 110)) e.push(T(`${p.name}: the app calculates from age 2. Before that, follow their pediatrician's advice.`, `${p.name}: la app calcula desde los 2 años. Antes, sigue las indicaciones de su pediatra.`));
  if (!between(p.weightKg, 8, 300)) e.push(T(`${p.name}: check the weight.`, `${p.name}: revisa el peso.`));
  if (!between(p.heightCm, 70, 230)) e.push(T(`${p.name}: check the height.`, `${p.name}: revisa la estatura.`));
  for (const c of p.conditions ?? []) if (!(c in CONDITIONS)) e.push(T(`${p.name}: we do not know the condition "${c}".`, `${p.name}: no conocemos la condición "${c}".`));
  if (p.targetWeightKg !== undefined && !between(p.targetWeightKg, 8, 300)) e.push(T(`${p.name}: check the target weight.`, `${p.name}: revisa el peso objetivo.`));
  const mp = p.professionalGoals;
  if (mp && (!between(mp.kcal, 600, 6000) || (mp.proteinG !== undefined && !between(mp.proteinG, 10, 300)))) e.push(T(`${p.name}: check the goals set by the professional.`, `${p.name}: revisa las metas que indicó el profesional.`));
  return e;
}

/** Mifflin-St Jeor for adults; Schofield (FAO/WHO/UNU) for minors. */
export function resting(p: Person): number {
  if (p.age >= 18) return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === "male" ? 5 : -161);
  const h = p.sex === "male";
  if (p.age < 3) return h ? 59.512 * p.weightKg - 30.4 : 58.317 * p.weightKg - 31.1;
  if (p.age < 10) return h ? 22.706 * p.weightKg + 504.3 : 20.315 * p.weightKg + 485.9;
  return h ? 17.686 * p.weightKg + 658.2 : 13.384 * p.weightKg + 692.6;
}

function formulaExpenditure(p: Person): number {
  if (p.age >= 18) return resting(p) * PAL[p.activity];
  const w = p.weightKg;
  const moderateValue = p.sex === "male" ? 310.2 + 63.3 * w - 0.263 * w * w : 263.4 + 65.3 * w - 0.454 * w * w;
  return moderateValue * 1.01 * (p.age >= 6 ? CHILD_FACTOR[p.activity] : 1); // 1% extra for growth
}

/** kg per day from a least squares line. */
export function trend(weighIns: WeighIn[]): { kgPerDay: number; days: number } {
  const pts = weighIns.map((x) => [Date.parse(x.date) / 864e5, x.kg]).sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  if (n < 2) return { kgPerDay: 0, days: 0 };
  const mx = pts.reduce((s, q) => s + q[0], 0) / n, my = pts.reduce((s, q) => s + q[1], 0) / n;
  const sxx = pts.reduce((s, q) => s + (q[0] - mx) ** 2, 0);
  return { kgPerDay: sxx ? pts.reduce((s, q) => s + (q[0] - mx) * (q[1] - my), 0) / sxx : 0, days: pts[n - 1][0] - pts[0][0] };
}

/**
 * Corrects the expenditure with what happened on the scale, assuming the person ate `eatenKcal` a day.
 * Needs 14 days and 5 weigh-ins, and never moves more than 15% from the formula.
 */
export function correctedExpenditure(formula: number, weighIns: WeighIn[], eatenKcal: number): number | null {
  const { kgPerDay, days } = trend(weighIns);
  if (weighIns.length < 5 || days < 14) return null;
  const observed = eatenKcal - kgPerDay * KCAL_PER_KG;
  const confidence = Math.min(1, days / 28) * 0.7;
  const blended = formula * (1 - confidence) + observed * confidence;
  return Math.min(formula * 1.15, Math.max(formula * 0.85, blended));
}

export function computeGoals(p: Person, today: string): Goals {
  const minor = p.age < 18, m2 = (p.heightCm / 100) ** 2, bmi = p.weightKg / m2;
  const notices: Text[] = [];
  const rep = resting(p), formula = formulaExpenditure(p);
  const ex = interpret(p.labs ?? [], p, today);
  notices.push(...ex.notices);
  const declared = p.conditions ?? [];
  const guidelines = [...new Set([...declared, ...ex.guidelines])];
  const rules: ConditionRules[] = guidelines.map(rulesOf);
  const eatingDisorder = declared.includes("eating_disorder");
  const hypo = canLowerSugar(p.medications, p.usesHypoglycemics), meds = readMedications(p.medications);
  const hasDiabetes = guidelines.includes("diabetes");
  const adjustment = adjust(p.logs ?? [], today, { hypoglycemics: hypo ?? (hasDiabetes || undefined) });
  notices.push(...adjustment.messages);

  // Can it be computed here, or is a professional needed?
  const reasons = declared.map(rulesOf).filter((r) => r.professional).map((r) => r.name);
  if (ex.needsProfessional) reasons.push(T("the result of their kidney test", "el resultado de su examen de riñón"));
  if (minor && (hasDiabetes || guidelines.includes("prediabetes"))) reasons.push(T("their age and blood sugar levels", "su edad y sus niveles de azúcar"));
  if (hasDiabetes && hypo) reasons.push(T("the use of insulin or other medication that lowers blood sugar", "el uso de insulina u otros remedios que bajan el azúcar"));
  const mp = p.professionalGoals;
  let hasMenu = true;
  const withoutMenu = [...declared.map((c) => rulesOf(c).withoutMenu), ex.needsProfessional ? rulesOf("kidney_disease").withoutMenu : undefined].filter((x): x is Text => !!x);
  if (withoutMenu.length) {
    hasMenu = false;
    notices.push(...withoutMenu, T("Their food is not included in this menu or in the purchases.", "Su comida no está incluida en este menú ni en las compras."));
  } else if (reasons.length && !mp) {
    hasMenu = false;
    notices.push(T(`We do not build a menu of their own because of ${reasons.map((x) => x.en).join(" and ")}. Enter the goals set by their nutritionist or doctor and the engine will use them.`, `No armamos un menú propio por ${reasons.map((x) => x.es).join(" y ")}. Ingresa las metas que indicó su nutricionista o médico y el motor las usa.`));
  } else if (hasDiabetes && hypo === undefined && !mp) {
    hasMenu = false;
    notices.push(T("Before building their menu we need to know whether they use insulin or other medication that lowers blood sugar.", "Antes de armar su menú falta saber si usa insulina u otros remedios que bajan el azúcar."));
  } else if (hasDiabetes && hypo && !mp?.carbsPerMealG) {
    hasMenu = false;
    notices.push(T("With insulin or other medication that lowers blood sugar, we need the amount of carbohydrates per meal set by their care team.", "Con insulina u otros remedios que bajan el azúcar, falta la cantidad de carbohidratos por comida que indicó su equipo de salud."));
  }
  // With a professional's goals, the app adds and subtracts nothing on its own.
  const computes = !mp && !reasons.length;

  let objective: Objective = p.objective ?? "maintain";
  if (p.targetWeightKg !== undefined) objective = p.targetWeightKg < p.weightKg - 0.5 ? "lose" : p.targetWeightKg > p.weightKg + 0.5 ? "gain" : "maintain";
  // Choosing a regular diet does not skip conditions that need a professional.
  const regular = !!p.noDiet && computes;
  if (!computes || regular) objective = "maintain";
  if (regular && guidelines.length) notices.push(T("They chose to eat without a diet, so their menu applies no health guidelines. This can be changed at any time.", "Eligió comer sin dieta, así que su menú no aplica pautas por su salud. Puede cambiarlo cuando quiera."));
  if (minor && objective !== "maintain") {
    notices.push(T("The app sets no weight-change goals for people under 18. If you are concerned, talk to their pediatrician.", "En menores de 18 años la app no fija metas para cambiar de peso. Si te preocupa, consulta a su pediatra."));
    objective = "maintain";
  }
  if (!minor && computes && !regular) {
    if (bmi < 18.5) notices.push(T("Their weight is low for their height. It is worth seeing a professional.", "Su peso es bajo para su estatura. Conviene consultar a un profesional."));
    if (objective === "lose" && bmi < 20) {
      if (bmi >= 18.5) notices.push(T("They are close to the low weight limit, so their current weight is kept.", "Está cerca del límite de peso bajo, así que se mantiene su peso actual."));
      objective = "maintain";
    } else if (objective === "lose" && p.targetWeightKg !== undefined && p.targetWeightKg / m2 < 20) {
      notices.push(T(`The target weight is too low for their height. The menu does not go below ${Math.ceil(20 * m2)} kg.`, `El peso objetivo queda muy bajo para su estatura. El menú no baja de ${Math.ceil(20 * m2)} kg.`));
    } else if (objective === "gain" && p.targetWeightKg !== undefined && p.targetWeightKg / m2 >= 30) {
      notices.push(T("That target weight is in the obesity range, so their current weight is kept.", "Ese peso objetivo queda en rango de obesidad, así que se mantiene su peso actual."));
      objective = "maintain";
    }
    if (bmi >= 40) notices.push(T("At their current weight, this change is best made with the support of a care team.", "Por su peso actual conviene hacer este cambio con apoyo de un equipo de salud."));
  }

  const toReview: Text[] = [];
  if (hasMenu) {
    if (hasDiabetes || guidelines.includes("prediabetes")) toReview.push(T("the amount and distribution of carbohydrates", "la cantidad y el reparto de carbohidratos"));
    if (objective === "lose" && (bmi >= 30 || guidelines.length || p.medications?.length)) toReview.push(T("the calories and the weight loss", "las calorías y la baja de peso"));
    if (objective === "lose") toReview.push(...meds.known.flatMap((x) => (x.reviewBeforeLosing ? [x.reviewBeforeLosing] : [])));
    if (p.medications?.length) toReview.push(T("that the menu fits their medication and schedule", "que el menú calce con sus remedios y horarios"));
  }
  notices.push(...meds.known.flatMap((x) => (x.advice ? [x.advice] : [])));
  if (meds.unknowns.length) notices.push(T(`We do not know these medications: ${meds.unknowns.join(", ")}. Ask their doctor or pharmacist whether they change anything about food.`, `No conocemos estos remedios: ${meds.unknowns.join(", ")}. Pregunta a su médico o químico farmacéutico si cambian algo en la comida.`));

  const eaten = p.eatenKcal ? p.eatenKcal + adjustment.offPlanKcal : 0;
  const corrected = !minor && computes && p.weighIns && eaten ? correctedExpenditure(formula, p.weighIns, eaten) : null;
  const spending = corrected ?? formula;
  let kcal = spending;
  if (objective === "lose") {
    const floorKcal = Math.min(spending, Math.max(rep, p.sex === "male" ? 1500 : 1200));
    kcal = Math.max(floorKcal, spending - Math.min(500, spending * 0.2) * adjustment.deficit);
  } else if (objective === "gain") kcal = spending + Math.min(300, spending * 0.1);
  if (computes) kcal *= 1 + adjustment.extra;
  if (mp) kcal = mp.kcal;

  // For people who are overweight, protein is based on the weight that would give a BMI of 25.
  const referenceWeight = minor ? p.weightKg : Math.min(p.weightKg, 25 * m2);
  const gPerKg = minor ? 0.95 : p.age >= 65 || objective === "gain" ? 1.1 : objective === "lose" ? 1.2 : 0.83;
  const min = (xs: (number | undefined)[]) => { const y = xs.filter((x): x is number => x !== undefined); return y.length ? Math.min(...y) : null; };
  const fiber = Math.max(p.age < 6 ? 15 : p.age < 10 ? 21 : 25, ...rules.map((r) => ((r.fiberPer1000Kcal ?? 0) * kcal) / 1000));
  if (computes && !regular) notices.push(...rules.flatMap((r) => (r.advice ? [r.advice] : [])));
  else notices.push(...rules.flatMap((r) => (r.advice && (r.avoidAllergens || r.avoidFoods) ? [r.advice] : [])));
  return {
    name: p.name, kcal: Math.round(kcal / 10) * 10, proteinMinG: mp?.proteinG ?? Math.round(referenceWeight * gPerKg), fiberMinG: Math.round(fiber),
    sodiumMaxMg: mp?.sodiumMaxMg ?? (minor ? Math.round(Math.min(2000, kcal)) : 2000), sodiumIdealMg: computes && !regular ? min(rules.map((r) => r.sodiumIdealMg)) : null,
    produceMinG: p.age < 6 ? 250 : p.age < 10 ? 350 : 400,
    saturatedMax: min(rules.map((r) => r.saturatedMax)) ?? 0.1,
    carbsMax: computes && !regular ? min(rules.map((r) => r.carbsMax)) : null,
    evenCarbs: !regular && (hasDiabetes || guidelines.includes("prediabetes")), carbsPerMealG: mp?.carbsPerMealG ?? null,
    avoidAllergens: [...new Set([...(p.allergies ?? []), ...rules.flatMap((r) => r.avoidAllergens ?? [])])], avoid: [...(p.avoid ?? []), ...rules.flatMap((r) => r.avoidFoods ?? [])], guidelines,
    hasMenu, regular, origin: mp ? "professional" : "computed", objective,
    firstTargetKg: objective === "lose" ? Math.round(Math.max(p.targetWeightKg ?? 0, 20 * m2, p.weightKg * 0.95) * 10) / 10 : null,
    bmi: minor || eatingDisorder ? null : Math.round(bmi * 10) / 10,
    restingKcal: Math.round(rep), expenditureKcal: Math.round(spending), adjustedByProgress: corrected !== null,
    labs: ex.readings, adjustment, notices: uniqueTexts(notices), toReview, pending: p.pending ?? [],
  };
}
