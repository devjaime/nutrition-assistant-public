/**
 * Two languages from the start. The engine never picks one: it returns both, and whoever shows the text
 * (backend, CLI, MCP, screens) calls `localize` with the reader's language.
 */
export type Lang = "en" | "es";
export const LANGS: Lang[] = ["en", "es"];
export interface Text { en: string; es: string }
export const T = (en: string, es: string): Text => ({ en, es });
/** The same words in both languages: names, amounts, things the family wrote. */
export const same = (x: string): Text => ({ en: x, es: x });

const LOCALE: Record<Lang, string> = { en: "en-US", es: "es-CL" };
export const num = (x: number, lang: Lang, digits = 0) => x.toLocaleString(LOCALE[lang], { maximumFractionDigits: digits });
/** Chilean pesos. */
export const money = (x: number, lang: Lang) => `${x < 0 ? "-" : ""}$${num(Math.abs(Math.round(x)), lang)}`;

export type Localized<X> = X extends Text ? string : X extends (infer Y)[] ? Localized<Y>[] : X extends object ? { [K in keyof X]: Localized<X[K]> } : X;
export const isText = (x: unknown): x is Text => typeof x === "object" && x !== null && Object.keys(x).length === 2 && typeof (x as Text).en === "string" && typeof (x as Text).es === "string";
/** Replaces every bilingual text inside a value with the chosen language. */
export function localize<X>(x: X, lang: Lang): Localized<X> {
  if (isText(x)) return x[lang] as Localized<X>;
  if (Array.isArray(x)) return x.map((y) => localize(y, lang)) as Localized<X>;
  if (typeof x === "object" && x !== null && Object.getPrototypeOf(x) === Object.prototype) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, localize(v, lang)])) as Localized<X>;
  return x as Localized<X>;
}
export const uniqueTexts = (xs: Text[]) => [...new Map(xs.map((x) => [x.en, x])).values()];
export const joinTexts = (xs: Text[], sep: string): Text => ({ en: xs.map((x) => x.en).join(sep), es: xs.map((x) => x.es).join(sep) });

/** An error the user can read. `message` is in English for logs; show `text` instead. */
export class TextError extends Error {
  text: Text;
  constructor(text: Text) { super(text.en); this.text = text; }
}
/** English unless Spanish is asked for: "es", "es-CL", "es_CL.UTF-8". */
export const parseLang = (x: string | null | undefined): Lang | undefined => { const m = /^\s*(en|es)\b/i.exec((x ?? "").replace("_", "-")); return m ? (m[1].toLowerCase() as Lang) : undefined; };
