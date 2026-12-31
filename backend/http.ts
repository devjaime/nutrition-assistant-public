/**
 * JSON API. A household uses its own key (`Authorization: Bearer <key>`). With `accounts` (online),
 * people enter with their own account instead, and privacy.ts decides what each one sees. The administration uses the admin key and
 * `/admin/...`, where `/admin/households/:id` followed by any household route does the same thing for that household.
 */
import crypto from "node:crypto";
import http from "node:http";
import { promisify } from "node:util";
import zlib from "node:zlib";
import type { ZodType } from "zod";
import type { CatalogKind } from "../engine/catalog.ts";
import { localize, parseLang, T, TextError, type Lang } from "../engine/i18n.ts";
import { issues } from "../tools/schema.ts";
import { AccountInputs, createAccounts, SESSION_SECONDS, type Accounts } from "./accounts.ts";
import { AdminInputs, createAdmin, type Admin, type AdminFilter } from "./admin.ts";
import { createGoogle, GOOGLE_MINUTES, openIdentity, packIdentity, type Ask, type Google, type GoogleApp, type Identity } from "./google.ts";
import { createReminders, ReminderInputs, type Reminders } from "./reminders.ts";
import { sendScreen } from "./screens.ts";
import { createPriceSync, SITES, type PriceSync } from "./prices.ts";
import { createPlans, PlanInputs, type Plans } from "./plans.ts";
import { createPrivacy, RULES, type Privacy, type Viewer } from "./privacy.ts";
import { ApiError, hash, Inputs, type Service } from "./service.ts";

const gzip = promisify(zlib.gzip);

interface Args { /** The session that asks, hashed. Only with accounts. */ session?: string; household: string; p: string[]; body: any; filter: AdminFilter }
/** `name` is what gets written in the activity log. */
interface Route { name: string; method: string; path: string; run: (s: Service, a: Args, admin: Admin, prices: PriceSync, reminders: Reminders, accounts: Accounts, plans: Plans) => unknown; body?: ZodType; status?: number }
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
  { name: "subscription", method: "GET", path: "/subscription", run: (_s, a, _ad, _pr, _r, _ac, pl) => pl.of(a.household) },
  { name: "start_trial", method: "POST", path: "/subscription/trial", run: (_s, a, _ad, _pr, _r, _ac, pl) => pl.startTrial(a.household), status: 201 },
  { name: "reminders_key", method: "GET", path: "/reminders/key", run: (_s, _a, _ad, _pr, r) => r.publicKey() },
  { name: "save_reminders", method: "PUT", path: "/people/:x/reminders", run: (_s, a, _ad, _pr, r) => r.save(a.household, a.p[0], a.body, a.session), body: ReminderInputs.device },
  { name: "remove_reminders", method: "POST", path: "/reminders/off", run: (_s, a, _ad, _pr, r) => r.remove(a.household, a.body), body: ReminderInputs.endpoint },
  { name: "test_reminder", method: "POST", path: "/reminders/test", run: (_s, a, _ad, _pr, r) => r.test(a.household, a.body), body: ReminderInputs.endpoint },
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
  { name: "reset_access", method: "POST", path: "/households/:x/accounts/:x/reset", run: (_s, a, _ad, _pr, _r, ac) => ac.resetLink(a.household, a.p[1]) },
  { name: "give_plan", method: "PUT", path: "/households/:x/subscription", run: (_s, a, _ad, _pr, _r, _ac, pl) => pl.give(a.household, a.body), body: PlanInputs.gift },
  { name: "end_plan", method: "DELETE", path: "/households/:x/subscription", run: (_s, a, _ad, _pr, _r, _ac, pl) => pl.end(a.household) },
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

/** `google` lasts while the person is at Google, and `identity` until they use what Google said. Both are sealed. */
type Cookie = "session" | "google" | "identity";
const cookieOf = (req: http.IncomingMessage, name: Cookie = "session") => new RegExp(`(?:^|;\\s*)__Host-${name}=([\\w-]+)`).exec(req.headers.cookie ?? "")?.[1] ?? "";
/** Coming back from Google is a visit from another site, so its cookie has to be Lax. */
const cookie = (value: string, seconds: number, name: Cookie = "session") => `__Host-${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=${name === "google" ? "Lax" : "Strict"}`;
const FEW = GOOGLE_MINUTES * 60;
/** The browser says where a request comes from. One that changes something has to come from this same site. */
function sameSite(req: http.IncomingMessage) {
  const from = req.headers["sec-fetch-site"], origin = req.headers.origin;
  let ok = !from || from === "same-origin";
  if (origin) try { ok &&= new URL(origin).host === req.headers.host; } catch { ok = false; }
  if (!ok) throw new ApiError(403, T("This request came from another site.", "Este pedido vino de otro sitio."));
}

interface AccountRoute { name: string; method: string; path: string; body?: ZodType; status?: number; /** Who can use it: anyone, someone signed in, or who manages the household. */ who: "anyone" | "account" | "owner"; /** Only where anyone can make a household. */ open?: boolean; run: (a: Accounts, v: Viewer, p: string[], body: any, who: Identity | null) => Promise<any> }
/** Only where people have accounts. An answer with `session` opens it: it goes in a cookie that scripts cannot read, never in the body. One with `ask` sends the person to Google. */
export const ACCOUNT_ROUTES: AccountRoute[] = [
  { name: "sign_in", method: "POST", path: "/session", who: "anyone", body: AccountInputs.signIn, run: (a, _v, _p, x) => a.signIn(x) },
  { name: "open_link", method: "POST", path: "/link", who: "anyone", body: AccountInputs.link, run: (a, _v, _p, x) => a.link(x) },
  { name: "join", method: "POST", path: "/accounts", who: "anyone", body: AccountInputs.join, status: 201, run: (a, _v, _p, x, who) => a.join(x, who) },
  { name: "sign_up", method: "POST", path: "/sign-up", who: "anyone", open: true, body: AccountInputs.signUp, status: 201, run: (a, _v, _p, x, who) => a.signUp(x, who) },
  { name: "enter_with_google", method: "POST", path: "/google", who: "anyone", body: AccountInputs.google, run: async (_a, _v, _p, x) => ({ ask: { purpose: "enter", token: x.token } }) },
  { name: "link_google", method: "POST", path: "/account/google", who: "account", body: AccountInputs.confirm, run: async (a, v, _p, x) => { await a.mayLink(v, x); return { ask: { purpose: "link", account: v.account } }; } },
  { name: "confirm_with_google", method: "POST", path: "/account/google/confirm", who: "account", run: async (_a, v) => ({ ask: { purpose: "confirm", account: v.account } }) },
  { name: "unlink_google", method: "POST", path: "/account/google/remove", who: "account", body: AccountInputs.confirm, run: (a, v, _p, x) => a.unlinkGoogle(v, x) },
  { name: "recover", method: "POST", path: "/accounts/recover", who: "anyone", body: AccountInputs.recover, run: (a, _v, _p, x) => a.recover(x) },
  { name: "reset_password", method: "POST", path: "/accounts/reset", who: "anyone", body: AccountInputs.reset, run: (a, _v, _p, x) => a.reset(x) },
  { name: "accounts", method: "GET", path: "/accounts", who: "account", run: (a, v) => a.list(v.household) },
  { name: "change_password", method: "POST", path: "/account/password", who: "account", body: AccountInputs.changePassword, run: (a, v, _p, x, who) => a.changePassword(v, x, who) },
  { name: "new_recovery_code", method: "POST", path: "/account/code", who: "account", body: AccountInputs.confirm, run: (a, v, _p, x, who) => a.newCode(v, x, who) },
  { name: "set_sharing", method: "PUT", path: "/account/sharing", who: "account", body: AccountInputs.sharing, run: (a, v, _p, x) => a.share(v, x) },
  { name: "delete_account", method: "POST", path: "/account/delete", who: "account", body: AccountInputs.confirm, run: (a, v, _p, x, who) => a.remove(v, x, who) },
  { name: "i_am", method: "PUT", path: "/account/person", who: "owner", body: AccountInputs.me, run: (a, v, _p, x) => a.iAm(v, x) },
  { name: "invite", method: "POST", path: "/invitations", who: "owner", body: AccountInputs.invite, status: 201, run: (a, v, _p, x) => a.invite(v, x) },
  { name: "cancel_invitation", method: "DELETE", path: "/invitations/:x", who: "owner", run: (a, v, p) => a.cancelInvitation(v, p[0]) },
  { name: "set_role", method: "PUT", path: "/accounts/:x/role", who: "owner", body: AccountInputs.role, run: (a, v, p, x) => a.setRole(v, p[0], x) },
  { name: "delete_household", method: "POST", path: "/household/delete", who: "owner", body: AccountInputs.confirm, run: (a, v, _p, x, who) => a.removeHousehold(v, x, who) },
];
const accountRoute = (method: string, path: string) => { for (const route of ACCOUNT_ROUTES) { const m = route.method === method && new RegExp(`^${route.path.replaceAll(":x", "([\\w-]+)")}$`).exec(path); if (m) return { route, p: m.slice(1) }; } return undefined; };

type Answer = [number, unknown, Record<string, string | string[]>?];
interface Context { s: Service; admin: Admin; prices: PriceSync; reminders: Reminders; accounts: Accounts; privacy: Privacy; plans: Plans; google?: Google; o: HttpOptions; req: http.IncomingMessage; use: (l: Lang) => void }

/** Requests of people with an account. */
async function handleAccount({ s, admin, prices, reminders, accounts, privacy, plans, google, o, req, use }: Context, method: string, url: URL): Promise<Answer> {
  const token = cookieOf(req), address = () => accounts.limit("address", o.address?.(req) ?? req.socket.remoteAddress ?? "", 40);
  if (method !== "GET") sameSite(req);
  if (url.pathname === "/google/return" && method === "GET" && google) { // whatever happens, the person ends in the app
    const go = (to: string, ...more: string[]): Answer => [302, null, { location: `/#${to}`, "set-cookie": [cookie("", 0, "google"), ...more] }];
    try {
      await address();
      const back = await google.finish(cookieOf(req, "google"), url.searchParams);
      if (!back) return go("google=again");
      const r = await accounts.google(back.ask, back, !!o.signUp);
      await admin.record("household", `google_${back.ask.purpose}`, null, null, back.ask.account ?? null);
      return go(r.to, ...(r.session ? [cookie(r.session, SESSION_SECONDS)] : []), ...(r.identity ? [cookie(packIdentity(s.db.vault, r.identity), FEW, "identity")] : []));
    } catch (e) { if (!(e instanceof ApiError)) console.error("Google sign in:", e instanceof Error ? e.name : "unknown error"); return go("google=failed"); }
  }
  const who = await accounts.authenticate(token);
  if (who) use(who.lang);
  if (url.pathname === "/session" && method === "GET") {
    const i = openIdentity(s.db.vault, cookieOf(req, "identity"));
    return [200, { accounts: true, me: who && (await accounts.me(who)), signUp: !!o.signUp, google: !!google, contact: o.contact ?? null, identity: i && { email: i.email ?? null, confirmed: !!who && i.account === who.account } }];
  }
  if (url.pathname === "/session" && method === "DELETE") { await accounts.signOut(token); return [200, { ok: true }, { "set-cookie": [cookie("", 0), cookie("", 0, "identity")] }]; }
  const found = accountRoute(method, url.pathname);
  if (found) {
    const { route, p } = found;
    if (route.who === "anyone") await address();
    else if (!who) throw signedOut();
    else if (route.who === "owner" && who.role !== "owner") throw new ApiError(403, T("Only who manages the family can do this.", "Solo quien administra la familia puede hacer esto."));
    if (route.open && !o.signUp) throw new ApiError(403, T("New families enter by invitation for now.", "Por ahora, las familias nuevas entran por invitación."));
    const { session, ask, ...r } = await route.run(accounts, who!, p, route.body && validBody(route.body, await readBody(req)), openIdentity(s.db.vault, cookieOf(req, "identity")));
    if (ask) {
      if (!google) throw new ApiError(404, T("Google is not available here.", "Aquí no se puede entrar con Google."));
      const { url: to, flow } = google.start({ ...(ask as Ask), ...(who && ask.account && { session: hash(token) }) }, who?.lang ?? parseLang(req.headers["accept-language"]) ?? "es");
      return [200, { url: to }, { "set-cookie": cookie(flow, FEW, "google") }];
    }
    if (method !== "GET" && route.name !== "open_link") await admin.record("household", route.name, who?.household ?? r.household ?? null, p.at(-1) ?? null, route.name === "delete_account" ? null : who?.account ?? null);
    return [route.status ?? 200, r, session ? { "set-cookie": [cookie(session, SESSION_SECONDS), cookie("", 0, "identity")] } : /^delete_/.test(route.name) ? { "set-cookie": [cookie("", 0), cookie("", 0, "identity")] } : undefined];
  }
  if (!who) throw signedOut();
  const { route, p } = match(HOUSEHOLD_ROUTES, method, url.pathname);
  await privacy.check(who, route.name, p[0]);
  const body = route.body && validBody(route.body, await readBody(req)), filter = Object.fromEntries(url.searchParams);
  await plans.check(who.household, route.name, p, body, filter);
  const result = await route.run(s, { household: who.household, session: hash(token), p, body, filter }, admin, prices, reminders, accounts, plans);
  if (method !== "GET") await admin.record("household", route.name, who.household, p.at(-1) ?? null, who.account);
  return [route.status ?? 200, await plans.filter(who.household, route.name, await privacy.filter(who, route.name, result))];
}
const signedOut = () => new ApiError(401, T("Sign in to continue.", "Entra con tu cuenta para seguir."));

/** Online, the administration manages households without reading anyone's health data. */
function forAdmin(name: string, r: any) {
  const rule = RULES[name]?.admin ?? "no";
  if (rule === "no") throw new ApiError(403, T("Online, the administration does not see health data. The family sees it with their accounts.", "En línea, la administración no ve datos de salud. La familia los ve con sus cuentas."));
  if (name === "household") return { id: r.id, name: r.name, lang: r.lang, createdAt: r.createdAt, today: r.today, budget: r.budget, people: r.people.map((p: any) => ({ id: p.id, profile: { name: p.profile.name } })), accounts: r.accounts };
  return rule === "done" ? { ok: true, ...(r?.id && { id: r.id }), ...(r?.startsOn && { startsOn: r.startsOn }) } : r;
}

async function handle(c: Context): Promise<Answer> {
  const { s, admin, prices, reminders, accounts, plans, o: { adminKey, closed, checksPrices = true, accounts: withAccounts }, req, use } = c;
  const url = new URL(req.url ?? "/", "http://x"), method = req.method ?? "GET", key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
  if (method === "GET" && url.pathname === "/health") return [200, { ok: true }];
  if (method === "POST" && url.pathname === "/households") {
    if (closed) throw new ApiError(403, T("New households are created by invitation. Ask the administrator for a key.", "Las familias nuevas entran por invitación. Pide una llave a quien administra la app."));
    const r = await s.createHousehold(validBody(Inputs.household, await readBody(req)) as any);
    await admin.record("household", "create_household", r.id, null); return [201, r];
  }
  if (withAccounts && !/^\/admin(\/|$)/.test(url.pathname)) return handleAccount(c, method, url);
  if (method === "GET" && url.pathname === "/session") return [200, { accounts: false, me: null }];
  let actor: "household" | "admin" = "household", household = "", found: ReturnType<typeof match>;
  if (/^\/admin(\/|$)/.test(url.pathname)) {
    actor = "admin";
    if (!adminKey || !key || !sameKey(key, adminKey)) throw new ApiError(401, T("The admin key is missing or not valid.", "Falta la llave de administración o no es válida."));
    const path = url.pathname.slice(6), inside = new RegExp(`^/households/(${UUID})(/.*)?$`, "i").exec(path);
    household = inside?.[1] ?? "";
    const plan = inside?.[2] === "/subscription" && method !== "GET"; // only the administration gives or ends a plan
    if (inside && !plan && inside[2] !== "/key" && !/^\/accounts\//.test(inside[2] ?? "")) { await s.household(household); found = match(HOUSEHOLD_ROUTES, method, !inside[2] ? "/household" : inside[2] === "/data" ? "/household/data" : inside[2]); }
    else found = match(ADMIN_ROUTES, method, path);
  } else {
    const h = await s.authenticate(key); household = h.id; use(h.lang);
    found = match(HOUSEHOLD_ROUTES, method, url.pathname);
  }
  const { route, p } = found, body = route.body && validBody(route.body, await readBody(req));
  if (route.name === "sync_prices" && !checksPrices) throw new ApiError(409, T("This site cannot check prices. Run the backend on a computer with this database, see docs/deploy.md.", "Este sitio no puede consultar precios. Corre el backend en un computador con esta base de datos, ver docs/deploy.md."));
  if (withAccounts && household && RULES[route.name]?.admin === "no") forAdmin(route.name, null);
  const filter = Object.fromEntries(url.searchParams);
  if (actor === "household") await plans.check(household, route.name, p, body, filter);
  let result: any = await route.run(s, { household, p, body, filter }, admin, prices, reminders, accounts, plans);
  if (actor === "household") result = await plans.filter(household, route.name, result);
  if (method !== "GET") await admin.record(actor, route.name, household || result?.id && route.name === "create_household" && result.id || null, p.at(-1) ?? null);
  if (withAccounts && household && HOUSEHOLD_ROUTES.includes(route)) result = forAdmin(route.name, route.name === "household" ? { ...result, accounts: (await accounts.list(household)).accounts } : result);
  return [route.status ?? 200, result];
}

export interface HttpOptions { /** The free plan has limits, see plans.ts. Without this, every household has everything. */ plans?: boolean; /** People enter with their own account, and the household's key only opens the first one. */ accounts?: boolean; /** Anyone can make a household and its first account, without a link. */ signUp?: boolean; /** To enter with Google too. */ google?: GoogleApp; /** Who to write to about privacy. */ contact?: string; /** Where a request comes from, to limit attempts. */ address?: (req: http.IncomingMessage) => string | undefined; adminKey?: string; screens?: string; /** Only the administration can create households. */ closed?: boolean; prices?: PriceSync; /** False where nothing keeps running after an answer, so a ten minute check would be cut off. */ checksPrices?: boolean; reminders?: Reminders }
export const createHttpServer = (s: Service, o: HttpOptions = {}): http.Server => http.createServer(createHandler(s, o));
export function createHandler(s: Service, o: HttpOptions = {}): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> {
  const admin = createAdmin(s.db, s), prices = o.prices ?? createPriceSync(s.db, s), reminders = o.reminders ?? createReminders(s, { accounts: o.accounts }), accounts = createAccounts(s.db, s), privacy = createPrivacy(s.db, s), plans = createPlans(s.db, s, o.plans), google = o.google && createGoogle(s.db.vault, o.google);
  return async (req, res) => {
    if (o.screens && sendScreen(o.screens, req, res)) return;
    let status = 500, body: unknown = { error: T("Something failed on the server.", "Algo falló en el servidor.") }, lang: Wanted = "en", more: Record<string, string | string[]> | undefined;
    const asked = (() => { try { return wanted(new URL(req.url ?? "/", "http://x"), req); } catch { return undefined; } })();
    if (asked) lang = asked;
    try { [status, body, more] = await handle({ s, admin, prices, reminders, accounts, privacy, plans, google, o, req, use: (l) => { lang = asked ?? l; } }); } catch (e) {
      if (e instanceof ApiError) { status = e.status; body = { error: e.text }; }
      else if (e instanceof TextError) { status = 422; body = { error: e.text }; }
      else console.error(req.method, req.url?.split("?")[0], e instanceof Error ? e.message : "unknown error"); // no household data
    }
    if (res.destroyed) return;
    const text = JSON.stringify(lang === "all" ? body : localize(body, lang)), zip = text.length > 2000 && /\bgzip\b/.test(String(req.headers["accept-encoding"])), out = zip ? await gzip(text) : text;
    res.writeHead(status, { ...more, ...(zip && { "content-encoding": "gzip" }), "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...(lang !== "all" && { "content-language": lang }), ...(status === 413 && { connection: "close" }) });
    res.end(out);
  };
}
