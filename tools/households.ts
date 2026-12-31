/** Households saved as JSON in `households/`, and made-up examples in `examples/`. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { T, TextError } from "../engine/i18n.ts";
import { buildPlan, type Household, type Plan } from "../engine/plan.ts";
import type { Catalog } from "../engine/types.ts";
import foods from "../engine/data/foods.json" with { type: "json" };
import products from "../engine/data/products.json" with { type: "json" };
import recipes from "../engine/data/recipes.json" with { type: "json" };
import { parseHousehold, type HouseholdJson } from "./schema.ts";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."); // from tools/ or dist/: same root
/** Foods, prices and recipes: the ones collected into local-data/catalog/ (or NUTRITION_CATALOG), or else the ones that come with the code. */
function loadCatalog(): Catalog {
  const chosen = process.env.NUTRITION_CATALOG, folder = chosen ? path.resolve(chosen) : path.join(process.env.NUTRITION_DATA ?? path.join(ROOT, "local-data"), "catalog"), file = (n: string) => path.join(folder, `${n}.json`), names = ["foods", "products", "recipes"];
  const missing = names.filter((n) => !fs.existsSync(file(n)));
  if (missing.length === names.length && !chosen) return { foods, products, recipes } as unknown as Catalog;
  if (missing.length) throw new Error(`The catalog in ${folder} is missing ${missing.map((n) => `${n}.json`).join(", ")}. Build it with python3 -m collector.build_tables --out ${folder}`);
  return Object.fromEntries(names.map((n) => [n, JSON.parse(fs.readFileSync(file(n), "utf8"))])) as unknown as Catalog;
}
export const catalog = loadCatalog();
const FOLDER = process.env.NUTRITION_HOUSEHOLDS ?? path.join(ROOT, "households"), EXAMPLES = path.join(ROOT, "examples");

export const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const validName = (n: string) => { if (!/^[\p{L}\d][\p{L}\d_-]{0,40}$/u.test(n)) throw new TextError(T(`"${n}" does not work as a household name. Use letters, numbers or hyphens.`, `"${n}" no sirve como nombre de hogar. Usa letras, números o guiones.`)); return n; };
const names = (d: string) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".json") && !f.startsWith(".")).map((f) => f.slice(0, -5)).sort() : []);

export const listHouseholds = () => ({ saved: names(FOLDER), examples: names(EXAMPLES) });

export function parseJson(text: string, what: string): any {
  try { return JSON.parse(text); } catch (e) { throw new TextError(T(`${what} is not valid JSON: ${(e as Error).message}`, `${what} no es un JSON válido: ${(e as Error).message}`)); }
}
export function openHousehold(name: string): HouseholdJson {
  validName(name);
  const file = [FOLDER, EXAMPLES].map((d) => path.join(d, `${name}.json`)).find((f) => fs.existsSync(f));
  if (!file) { const l = listHouseholds(), all = [...l.saved, ...l.examples].join(", "); throw new TextError(T(`There is no household "${name}". Available: ${all}.`, `No existe el hogar "${name}". Hay: ${all}.`)); }
  return parseHousehold(parseJson(fs.readFileSync(file, "utf8"), file));
}
/** Examples are never changed. */
export function openSaved(name: string): HouseholdJson {
  if (!listHouseholds().saved.includes(name)) throw new TextError(T(`"${name}" is not a saved household. Examples are not changed: save a copy first.`, `"${name}" no es un hogar guardado. Los ejemplos no se cambian: guarda una copia primero.`));
  return openHousehold(name);
}
export function saveHousehold(name: string, household: unknown, replace: boolean): string {
  const h = parseHousehold(household), file = path.join(FOLDER, `${validName(name)}.json`);
  if (!replace && fs.existsSync(file)) throw new TextError(T(`The household "${name}" already exists. To change it, ask to replace it.`, `Ya existe el hogar "${name}". Para cambiarlo, pide reemplazarlo.`));
  fs.mkdirSync(FOLDER, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(h, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
  return file;
}

const plans = new Map<string, Plan>();
/** The engine is deterministic, so the same household gives the same plan and there is no need to compute it again. */
export function planFor(h: HouseholdJson): { household: Household; plan: Plan } {
  const household = { ...h, today: h.today ?? today() } as Household, key = crypto.createHash("sha256").update(JSON.stringify(household)).digest("hex");
  let plan = plans.get(key);
  if (!plan) {
    plan = buildPlan(catalog, household);
    if (plans.size >= 20) plans.delete(plans.keys().next().value!);
    plans.set(key, plan);
  }
  return { household, plan };
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
/** Merges changes: null removes the field, lists are replaced whole. */
export function merge(base: Obj, changes: Obj): Obj {
  const r: Obj = { ...base };
  for (const [k, v] of Object.entries(changes)) { if (v === null) delete r[k]; else r[k] = isObj(v) && isObj(r[k]) ? merge(r[k] as Obj, v) : v; }
  return r;
}
export const noSuchPerson = (x: string, people: { name: string }[]) => { const all = people.map((p) => p.name).join(", "); return new TextError(T(`There is nobody called ${x}. There is: ${all}.`, `No hay nadie llamado ${x}. Están: ${all}.`)); };
export interface Changes { household?: Obj; people?: Record<string, Obj> }
export function applyChanges(h: HouseholdJson, c: Changes): HouseholdJson {
  const x = merge(h as Obj, c.household ?? {}) as unknown as HouseholdJson;
  for (const [name, v] of Object.entries(c.people ?? {})) {
    const i = x.people.findIndex((p) => p.name === name);
    if (i < 0) throw noSuchPerson(name, x.people);
    x.people = x.people.map((p, j) => (j === i ? (merge(p as Obj, v) as typeof p) : p));
  }
  return parseHousehold(x);
}
