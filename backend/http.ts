/**
 * JSON API. A household uses its own key (`Authorization: Bearer <key>`). The administration uses the admin key and `/admin/...`,
 * where `/admin/households/:id` followed by any household route does the same thing for that household.
 */
import crypto from "node:crypto";
import http from "node:http";
import { promisify } from "node:util";
import zlib from "node:zlib";
import type { ZodType } from "zod";
import type { CatalogKind } from "../engine/catalog.ts";
import { localize, parseLang, T, TextError, type Lang } from "../engine/i18n.ts";
import { issues } from "../tools/schema.ts";
import { AdminInputs, createAdmin, type Admin, type AdminFilter } from "./admin.ts";
import { sendScreen } from "./screens.ts";
import { createPriceSync, SITES, type PriceSync } from "./prices.ts";
import { ApiError, Inputs, type Service } from "./service.ts";

const gzip = promisify(zlib.gzip);

interface Args { household: string; p: string[]; body: any; filter: AdminFilter }
/** `name` is what gets written in the activity log. */
interface Route { name: string; method: string; path: string; run: (s: Service, a: Args, admin: Admin, prices: PriceSync) => unknown; body?: ZodType; status?: number }
const week = (x: string) => { if (!/^[1-4]$/.test(x)) throw new ApiError(404, T("The week goes from 1 to 4.", "La semana va de 1 a 4.")); return +x; };

export const HOUSEHOLD_ROUTES: Route[] = [
  { name: "household", method: "GET", path: "/household", run: (s, a) => s.household(a.household) },
  { name: "update_household", method: "PATCH", path: "/household", run: (s, a) => s.updateHousehold(a.household, a.body), body: Inputs.settings },
  { name: "delete_household", method: "DELETE", path: "/household", run: (s, a) => s.deleteHousehold(a.household) },
  { name: "export", method: "GET", path: "/household/data", run: (s, a) => s.exportData(a.household) },
  { name: "add_person", method: "POST", path: "/people", run: (s, a) => s.createPerson(a.household, a.body), body: Inputs.person, status: 201 },
  { name: "update_person", method: "PATCH", path: "/people/:x", run: (s, a) => s.updatePerson(a.household, a.p[0], a.body), body: Inputs.profile },
  { name: "delete_person", method: "DELETE", path: "/people/:x", run: (s, a) => s.deletePerson(a.household, a.p[0]) },
  { name: "add_labs", method: "POST", path: "/people/:x/labs", run: (s, a) => s.saveLabs(a.household, a.p[0], a.body), body: Inputs.labs, status: 201 },
  { name: "add_log", method: "POST", path: "/people/:x/logs", run: (s, a) => s.log(a.household, a.p[0], a.body), body: Inputs.entry, status: 201 },
  { name: "add_weigh_in", method: "POST", path: "/people/:x/weigh-ins", run: (s, a) => s.weigh(a.household, a.p[0], a.body), body: Inputs.weighIn, status: 201 },
  { name: "remove_log", method: "DELETE", path: "/people/:x/logs/:x", run: (s, a) => s.removeLog(a.household, a.p[0], a.p[1]) },
  { name: "mark_meal", method: "PUT", path: "/people/:x/meals/:x/:x", run: (s, a) => s.markMeal(a.household, a.p[0], a.p[1], a.p[2], a.body), body: Inputs.mealDone },
  { name: "add_reflection", method: "POST", path: "/people/:x/reflections", run: (s, a) => s.reflect(a.household, a.p[0], a.body), body: Inputs.reflection, status: 201 },
  { name: "remove_reflection", method: "DELETE", path: "/people/:x/reflections/:x", run: (s, a) => s.removeReflection(a.household, a.p[0], a.p[1]) },
  { name: "history", method: "GET", path: "/people/:x/history", run: (s, a) => s.history(a.household, a.p[0]) },
  { name: "progress", method: "GET", path: "/people/:x/progress", run: (s, a) => s.progress(a.household, a.p[0], a.filter.period) },
  { name: "rewards", method: "GET", path: "/people/:x/rewards", run: (s, a) => s.rewards(a.household, a.p[0]) },
  { name: "create_plan", method: "POST", path: "/plan", run: (s, a) => s.createPlan(a.household), status: 201 },
  { name: "plan", method: "GET", path: "/plan", run: (s, a) => s.plan(a.household) },
  { name: "today", method: "GET", path: "/today", run: (s, a) => s.todayMeals(a.household) },
  { name: "purchases", method: "GET", path: "/purchases/:x", run: (s, a) => s.purchases(a.household, week(a.p[0])) },
  { name: "mark_purchase", method: "PUT", path: "/purchases/:x/:x", run: (s, a) => s.markPurchase(a.household, week(a.p[0]), a.p[1], a.body), body: Inputs.purchase },
  { name: "spending", method: "GET", path: "/spending", run: (s, a) => s.spending(a.household) },
  { name: "add_price", method: "POST", path: "/prices", run: (s, a) => s.savePrice(a.household, a.body), body: Inputs.price, status: 201 },
  { name: "foods", method: "GET", path: "/foods", run: (s) => s.foods() },
  { name: "budget", method: "GET", path: "/budget", run: (s, a) => s.budget(a.household) },
  { name: "set_budget", method: "PUT", path: "/budget/:x", run: (s, a) => s.setBudget(a.household, a.p[0], a.body), body: Inputs.budget },
  { name: "remove_budget", method: "DELETE", path: "/budget/:x", run: (s, a) => s.removeBudget(a.household, a.p[0]) },
  { name: "add_eating_out", method: "POST", path: "/eating-out", run: (s, a) => s.addEatingOut(a.household, a.body), body: Inputs.eatingOut, status: 201 },
  { name: "remove_eating_out", method: "DELETE", path: "/eating-out/:x", run: (s, a) => s.removeEatingOut(a.household, a.p[0]) },
  { name: "prices", method: "GET", path: "/prices", run: async (_s, _a, _ad, pr) => ({ stores: await pr.status() }) },
];

const kinds: [CatalogKind, string][] = [["food", "foods"], ["product", "products"], ["recipe", "recipes"]];
export const ADMIN_ROUTES: Route[] = [
  { name: "overview", method: "GET", path: "/overview", run: (_s, _a, ad) => ad.overview() },
  { name: "activity", method: "GET", path: "/activity", run: (_s, a, ad) => ad.activity(a.filter) },
  { name: "plans", method: "GET", path: "/plans", run: (_s, _a, ad) => ad.plans() },
  { name: "all_spending", method: "GET", path: "/spending", run: (_s, _a, ad) => ad.spending() },
  { name: "households", method: "GET", path: "/households", run: (_s, _a, ad) => ad.households() },
  { name: "create_household", method: "POST", path: "/households", run: (s, a) => s.createHousehold(a.body), body: Inputs.household, status: 201 },
  { name: "foods", method: "GET", path: "/foods", run: (_s, a, ad) => ad.foods(a.filter) },
  { name: "products", method: "GET", path: "/products", run: (_s, a, ad) => ad.products(a.filter) },
  { name: "recipes", method: "GET", path: "/recipes", run: (_s, a, ad) => ad.recipes(a.filter) },
  ...kinds.flatMap(([kind, path]): Route[] => [
    { name: kind, method: "GET", path: `/${path}/:x`, run: (_s, a, ad) => ad.entry(kind, a.p[0]) },
    { name: `save_${kind}`, method: "PUT", path: `/${path}/:x`, run: (_s, a, ad) => ad.save(kind, a.p[0], a.body), body: AdminInputs[kind] },
    { name: `remove_${kind}`, method: "DELETE", path: `/${path}/:x`, run: (_s, a, ad) => ad.remove(kind, a.p[0]) },
    { name: `restore_${kind}`, method: "POST", path: `/${path}/:x/restore`, run: (_s, a, ad) => ad.restore(kind, a.p[0]) },
  ]),
  { name: "all_prices", method: "GET", path: "/prices", run: async (_s, _a, _ad, pr) => ({ stores: await pr.status(), changes: await pr.changes() }) },
  { name: "sync_prices", method: "POST", path: "/prices/check", status: 202, run: (_s, a, _ad, pr) => {
    if (a.filter.store && !SITES[a.filter.store]) throw new ApiError(400, T("Only jumbo and santaisabel can be checked. Lider's prices come from receipts.", "Solo se pueden consultar jumbo y santaisabel. Los precios de Lider vienen de las boletas."));
    return { started: pr.start(a.filter.store ? [a.filter.store] : undefined) };
  } },
  { name: "new_key", method: "POST", path: "/households/:x/key", run: async (s, a) => { await s.household(a.household); return s.newKey(a.household); } },
];

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw new ApiError(415, T("Send the data as application/json.", "Envía los datos como application/json."));
  const parts: Buffer[] = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > 256 * 1024) throw new ApiError(413, T("That is too much data.", "Son demasiados datos.")); parts.push(p); }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new ApiError(400, T("The data is not valid JSON.", "Los datos no son un JSON válido.")); }
}
function validBody(schema: ZodType, x: unknown) {
  const r = schema.safeParse(x);
  if (!r.success) { const t = issues(r.error); throw new ApiError(400, T(`Check this data: ${t.en}`, `Revisa estos datos: ${t.es}`)); }
  return r.data;
}
function match(routes: Route[], method: string, path: string): { route: Route; p: string[] } {
  let other = false;
  for (const route of routes) {
    const m = new RegExp(`^${route.path.replaceAll(":x", "([^/]+)")}$`).exec(path);
    if (!m) continue;
    if (route.method !== method) { other = true; continue; }
    try { return { route, p: m.slice(1).map(decodeURIComponent) }; } catch { throw new ApiError(400, T("The address is not valid.", "La dirección no es válida.")); }
  }
  throw other ? new ApiError(405, T("That operation does not exist for this address.", "Esa operación no existe para esta dirección.")) : new ApiError(404, T("That address does not exist.", "Esa dirección no existe."));
}
const sameKey = (a: string, b: string) => { const h = (x: string) => crypto.createHash("sha256").update(x).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

/** "all" keeps both languages in every text, for screens that switch without asking again. */
type Wanted = Lang | "all";
const wanted = (url: URL, req: http.IncomingMessage): Wanted | undefined => (url.searchParams.get("lang") === "all" ? "all" : parseLang(url.searchParams.get("lang")) ?? parseLang(req.headers["accept-language"]));

async function handle(s: Service, admin: Admin, prices: PriceSync, { adminKey, closed, checksPrices = true }: HttpOptions, req: http.IncomingMessage, use: (l: Lang) => void): Promise<[number, unknown]> {
  const url = new URL(req.url ?? "/", "http://x"), method = req.method ?? "GET", key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
  if (method === "GET" && url.pathname === "/health") return [200, { ok: true }];
  if (method === "POST" && url.pathname === "/households") {
    if (closed) throw new ApiError(403, T("New households are created by invitation. Ask the administrator for a key.", "Las familias nuevas entran por invitación. Pide una llave a quien administra la app."));
    const r = await s.createHousehold(validBody(Inputs.household, await readBody(req)) as any);
    await admin.record("household", "create_household", r.id, null); return [201, r];
  }
  let actor: "household" | "admin" = "household", household = "", found: ReturnType<typeof match>;
  if (/^\/admin(\/|$)/.test(url.pathname)) {
    actor = "admin";
    if (!adminKey || !key || !sameKey(key, adminKey)) throw new ApiError(401, T("The admin key is missing or not valid.", "Falta la llave de administración o no es válida."));
    const path = url.pathname.slice(6), inside = new RegExp(`^/households/(${UUID})(/.*)?$`, "i").exec(path);
    household = inside?.[1] ?? "";
    if (inside && inside[2] !== "/key") { await s.household(household); found = match(HOUSEHOLD_ROUTES, method, !inside[2] ? "/household" : inside[2] === "/data" ? "/household/data" : inside[2]); }
    else found = match(ADMIN_ROUTES, method, path);
  } else {
    const h = await s.authenticate(key); household = h.id; use(h.lang);
    found = match(HOUSEHOLD_ROUTES, method, url.pathname);
  }
  const { route, p } = found, body = route.body && validBody(route.body, await readBody(req));
  if (route.name === "sync_prices" && !checksPrices) throw new ApiError(409, T("This site cannot check prices. Run the backend on a computer with this database, see docs/deploy.md.", "Este sitio no puede consultar precios. Corre el backend en un computador con esta base de datos, ver docs/deploy.md."));
  const result: any = await route.run(s, { household, p, body, filter: Object.fromEntries(url.searchParams) }, admin, prices);
  if (method !== "GET") await admin.record(actor, route.name, household || result?.id && route.name === "create_household" && result.id || null, p.at(-1) ?? null);
  return [route.status ?? 200, result];
}

export interface HttpOptions { adminKey?: string; screens?: string; /** Only the administration can create households. */ closed?: boolean; prices?: PriceSync; /** False where nothing keeps running after an answer, so a ten minute check would be cut off. */ checksPrices?: boolean }
export const createHttpServer = (s: Service, o: HttpOptions = {}): http.Server => http.createServer(createHandler(s, o));
export function createHandler(s: Service, o: HttpOptions = {}): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> {
  const admin = createAdmin(s.db, s), prices = o.prices ?? createPriceSync(s.db, s);
  return async (req, res) => {
    if (o.screens && sendScreen(o.screens, req, res)) return;
    let status = 500, body: unknown = { error: T("Something failed on the server.", "Algo falló en el servidor.") }, lang: Wanted = "en";
    const asked = (() => { try { return wanted(new URL(req.url ?? "/", "http://x"), req); } catch { return undefined; } })();
    if (asked) lang = asked;
    try { [status, body] = await handle(s, admin, prices, o, req, (l) => { lang = asked ?? l; }); } catch (e) {
      if (e instanceof ApiError) { status = e.status; body = { error: e.text }; }
      else if (e instanceof TextError) { status = 422; body = { error: e.text }; }
      else console.error(req.method, req.url?.split("?")[0], e instanceof Error ? e.message : "unknown error"); // no household data
    }
    if (res.destroyed) return;
    const text = JSON.stringify(lang === "all" ? body : localize(body, lang)), zip = text.length > 2000 && /\bgzip\b/.test(String(req.headers["accept-encoding"])), out = zip ? await gzip(text) : text;
    res.writeHead(status, { ...(zip && { "content-encoding": "gzip" }), "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...(lang !== "all" && { "content-language": lang }), ...(status === 413 && { connection: "close" }) });
    res.end(out);
  };
}
