/**
 * Reads blood test values the person has already confirmed. It guides meals; it does not diagnose.
 * Extracting them from a PDF or a photo is the app's job: only confirmed numbers get here.
 */
import type { Condition } from "./conditions.ts";
import { T, type Text } from "./i18n.ts";

export const LAB_TESTS = {
  fasting_glucose: { name: T("Fasting glucose", "Glicemia en ayunas"), unit: T("mg/dL", "mg/dL"), min: 20, max: 700 },
  hba1c: { name: T("Glycated hemoglobin (HbA1c)", "Hemoglobina glicosilada (HbA1c)"), unit: T("%", "%"), min: 3, max: 20 },
  total_cholesterol: { name: T("Total cholesterol", "Colesterol total"), unit: T("mg/dL", "mg/dL"), min: 50, max: 800 },
  ldl: { name: T("LDL cholesterol", "Colesterol LDL"), unit: T("mg/dL", "mg/dL"), min: 10, max: 600 },
  hdl: { name: T("HDL cholesterol", "Colesterol HDL"), unit: T("mg/dL", "mg/dL"), min: 5, max: 200 },
  triglycerides: { name: T("Triglycerides", "Triglicéridos"), unit: T("mg/dL", "mg/dL"), min: 20, max: 6000 },
  egfr: { name: T("Glomerular filtration rate (eGFR)", "Filtración glomerular (VFG)"), unit: T("mL/min/1.73 m²", "mL/min/1,73 m²"), min: 1, max: 200 },
} as const;
export type LabTest = keyof typeof LAB_TESTS;

export interface LabResult { test: LabTest; value: number; date: string; confirmed: boolean }
export type Level = "clear" | "follow_up" | "see_doctor" | "see_doctor_soon";
export interface Reading { test: LabTest; name: Text; value: number; unit: Text; date: string; level: Level; text: Text }
export interface Interpretation {
  readings: Reading[];
  /** Meal guidelines that get switched on. They are not a diagnosis. */
  guidelines: Condition[];
  /** A value that means waiting for a professional's goals. */
  needsProfessional: boolean;
  /** Glucose in the diabetes range: ask about medication before building the menu. */
  diabetesRange: boolean;
  notices: Text[];
}

type Rule = [Level, Text, Condition?];
const CLEAR: Rule = ["clear", T("Within the desirable range for most adults.", "Dentro de lo deseable para la mayoría de los adultos.")];

function ruleFor(a: LabTest, v: number): Rule {
  switch (a) {
    case "fasting_glucose":
      if (v < 70) return ["see_doctor_soon", T("It is low. If you have symptoms or take diabetes medication, follow your care team's instructions now.", "Está baja. Si tienes síntomas o usas remedios para la diabetes, sigue ahora la indicación de tu equipo de salud.")];
      if (v < 100) return CLEAR;
      if (v < 126) return ["follow_up", T("It is in the range used for prediabetes. A single test confirms nothing: bring it up at a check-up.", "Está en el rango que se usa para prediabetes. Un solo examen no confirma nada: coméntalo en un control."), "prediabetes"];
      return [v >= 250 ? "see_doctor_soon" : "see_doctor", v >= 250 ? T("It is very high. Contact your care team today.", "Está muy alta. Contacta hoy a tu equipo de salud.") : T("It is in the range used for diabetes. Book an appointment: a doctor has to confirm it.", "Está en el rango que se usa para diabetes. Pide hora: un médico debe confirmarlo."), "diabetes"];
    case "hba1c":
      if (v < 5.7) return CLEAR;
      if (v < 6.5) return ["follow_up", T("It is in the range used for prediabetes. Bring it up at a check-up. Anemia and other conditions can alter this test.", "Está en el rango que se usa para prediabetes. Coméntalo en un control. La anemia y otras condiciones pueden alterar este examen."), "prediabetes"];
      return ["see_doctor", T("It is in the range used for diabetes. Book an appointment: a doctor has to confirm it. Anemia and other conditions can alter this test.", "Está en el rango que se usa para diabetes. Pide hora: un médico debe confirmarlo. La anemia y otras condiciones pueden alterar este examen."), "diabetes"];
    case "total_cholesterol": return v < 200 ? CLEAR : ["follow_up", T("It is above the desirable level. Bring it up at a check-up.", "Está sobre lo deseable. Coméntalo en un control."), "high_cholesterol"];
    case "ldl":
      if (v < 100) return CLEAR;
      return v < 190 ? ["follow_up", T("It is above the desirable level. The goal depends on your cardiovascular risk, which a doctor assesses.", "Está sobre lo deseable. La meta depende de tu riesgo cardiovascular, que evalúa un médico."), "high_cholesterol"]
        : ["see_doctor", T("It is very high. Book an appointment with a doctor.", "Está muy alto. Pide hora con un médico."), "high_cholesterol"];
    case "hdl": return v >= 40 ? CLEAR : ["follow_up", T("It is low. Bring it up at a check-up.", "Está bajo. Coméntalo en un control.")];
    case "triglycerides":
      if (v < 150) return CLEAR;
      return v < 500 ? ["follow_up", T("They are above the desirable level. Cutting down on sugar, refined flour and alcohol helps.", "Están sobre lo deseable. Ayuda bajar el azúcar, las harinas refinadas y el alcohol.")]
        : ["see_doctor_soon", T("They are very high and can affect the pancreas. Contact a doctor soon.", "Están muy altos y pueden afectar el páncreas. Contacta pronto a un médico.")];
    case "egfr": return v >= 60 ? ["clear", T("No alert for this value on its own.", "Sin alerta para este valor por sí solo.")] : ["see_doctor", T("It may mean the kidneys are filtering less. A professional should set the diet.", "Puede indicar que los riñones filtran menos. La dieta debe indicarla un profesional.")];
  }
}

const MONTHS_VALID = 12;

export function interpret(labs: LabResult[], person: { age: number; conditions?: Condition[] }, today: string): Interpretation {
  const r: Interpretation = { readings: [], guidelines: [], needsProfessional: false, diabetesRange: false, notices: [] };
  if (!labs.length) return r;
  if (labs.some((e) => !e.confirmed)) r.notices.push(T("There are unconfirmed test values. They are not used until you review them.", "Hay valores de exámenes sin confirmar. No se usan hasta que los revises."));
  const latest = new Map<LabTest, LabResult>();
  for (const e of labs) {
    const d = LAB_TESTS[e.test];
    if (!e.confirmed) continue;
    if (!d || !(e.value >= d.min && e.value <= d.max)) { r.notices.push(T(`Check the value of ${d?.name.en ?? e.test}: ${e.value} does not look possible in ${d?.unit.en ?? "that unit"}.`, `Revisa el valor de ${d?.name.es ?? e.test}: ${e.value} no parece posible en ${d?.unit.es ?? "esa unidad"}.`)); continue; }
    const t = Date.parse(e.date);
    if (!Number.isFinite(t) || t > Date.parse(today) + 864e5) { r.notices.push(T(`Check the date of the ${d.name.en} test.`, `Revisa la fecha del examen de ${d.name.es}.`)); continue; }
    const previous = latest.get(e.test);
    if (!previous || Date.parse(previous.date) < t) latest.set(e.test, e);
  }
  if (!latest.size) return r;
  // The ranges below are for adults who are not pregnant.
  if (person.age < 18 || person.conditions?.includes("pregnancy")) {
    r.notices.push(T("The ranges in this app are for adults and do not apply during pregnancy. Review these tests with their doctor.", "Los rangos de esta app son para adultos y no sirven en el embarazo. Revisa estos exámenes con su médico."));
    return r;
  }
  for (const e of latest.values()) {
    const d = LAB_TESTS[e.test];
    if (Date.parse(today) - Date.parse(e.date) > MONTHS_VALID * 30.44 * 864e5) { r.notices.push(T(`The ${d.name.en} test is more than a year old and is not used. It is worth repeating.`, `El examen de ${d.name.es} tiene más de un año y no se usa. Conviene repetirlo.`)); continue; }
    const [level, text, guideline] = ruleFor(e.test, e.value);
    r.readings.push({ test: e.test, name: d.name, value: e.value, unit: d.unit, date: e.date, level, text });
    if (guideline && !r.guidelines.includes(guideline)) r.guidelines.push(guideline);
    if (guideline === "diabetes") r.diabetesRange = true;
    if (e.test === "egfr" && e.value < 60) r.needsProfessional = true;
  }
  return r;
}
