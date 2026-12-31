import assert from "node:assert/strict";
import { test } from "node:test";
import { readLabReport, readNumber } from "../engine/lab-report.ts";
import { addDays, progress, type History } from "../engine/progress.ts";
import { MEALS } from "../engine/types.ts";

const today = "2027-01-15", days = (n: number) => Array.from({ length: n }, (_, i) => addDays(today, -i)), empty: History = { weighIns: [], meals: [], logs: [], reflections: [] };

test("progress: counts, buckets and streak per period", () => {
  const h: History = { ...empty, meals: days(3).flatMap((date) => MEALS.slice(0, 3).map((meal) => ({ date, meal }))), weighIns: [{ date: today, kg: 79 }, { date: addDays(today, -20), kg: 80.2 }], reflections: [{ date: today, mood: 4 }, { date: addDays(today, -1), mood: 5 }] };
  const menu = new Set(days(5)), week = progress(h, "week", today, menu);
  assert.deepEqual([week.buckets.length, week.mealsDone, week.mealsPlanned, week.streak, week.averageMood], [7, 9, 20, 3, 4.5]);
  assert.equal(week.weight!.points.length, 1);
  const month = progress(h, "month", today, menu); assert.equal(month.buckets.length, 30); assert.equal(month.weight!.change, -1.2);
  const year = progress(h, "year", today, menu); assert.deepEqual([year.buckets.length, year.buckets[0].from, year.buckets[11].done], [12, "2026-02-01", 9]);
  assert.deepEqual(progress(h, "day", today, menu).buckets.map((b) => b.done), [1, 1, 1, 0]);
  assert.equal(progress(h, "month", today, menu, { hideWeight: true }).weight, null);
});
test("progress: the streak survives until today ends, and feeling unwell comes before any praise", () => {
  const h: History = { ...empty, meals: days(4).slice(1).map((date) => ({ date, meal: "lunch" as const })) };
  assert.equal(progress(h, "week", today, new Set()).streak, 3); assert.equal(progress(empty, "week", today, new Set()).streak, 0);
  assert.match(progress({ ...h, logs: days(3).map((date) => ({ date, kind: "headache" })) }, "week", today, new Set()).message.en, /look after yourself/i);
});
test("progress: one good day is a start, not a habit", () => {
  const eaten = (n: number) => ({ ...empty, meals: days(n).flatMap((date) => MEALS.map((meal) => ({ date, meal }))) }), says = (n: number) => progress(eaten(n), "week", today, new Set(days(n))).message.en;
  assert.match(says(1), /Good start/); assert.match(says(5), /habit/);
});

test("lab report: Chilean and English layouts", () => {
  const r = readLabReport(`LABORATORIO CLINICO INVENTADO
Fecha de nacimiento: 01/02/1980   Fecha toma de muestra: 03-12-2026 08:15
GLICEMIA EN AYUNAS        108 mg/dL     70 - 99
HEMOGLOBINA GLICOSILADA (HbA1c)   6,1 %   4,0 - 5,6
GLICEMIA PROMEDIO ESTIMADA 128 mg/dL
Colesterol Total  212  mg/dL  < 200
Colesterol HDL  38,5 mg/dL
Colesterol LDL (calculado) 135 mg/dL
Colesterol VLDL 27 mg/dL
Relación Colesterol Total/HDL 5,5
TRIGLICÉRIDOS
1.250 mg/dL
VFG estimada 92 mL/min/1,73 m2`);
  assert.equal(r.date, "2026-12-03");
  assert.deepEqual(Object.fromEntries(r.found.map((x) => [x.test, x.value])), { fasting_glucose: 108, hba1c: 6.1, total_cholesterol: 212, hdl: 38.5, ldl: 135, triglycerides: 1250, egfr: 92 });
  const en = readLabReport("Collected: 2026-11-20\nHbA1c 5.4 %\nLDL Cholesterol 99 mg/dL\nGlucose, fasting 91 mg/dL\neGFR > 60\nGlucose (urine) 5");
  assert.deepEqual(en.found.map((x) => x.value), [5.4, 99, 91, 60]); assert.equal(en.date, "2026-11-20");
});
test("lab report: leaves out what it cannot read safely", () => {
  assert.deepEqual(readLabReport("Glicemia 5,8 mmol/L"), { found: [], date: null, otherUnits: ["Glicemia 5,8 mmol/L"] });
  assert.deepEqual(readLabReport("Glucosa en orina 100\nGlicemia post carga 120 min 160 mg/dL\nHemoglobina glicosilada 61 %\nHemoglobina 14,1").found, []);
  assert.deepEqual(["6,1", "6.1", "1.250", "1,250"].map(readNumber), [6.1, 6.1, 1250, 1250]);
});
