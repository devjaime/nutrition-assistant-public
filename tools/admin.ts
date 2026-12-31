/** Administration operations. The CLI and the MCP server share this list and call the backend over HTTP, so everything goes through the same rules. */
import { readAdminKey } from "../backend/admin-key.ts";
import { isText, T, TextError, type Lang, type Text } from "../engine/i18n.ts";
import { openHousehold } from "./households.ts";
import { table } from "./queries.ts";

export interface Operation { method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string; about: Text; data?: string }
const H = "/households/{household}", P = `${H}/people/{person}`;
export const OPERATIONS: Record<string, Operation> = {
  overview: { method: "GET", path: "/overview", about: T("Counts, prices, spending and recent activity", "Totales, precios, gasto y actividad reciente") },
  activity: { method: "GET", path: "/activity", about: T("What was changed, when and from where", "Qué se cambió, cuándo y desde dónde") },
  households: { method: "GET", path: "/households", about: T("List households", "Lista las familias") },
  household: { method: "GET", path: H, about: T("One household, its people and what is at home", "Una familia, sus personas y lo que hay en casa") },
  plans: { method: "GET", path: "/plans", about: T("Current menus of all households", "Menús vigentes de todas las familias") },
  plan: { method: "GET", path: `${H}/plan`, about: T("The current menu of a household, whole", "El menú vigente de una familia, completo") },
  purchases: { method: "GET", path: `${H}/purchases/{week}`, about: T("Shopping list for a week", "Lista de compras de una semana") },
  spending: { method: "GET", path: "/spending", about: T("Actual and estimated spending per household", "Gasto real y estimado por familia") },
  export: { method: "GET", path: `${H}/data`, about: T("Everything saved about a household", "Todo lo guardado de una familia") },
  history: { method: "GET", path: `${P}/history`, about: T("What a member has logged: weights, tests, meals, feelings and reflections", "Lo que registró un integrante: pesos, exámenes, comidas, malestares y reflexiones") },
  progress: { method: "GET", path: `${P}/progress`, about: T("A member's progress. Accepts --period day, week, month or year", "El progreso de un integrante. Acepta --period day, week, month o year") },
  budget: { method: "GET", path: `${H}/budget`, about: T("The budget month by month, actual spending and meals out", "El presupuesto mes a mes, el gasto real y las salidas a comer") },
  subscription: { method: "GET", path: `${H}/subscription`, about: T("Which plan a household has, and until when", "Qué plan tiene una familia, y hasta cuándo") },
  prices: { method: "GET", path: "/prices", about: T("When each store's prices were last checked, and which ones changed", "Cuándo se consultaron los precios de cada supermercado y cuáles cambiaron") },
  foods: { method: "GET", path: "/foods", about: T("List foods", "Lista los alimentos") },
  food: { method: "GET", path: "/foods/{id}", about: T("One food, in both languages", "Un alimento, en los dos idiomas") },
  products: { method: "GET", path: "/products", about: T("List products and prices", "Lista productos y precios") },
  product: { method: "GET", path: "/products/{id}", about: T("One product", "Un producto") },
  recipes: { method: "GET", path: "/recipes", about: T("List recipes", "Lista las recetas") },
  recipe: { method: "GET", path: "/recipes/{id}", about: T("One recipe, in both languages", "Una receta, en los dos idiomas") },

  create_household: { method: "POST", path: "/households", about: T("Create a household. Returns its key once", "Crea una familia. Entrega su llave una sola vez"), data: '{"name":"Test","lang":"es","settings":{"monthlyBudget":400000}}' },
  update_household: { method: "PATCH", path: H, about: T("Change name, language, settings or pantry", "Cambia nombre, idioma, ajustes o despensa"), data: '{"settings":{"monthlyBudget":450000}}' },
  new_key: { method: "POST", path: `${H}/key`, about: T("Give a new key and cancel the old one. Online, it opens one more account that manages the family", "Entrega una llave nueva y anula la anterior. En línea, abre una cuenta más que administra la familia") },
  give_plan: { method: "PUT", path: `${H}/subscription`, about: T("Give a household the Family plan without charge, with or without an end", "Da a una familia el plan Familia sin cobro, con o sin fecha de término"), data: '{"until":"2027-06-30"}' },
  reset_access: { method: "POST", path: `${H}/accounts/{account}/reset`, about: T("Online: a link for who lost the password and the recovery code. household lists the accounts", "En línea: un enlace para quien perdió la clave y el código de recuperación. household muestra las cuentas") },
  add_person: { method: "POST", path: `${H}/people`, about: T("Add a member, with their consent", "Agrega un integrante, con su consentimiento"), data: '{"profile":{"name":"Ana","age":38,"sex":"female","weightKg":66,"heightCm":162,"activity":"low"},"consent":{"grantedBy":"Ana"}}' },
  update_person: { method: "PATCH", path: P, about: T("Change a member's details", "Cambia los datos de un integrante"), data: '{"favorites":["lentils","palta"]}' },
  add_labs: { method: "POST", path: `${P}/labs`, about: T("Save confirmed test values", "Guarda valores de exámenes ya confirmados"), data: '[{"test":"hba1c","value":5.4,"date":"2027-01-02","confirmed":true}]' },
  add_log: { method: "POST", path: `${P}/logs`, about: T("Save how they feel or a meal off plan", "Guarda cómo se siente o una comida fuera del plan"), data: '{"kind":"hunger"}' },
  add_weigh_in: { method: "POST", path: `${P}/weigh-ins`, about: T("Save a weight", "Guarda un peso"), data: '{"kg":65.5}' },
  rewards: { method: "GET", path: `${P}/rewards`, about: T("A member's streak, points, goals of the day and stickers", "Racha, puntos, metas del día y stickers de un integrante") },
  mark_meal: { method: "PUT", path: `${P}/meals/{date}/{meal}`, about: T("Tick a meal of the menu as eaten", "Marca una comida del menú como hecha"), data: '{"done":true}' },
  add_reflection: { method: "POST", path: `${P}/reflections`, about: T("Save the reflection of the day, with a mood from 1 to 5", "Guarda la reflexión del día, con un ánimo de 1 a 5"), data: '{"mood":4,"note":"Lunch with my family"}' },
  create_plan: { method: "POST", path: `${H}/plan`, about: T("Build or rebuild the menu", "Arma o rehace el menú") },
  mark_purchase: { method: "PUT", path: `${H}/purchases/{week}/{id}`, about: T("Tick a food as bought, with its actual price", "Marca un alimento como comprado, con su precio real"), data: '{"done":true,"actualPrice":1290}' },
  add_price: { method: "POST", path: `${H}/prices`, about: T("Save a price from a household's receipt", "Guarda un precio de una boleta de la familia"), data: '{"food":"rice","store":"lider","name":"Arroz 1 kg","grams":1000,"price":1290}' },
  set_budget: { method: "PUT", path: `${H}/budget/{month}`, about: T("Budget from a month on, or only for that month with once", "Presupuesto desde un mes, o solo para ese mes con once"), data: '{"amount":750000,"once":true}' },
  add_eating_out: { method: "POST", path: `${H}/eating-out`, about: T("Save what the family spent eating out or ordering", "Guarda lo que gastó la familia al salir a comer o pedir"), data: '{"kind":"out","cost":48000,"place":"Restaurant"}' },
  sync_prices: { method: "POST", path: "/prices/check", about: T("Check the stores' prices now. Takes about ten minutes", "Consulta ahora los precios de los supermercados. Tarda unos diez minutos") },
  save_food: { method: "PUT", path: "/foods/{id}", about: T("Create or change a food", "Crea o cambia un alimento"), data: '{"weeks":2}' },
  save_product: { method: "PUT", path: "/products/{id}", about: T("Create or change a product or its price", "Crea o cambia un producto o su precio"), data: '{"price":1190}' },
  save_recipe: { method: "PUT", path: "/recipes/{id}", about: T("Create or change a recipe, in both languages", "Crea o cambia una receta, en los dos idiomas"), data: '{"minutes":25}' },
  restore_food: { method: "POST", path: "/foods/{id}/restore", about: T("Undo the changes to a food", "Deshace los cambios de un alimento") },
  restore_product: { method: "POST", path: "/products/{id}/restore", about: T("Undo the changes to a product", "Deshace los cambios de un producto") },
  restore_recipe: { method: "POST", path: "/recipes/{id}/restore", about: T("Undo the changes to a recipe", "Deshace los cambios de una receta") },

  delete_household: { method: "DELETE", path: H, about: T("Delete a household and all its data for good", "Borra para siempre una familia y todos sus datos") },
  delete_person: { method: "DELETE", path: P, about: T("Delete a member, their data and the menus that contain them", "Borra un integrante, sus datos y los menús que lo incluyen") },
  remove_log: { method: "DELETE", path: `${P}/logs/{id}`, about: T("Delete one log of a feeling or a meal off plan", "Borra un registro de malestar o de comida fuera del plan") },
  remove_reflection: { method: "DELETE", path: `${P}/reflections/{date}`, about: T("Delete the reflection of a day", "Borra la reflexión de un día") },
  remove_budget: { method: "DELETE", path: `${H}/budget/{month}`, about: T("Undo the budget change of a month", "Deshace el cambio de presupuesto de un mes") },
  remove_eating_out: { method: "DELETE", path: `${H}/eating-out/{id}`, about: T("Delete one expense on eating out", "Borra un gasto de salir a comer") },
  end_plan: { method: "DELETE", path: `${H}/subscription`, about: T("Take a household back to the free plan. No data is deleted", "Devuelve a una familia al plan gratis. No se borran datos") },
  remove_food: { method: "DELETE", path: "/foods/{id}", about: T("Take out a food nobody uses", "Saca un alimento que nadie usa") },
  remove_product: { method: "DELETE", path: "/products/{id}", about: T("Take out a product", "Saca un producto") },
  remove_recipe: { method: "DELETE", path: "/recipes/{id}", about: T("Take out a recipe", "Saca una receta") },
};
export const operationsBy = (kind: "read" | "write" | "delete") => Object.keys(OPERATIONS).filter((k) => { const m = OPERATIONS[k].method; return kind === "read" ? m === "GET" : kind === "delete" ? m === "DELETE" : m !== "GET" && m !== "DELETE"; });
export const paramsOf = (o: Operation) => [...o.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

export type Params = Record<string, string | undefined>;
const BASE = (process.env.NUTRITION_BACKEND ?? "http://127.0.0.1:4600").replace(/\/$/, "");

async function send(method: string, path: string, lang: Lang | "all", data?: unknown): Promise<any> {
  const key = readAdminKey();
  if (!key) throw new TextError(T("There is no admin key yet. Start the backend once with npm run backend, or set NUTRITION_ADMIN_KEY.", "Todavía no hay llave de administración. Levanta el backend una vez con npm run backend, o define NUTRITION_ADMIN_KEY."));
  let r: Response;
  try { r = await fetch(`${BASE}/admin${path}${path.includes("?") ? "&" : "?"}lang=${lang}`, { method, headers: { authorization: `Bearer ${key}`, ...(data !== undefined && { "content-type": "application/json" }) }, body: data === undefined ? undefined : JSON.stringify(data) }); }
  catch { throw new TextError(T(`The backend does not answer at ${BASE}. Start it with npm run backend.`, `El backend no responde en ${BASE}. Levántalo con npm run backend.`)); }
  const x: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new TextError(isText(x.error) ? x.error : T(x.error ?? `HTTP ${r.status}`, x.error ?? `HTTP ${r.status}`));
  return x;
}

/** Accepts a household's or a member's name instead of its id, as long as only one has it. */
async function idOf(kind: "household" | "person", value: string, household?: string): Promise<string> {
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) return value;
  const list: { id: string; name: string }[] = kind === "household" ? await send("GET", "/households", "en") : (await send("GET", `/households/${household}`, "en")).people.map((p: any) => ({ id: p.id, name: p.profile.name }));
  const found = list.filter((x) => x.name.toLowerCase() === value.toLowerCase());
  if (found.length === 1) return found[0].id;
  throw new TextError(found.length ? T(`There are ${found.length} called "${value}". Use the id.`, `Hay ${found.length} con el nombre "${value}". Usa el id.`) : T(`There is nobody or nothing called "${value}" in the backend.`, `No hay nada con el nombre "${value}" en el backend.`));
}

export async function runOperation(name: string, params: Params, lang: Lang | "all", data?: unknown): Promise<any> {
  const o = OPERATIONS[name];
  if (!o) throw new TextError(T(`I do not know the operation "${name}".`, `No conozco la operación "${name}".`));
  const values: Record<string, string> = {};
  for (const k of paramsOf(o)) {
    const v = params[k];
    if (!v) throw new TextError(T(`"${name}" needs --${k}.`, `"${name}" necesita --${k}.`));
    values[k] = k === "household" ? await idOf("household", v) : k === "person" ? await idOf("person", v, values.household) : v;
  }
  if (o.data && data === undefined) throw new TextError(T(`"${name}" needs data, for example ${o.data}`, `"${name}" necesita datos, por ejemplo ${o.data}`));
  const filter = o.method === "GET" ? Object.entries(params).filter(([k, v]) => v && !(k in values)).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&") : "";
  // One entry is shown as it is stored, in both languages, because it is what gets edited.
  const both = ["food", "product", "recipe", "save_food", "save_product", "save_recipe"].includes(name);
  return send(o.method, o.path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(values[k])) + (filter && `?${filter}`), both ? "all" : lang, o.data ? data : undefined);
}

/** Copies a household saved for the CLI (households/<name>.json) into the backend, with its members, tests and logs. */
export async function importHousehold(file: string, grantedBy: string, lang: Lang): Promise<{ id: string; key: string; people: number }> {
  const { people, today: _, pantry, ownPrices, ...settings } = openHousehold(file);
  const made = await send("POST", "/households", lang, { name: file, lang, settings }), base = `/households/${made.id}`;
  try {
    for (const { labs, logs, weighIns, eatenKcal: __, ...profile } of people) {
      const { id } = await send("POST", `${base}/people`, "all", { profile, consent: { grantedBy, isGuardian: profile.age < 16 } });
      const sure = (labs ?? []).filter((x) => x.confirmed); // the backend only keeps confirmed values
      if (sure.length) await send("POST", `${base}/people/${id}/labs`, "all", sure);
      for (const x of logs ?? []) await send("POST", `${base}/people/${id}/logs`, "all", x);
      for (const x of weighIns ?? []) await send("POST", `${base}/people/${id}/weigh-ins`, "all", x);
    }
    for (const { url: _u, capturedAt, ...p } of ownPrices ?? []) await send("POST", `${base}/prices`, "all", { ...p, date: capturedAt.slice(0, 10) });
    if (pantry) await send("PATCH", base, "all", { pantry });
  } catch (e) { await send("DELETE", base, "all"); throw e; } // all or nothing
  return { ...made, people: people.length };
}

/** Lists as a table, everything else as JSON. */
export function show(x: any): string {
  const flat = (v: unknown): string => (v === null || v === undefined ? "-" : typeof v === "object" ? Object.entries(v).map(([k, y]) => `${k} ${y}`).join(", ") : String(v));
  if (!Array.isArray(x) || !x.length || typeof x[0] !== "object") return JSON.stringify(x, null, 2);
  const keys = Object.keys(x[0]);
  return table([keys, ...x.map((r) => keys.map((k) => flat(r[k])))]);
}
