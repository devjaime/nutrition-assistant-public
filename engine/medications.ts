import { T, type Text } from "./i18n.ts";
import { words } from "./favorites.ts";

/** What a medication changes in this plan. It is not a drug leaflet and does not check interactions. */
export interface Medication { name: Text; alias?: string[]; /** Can lower blood sugar too much on its own. */ lowersSugar?: boolean; advice?: Text; reviewBeforeLosing?: Text }

export const MEDICATIONS: Medication[] = [
  { name: T("metformin", "metformina"), alias: ["glafornil", "glucophage"], advice: T("Metformin is usually taken with food, and over time it can lower vitamin B12. Ask about it at your check-up.", "La metformina suele tomarse con comida, y con el tiempo puede bajar la vitamina B12. Pregunta por eso en tu control.") },
  { name: T("insulin", "insulina"), lowersSugar: true }, { name: T("glibenclamide", "glibenclamida"), alias: ["glyburide"], lowersSugar: true }, { name: T("glimepiride", "glimepirida"), lowersSugar: true }, { name: T("glipizide", "glipizida"), lowersSugar: true },
  { name: T("gliclazide", "gliclazida"), lowersSugar: true }, { name: T("repaglinide", "repaglinida"), lowersSugar: true }, { name: T("nateglinide", "nateglinida"), lowersSugar: true },
];

export function readMedications(texts: string[] = []): { known: Medication[]; unknowns: string[] } {
  const known: Medication[] = [], unknowns: string[] = [];
  for (const t of texts) {
    const ps = new Set(words(t)), rs = MEDICATIONS.filter((x) => [x.name.en, x.name.es, ...(x.alias ?? [])].some((n) => words(n).every((w) => ps.has(w))));
    if (rs.length) known.push(...rs.filter((x) => !known.includes(x))); else unknowns.push(t);
  }
  return { known, unknowns };
}

/** true, false, or undefined when unknown. A medication that lowers blood sugar overrides a "no" ticked by hand. */
export function canLowerSugar(medications: string[] | undefined, declaredValue: boolean | undefined): boolean | undefined {
  const { known, unknowns } = readMedications(medications);
  if (declaredValue || known.some((x) => x.lowersSugar)) return true;
  return declaredValue ?? (known.length && !unknowns.length ? false : undefined);
}
