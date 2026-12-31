/**
 * Finds the values the engine knows in the text of a lab report (from a PDF or from reading a photo).
 * It only suggests: nothing is used until the person checks each value against the paper.
 */
import { LAB_TESTS, type LabTest } from "./labs.ts";

export interface Suggestion { test: LabTest; value: number; line: string }
export interface Report { found: Suggestion[]; date: string | null; /** Lines in units the engine does not use. */ otherUnits: string[] }

const NAMES: [LabTest, RegExp, RegExp?][] = [
  ["hba1c", /hemoglobina\s+(glic|glucos|glucox|glicox)\w*(\s*\(?\s*(hb\s*a1c|a1c)\s*\)?)?|glycated h\w+(\s*\(?\s*(hb\s*a1c|a1c)\s*\)?)?|hb\s*a1c|\ba1c\b/, /estimad|estimated|promedio|average/],
  ["ldl", /(colesterol\s+)?\bldl\b([\s-]*(colesterol|cholesterol|calculado|calculated|directo|direct|c)\b)*/, /vldl|\/\s*[hl]dl|relaci|ratio|indice/],
  ["hdl", /(colesterol\s+)?\bhdl\b([\s-]*(colesterol|cholesterol|c)\b)*/, /\bno[\s-]*hdl|non[\s-]*hdl|\/\s*[hl]dl|relaci|ratio|indice/],
  ["total_cholesterol", /colesterol\s+total|total\s+cholesterol|cholesterol,?\s+total/, /\/\s*[hl]dl|relaci|ratio|indice/],
  ["triglycerides", /trigliceridos?|triglycerides?/],
  ["egfr", /\bvfge?\b|\be-?gfr\b|(velocidad de )?filtra\w+\s+glomerular(\s+estimad\w)?|glomerular\s+filtration(\s+rate)?/],
  ["fasting_glucose", /(glicemia|glucemia|glucosa|glucose)(\s*(en|de|basal|ayunas?|fasting|,|serica|plasma\w*|\(|\)))*|fasting\s+(blood\s+)?glucose/, /orina|urin|post|\b(60|90|120)\s*min|2\s*h|estimad|estimated|promedio|average|carga|toleran/],
];
const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** "6,1", "6.1" and "1.250" as they are written in Chile and in the US. */
export function readNumber(x: string): number {
  if (/^\d{1,3}\.\d{3}$/.test(x)) return +x.replace(".", "");
  if (/^\d{1,3},\d{3}$/.test(x)) return +x.replace(",", "");
  return +x.replace(",", ".");
}

function reportDate(lines: string[]): string | null {
  const read = (l: string) => {
    const iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(l), cl = /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)\b/.exec(l); // day first, as in Chile
    const d = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : cl ? `${cl[3]}-${cl[2].padStart(2, "0")}-${cl[1].padStart(2, "0")}` : "";
    return d && !Number.isNaN(Date.parse(d)) && new Date(Date.parse(d)).toISOString().startsWith(d) ? d : null;
  };
  const usable = lines.map((l) => l.replace(/(nacim\w*|birth|f\.?\s*nac\w*)\D*[\d/.-]+/g, "")), sample = usable.filter((l) => /toma|muestra|sample|collect|extracc/.test(l));
  for (const l of [...sample, ...usable]) { const d = read(l); if (d) return d; }
  return null;
}

export function readLabReport(text: string): Report {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean), low = lines.map(plain), found = new Map<LabTest, Suggestion>(), otherUnits: string[] = [];
  low.forEach((l, i) => {
    for (const [test, name, not] of NAMES) {
      const m = name.exec(l);
      if (!m || found.has(test) || not?.test(l)) continue;
      const { min, max } = LAB_TESTS[test], rest = l.slice(m.index + m[0].length);
      // Some reports put the value on the next line, on its own.
      const own = /\d/.test(rest), where = own ? rest : /^[*<>=\s]*\d/.test(low[i + 1] ?? "") ? low[i + 1] : "";
      if (/mmol/.test(where)) { otherUnits.push(lines[i]); continue; }
      const n = /(?<![\d.,/])\d{1,4}(?:[.,]\d{1,3})?(?![\d/])/.exec(where), value = n ? readNumber(n[0]) : NaN;
      if (value >= min && value <= max) found.set(test, { test, value, line: own ? lines[i] : `${lines[i]} ${lines[i + 1]}` });
      break; // one line, one test
    }
  });
  return { found: [...found.values()], date: reportDate(low), otherUnits };
}
