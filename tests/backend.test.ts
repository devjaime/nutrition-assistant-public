/** Runs on PGlite and, if TEST_DATABASE_URL is set, also on a real Postgres (use an empty database). */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, test, before, after } from "node:test";
import { openDb, type Db } from "../backend/db.ts";
import { createHttpServer } from "../backend/http.ts";
import { sendScreen } from "../backend/screens.ts";
import { createService } from "../backend/service.ts";
import { audit } from "../tools/audit.ts";
import { catalog } from "../tools/households.ts";

const ana = { name: "Ana", age: 38, sex: "female", weightKg: 66, heightCm: 162, activity: "low" }, luis = { name: "Luis", age: 40, sex: "male", weightKg: 95, heightCm: 174, activity: "moderate", targetWeightKg: 80 };
const eva = { name: "Eva", age: 8, sex: "female", weightKg: 27, heightCm: 128, activity: "moderate" };
const bases: [string, () => Promise<Db>][] = [["PGlite", () => openDb({})]];
if (process.env.TEST_DATABASE_URL) bases.push(["Postgres", () => openDb({ url: process.env.TEST_DATABASE_URL, key: Buffer.alloc(32, 7) })]);

for (const [name, open] of bases) describe(name, () => {
  let db: Db, server: ReturnType<typeof createHttpServer>, base = "", today = "2027-01-15";
  before(async () => {
    db = await open(); server = createHttpServer(createService(db, { today: () => today, steps: 12000 }), { adminKey: "admin-key" });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(async () => { server.closeAllConnections(); server.close(); await db.close(); });
  const call = async (key: string, method: string, path: string, payload?: unknown) => {
    const r = await fetch(base + path, { method, headers: { "accept-language": "en", ...(key && { authorization: `Bearer ${key}` }), ...(payload !== undefined && { "content-type": "application/json" }) }, body: payload === undefined ? undefined : JSON.stringify(payload) });
    return { status: r.status, x: (await r.json()) as any };
  };
  const household = async (monthlyBudget = 300000) => (await call("", "POST", "/households", { name: "Trial", settings: { monthlyBudget } })).x.key as string;
  const person = async (k: string, profile: object, c: object = { grantedBy: "Ana", isGuardian: true }) => call(k, "POST", "/people", { profile, consent: c });

  test("no key or a false one does not get in", async () => {
    for (const k of ["", "false"]) assert.equal((await call(k, "GET", "/household")).status, 401);
    assert.equal((await call("", "GET", "/health")).status, 200);
  });

  test("a household neither sees nor touches another", async () => {
    const a = await household(), b = await household(), id = (await person(a, ana)).x.id;
    for (const [m, r, c] of [["PATCH", `/people/${id}`, { age: 20 }], ["DELETE", `/people/${id}`], ["POST", `/people/${id}/weigh-ins`, { kg: 50 }], ["POST", `/people/${id}/logs`, { kind: "hunger" }], ["POST", `/people/${id}/labs`, [{ test: "ldl", value: 90, date: "2027-01-01", confirmed: true }]]] as const) assert.equal((await call(b, m, r, c)).status, 404, `${m} ${r}`);
    assert.equal((await call(b, "GET", "/household")).x.people.length, 0);
    assert.equal((await call(a, "GET", "/household")).x.people[0].profile.age, 38);
  });

  test("consent, minors and impossible data", async () => {
    const k = await household();
    assert.equal((await call(k, "POST", "/people", { profile: ana })).status, 400);
    assert.match((await person(k, eva, { grantedBy: "Eva" })).x.error, /guardian/);
    assert.equal((await person(k, eva)).status, 201);
    assert.equal((await person(k, eva)).status, 409);
    assert.match((await person(k, { ...ana, heightCm: 1.6 })).x.error, /height/);
    assert.match((await person(k, { ...ana, weight: 60 })).x.error, /weight/);
    const id = (await call(k, "GET", "/household")).x.people[0].id;
    assert.equal((await call(k, "POST", `/people/${id}/weigh-ins`, { kg: 28, date: "2027-02-01" })).status, 400);
    assert.equal((await call(k, "GET", "/people/not-an-id")).status, 405);
    assert.equal((await call(k, "PATCH", "/people/not-an-id", {})).status, 404);
  });

  test("labs: only confirmed and possible ones, and they change the goals", async () => {
    const k = await household(), id = (await person(k, luis)).x.id, e = (value: number, confirmed = true) => call(k, "POST", `/people/${id}/labs`, [{ test: "hba1c", value, date: "2027-01-02", confirmed }]);
    assert.equal((await e(6, false)).status, 400);
    assert.equal((await e(61)).status, 400);
    assert.deepEqual((await e(6.1)).x.goals.guidelines, ["prediabetes"]);
    assert.equal((await e(7)).x.goals.hasMenu, false, "correcting the value for the same date replaces it");
  });

  test("menu, purchases, spending and rebuilding mid-month", async () => {
    today = "2027-01-15";
    const k = await household(420000), a = (await person(k, { ...ana, allergies: ["egg"] })).x.id; await person(k, luis, { grantedBy: "Luis" });
    assert.equal((await call(k, "GET", "/today")).status, 404);
    const p1 = await call(k, "POST", "/plan");
    assert.equal(p1.status, 201);
    assert.equal((await call(k, "GET", "/today")).x.day, 1);
    const list = (await call(k, "GET", "/purchases/1")).x;
    for (const l of list.lines) assert.equal((await call(k, "PUT", `/purchases/1/${l.food}`, { done: true, ...(l.food === "rice" && { actualPrice: l.cost + 100 }) })).status, 200);
    assert.equal((await call(k, "PUT", "/purchases/1/gold", { done: true })).status, 404);
    const spending = (await call(k, "GET", "/spending")).x;
    assert.equal(spending.estimated, list.total); assert.equal(spending.difference, list.lines.some((l: any) => l.food === "rice") ? 100 : 0);

    today = "2027-01-19";
    assert.equal((await call(k, "GET", "/today")).x.day, 5);
    const home = (await call(k, "GET", "/household")).x.atHome;
    assert.ok(Object.keys(home).length > 3);
    const r = (await call(k, "POST", `/people/${a}/logs`, { kind: "hunger" })).x;
    assert.equal(r.urgent, false);
    const p2 = (await call(k, "POST", "/plan")).x;
    assert.equal(p2.usedFromHome, Object.keys(home).length);
    assert.ok(p2.plan.purchases[0].total < p1.x.plan.purchases[0].total, "the first purchase goes down because there is already food at home");
    assert.equal((await call(k, "GET", "/today")).x.day, 1);
    const all = (await call(k, "GET", "/household/data")).x;
    assert.equal(all.plans.length, 2); assert.equal(all.plans[0].endsOn, "2027-01-19");
    for (const x of all.plans) assert.deepEqual(audit(catalog, x.input, x.plan), []);

    // Deleting a person deletes their data everywhere, and keeps the pantry.
    assert.equal((await call(k, "DELETE", `/people/${a}`)).status, 200);
    const after = JSON.stringify((await call(k, "GET", "/household/data")).x);
    assert.ok(!after.includes('"Ana"')); assert.equal((await db.q("select 1 from logs where person_id = $1", [a])).length, 0);
    assert.equal((await call(k, "GET", "/plan")).status, 404);
    assert.ok(Object.keys((await call(k, "GET", "/household")).x.atHome).length > 0);
  });

  test("two menu requests at once do not clash", async () => {
    const k = await household(); await person(k, ana);
    const r = await Promise.all([call(k, "POST", "/plan"), call(k, "POST", "/plan"), call(k, "GET", "/health")]);
    assert.deepEqual([r[0].status, r[1].status].sort(), [201, 409]); assert.equal(r[2].status, 200);
    assert.equal((await db.q("select count(*)::int as n from plans p join households f on f.id = p.household_id where p.ends_on is null and f.id = (select household_id from plans where id = $1)", [(r[0].x.id ?? r[1].x.id)]))[0].n, 1);
  });

  test("red flag symptoms, scale and receipt price", async () => {
    today = "2027-01-15";
    const k = await household(), id = (await person(k, luis)).x.id;
    await call(k, "POST", "/prices", { food: "rice", store: "lider", name: "Arroz 1 kg", grams: 1000, price: 300 });
    assert.equal((await call(k, "POST", "/prices", { food: "gold", store: "lider", name: "x", grams: 1, price: 1 })).status, 400);
    const p = (await call(k, "POST", "/plan")).x.plan;
    assert.ok(p.purchases.flatMap((c: any) => c.lines).filter((l: any) => l.food === "rice").every((l: any) => l.store === "lider"));
    let m: any;
    for (const [d, kg] of [[18, 94.9], [22, 95.1], [26, 95], [30, 95], [31, 95.1]]) { today = `2027-01-${d}`; m = (await call(k, "POST", `/people/${id}/weigh-ins`, { kg })).x.goals; }
    assert.equal(m.adjustedByProgress, true); assert.ok(m.expenditureKcal < p.goals[0].expenditureKcal, "if they do not lose weight, they spend less than the formula says");
    const r = (await call(k, "POST", `/people/${id}/logs`, { kind: "dizziness", redFlags: ["fainting"] })).x;
    assert.ok(r.urgent && !r.shouldRebuild && r.messages[0].includes("131"));
  });

  test("meals, reflections, history and progress", async () => {
    today = "2027-01-15";
    const k = await household(420000), id = (await person(k, ana)).x.id, other = await household(), P = `/people/${id}`;
    await call(k, "POST", "/plan"); assert.equal((await call(k, "GET", "/household")).x.menuOutdated, false);
    const meal = (date: string, m: string, done = true, key = k) => call(key, "PUT", `${P}/meals/${date}/${m}`, { done });
    for (const m of ["breakfast", "lunch", "lunch", "dinner"]) assert.equal((await meal(today, m)).status, 200);
    await meal(today, "dinner", false);
    assert.deepEqual((await call(k, "GET", "/plan")).x.mealsDone.map((m: any) => m.meal).sort(), ["breakfast", "lunch"], "ticking twice counts once, and it can be unticked");
    assert.equal((await meal("2027-01-16", "lunch")).status, 400, "not in the future"); assert.equal((await meal(today, "brunch")).status, 400);
    for (const mood of [2, 5]) assert.equal((await call(k, "POST", `${P}/reflections`, { mood, note: "Lunch with my family" })).status, 201);
    assert.equal((await call(k, "POST", `${P}/reflections`, { mood: 6 })).status, 400);
    await call(k, "POST", `${P}/logs`, { kind: "off_plan", approxKcal: 250 });
    const h = (await call(k, "GET", `${P}/history`)).x;
    assert.deepEqual([h.meals.length, h.reflections.map((r: any) => r.mood), h.logs.length], [2, [5], 1], "one reflection a day");
    const p = (await call(k, "GET", `${P}/progress?period=month`)).x;
    assert.deepEqual([p.period, p.mealsDone, p.mealsPlanned, p.offPlan, p.averageMood, p.streak], ["month", 2, 4, 1, 5, 1]);
    const r = (await call(k, "GET", `${P}/rewards`)).x; // two meals and one off plan, a pause, and at least two goals
    assert.ok(r.available && r.points >= 50); assert.deepEqual([r.streak, r.goals.length, r.stickers[0].earnedOn, r.stickers[0].name], [1, 3, today, "First plate"]);
    await call(k, "PATCH", P, { conditions: ["eating_disorder"] }); assert.equal((await call(k, "GET", `${P}/rewards`)).x.available, false); await call(k, "PATCH", P, { conditions: [] });
    assert.equal((await call(k, "GET", `${P}/progress?period=century`)).status, 400);
    const child = (await person(k, eva)).x.id; await call(k, "POST", `/people/${child}/weigh-ins`, { kg: 27.5 });
    assert.equal((await call(k, "GET", `/people/${child}/progress`)).x.weight, null, "a child's progress never talks about weight");
    assert.equal((await call(k, "GET", "/household")).x.menuOutdated, true, "someone new is not in the menu");

    const log = `${P}/logs/${h.logs[0].id}`;
    for (const [m, r, c] of [["PUT", `${P}/meals/${today}/snack`, { done: true }], ["POST", `${P}/reflections`, { mood: 3 }], ["GET", `${P}/history`], ["GET", `${P}/rewards`], ["GET", `${P}/progress`], ["DELETE", log], ["DELETE", `${P}/reflections/${today}`]] as const) assert.equal((await call(other, m, r, c)).status, 404, `${m} ${r}`);
    assert.equal((await call(k, "DELETE", log)).status, 200); assert.equal((await call(k, "DELETE", log)).status, 404);
    assert.equal((await call(k, "DELETE", `${P}/reflections/${today}`)).status, 200);
    await call(k, "POST", `${P}/reflections`, { mood: 4 });
    assert.ok(JSON.stringify((await call(k, "GET", "/household/data")).x).includes('"mood"'));
    await call(k, "DELETE", P);
    for (const t of ["meals_done", "reflections", "logs"]) assert.equal((await db.q(`select 1 from ${t} where person_id = $1`, [id])).length, 0, t);
  });

  test("answers in the household's language, or in the one asked for", async () => {
    today = "2027-01-15";
    const k = await household(); await person(k, ana); await call(k, "PATCH", "/household", { lang: "es" });
    const get = async (path: string, headers = {}) => { const r = await fetch(base + path, { headers: { authorization: `Bearer ${k}`, "accept-language": "*", ...headers } }); return { lang: r.headers.get("content-language"), x: (await r.json()) as any }; };
    assert.match((await get("/plan")).x.error, /Todavía no hay un menú/);
    assert.match((await get("/plan?lang=en")).x.error, /There is no menu yet/);
    assert.equal((await call(k, "POST", "/plan")).status, 201);
    const es = await get("/today"), en = await get("/today?lang=en"), all = await get("/today?lang=all"), name = (r: any) => r.x.meals[0].perPerson[0].dish.name;
    assert.deepEqual([es.lang, en.lang], ["es", "en"]); assert.deepEqual(name(all), { en: name(en), es: name(es) }); assert.notEqual(name(en), name(es));
    assert.equal((await get("/foods", { "accept-language": "en-US,en;q=0.9" })).x.find((f: any) => f.id === "rice").name, "Rice");
  });

  test("administration: its own key, any household, and the catalog", async () => {
    today = "2027-01-15";
    const k = await household(300000), id = (await call(k, "GET", "/household")).x.id, A = "admin-key", H = `/admin/households/${id}`;
    for (const bad of ["", "x", k]) assert.equal((await call(bad, "GET", "/admin/overview")).status, 401);
    assert.equal((await call(A, "GET", "/household")).status, 401, "the admin key is not a household key");
    assert.equal((await call(A, "GET", "/admin/households/00000000-0000-0000-0000-000000000000")).status, 404);
    const pid = (await call(A, "POST", `${H}/people`, { profile: ana, consent: { grantedBy: "Ana" } })).x.id;
    assert.equal((await call(A, "PATCH", `${H}/people/${pid}`, { age: 39 })).status, 200);
    assert.equal((await call(k, "GET", "/household")).x.people[0].profile.age, 39);

    // A dish taken out and a new price reach the next menu.
    assert.equal((await call(A, "DELETE", "/admin/foods/rice")).status, 409);
    const rice = (await call(A, "GET", "/admin/products?food=rice")).x;
    for (const p of rice) assert.equal((await call(A, "PUT", `/admin/products/${p.id}`, { price: 5 })).status, 200);
    for (const r of (await call(A, "GET", "/admin/recipes?food=lentils")).x) assert.equal((await call(A, "DELETE", `/admin/recipes/${r.id}`)).status, 200);
    const plan = (await call(A, "POST", `${H}/plan`)).x.plan;
    const lines = plan.purchases.flatMap((c: any) => c.lines);
    assert.ok(!lines.some((l: any) => l.food === "lentils") && lines.filter((l: any) => l.food === "rice").every((l: any) => l.cost < 100));
    await call(A, "PUT", `${H}/purchases/1/${plan.purchases[0].lines[0].food}`, { done: true, actualPrice: 777 });
    const o = (await call(A, "GET", "/admin/overview")).x;
    assert.ok(o.currentPlans >= 1 && o.catalogChanges > rice.length && o.spending.some((x: any) => x.householdId === id && x.actual === 777));
    assert.equal((await call(A, "GET", "/admin/households")).x.find((x: any) => x.id === id).plan.day, 1);
    assert.ok(!JSON.stringify((await call(A, "GET", "/admin/activity")).x).includes("Ana"), "the activity log keeps no names of people");
    await db.q("delete from catalog_changes");

    const key = (await call(A, "POST", `${H}/key`)).x.key;
    assert.equal((await call(k, "GET", "/household")).status, 401); assert.equal((await call(key, "GET", "/household")).status, 200);
    assert.equal((await call(A, "DELETE", H)).status, 200);
    assert.equal((await call(key, "GET", "/household")).status, 401);
  });

  test("deleting the household leaves nothing", async () => {
    const k = await household(); const id = (await person(k, ana)).x.id;
    assert.equal((await call(k, "DELETE", "/household")).status, 200);
    assert.equal((await call(k, "GET", "/household")).status, 401);
    assert.equal((await db.q("select 1 from people where id = $1", [id])).length + (await db.q("select 1 from weigh_ins where person_id = $1", [id])).length, 0);
  });

  test("malformed requests", async () => {
    const k = await household(), h = { authorization: `Bearer ${k}` };
    assert.equal((await fetch(base + "/household", { method: "PATCH", headers: h, body: "{}" })).status, 415);
    assert.equal((await fetch(base + "/household", { method: "PATCH", headers: { ...h, "content-type": "application/json" }, body: "{" })).status, 400);
    assert.equal((await fetch(base + "/household", { method: "PATCH", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ name: "x".repeat(300000) }) })).status, 413);
    assert.equal((await call(k, "GET", "/purchases/9")).status, 404);
    assert.equal((await call(k, "PATCH", "/household", { settings: { monthlyBudget: 1, x: 1 } })).status, 400);
    assert.equal((await call(k, "PATCH", "/household", { pantry: { rice: 1000 } })).status, 200);
    assert.deepEqual((await call(k, "GET", "/household")).x.atHome, { rice: 1000 });
  });
});

test("screens: only built files, nothing from other sites, and the API keeps answering", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "screens-")), db = await openDb({}); fs.writeFileSync(path.join(folder, "app.js"), "1"); fs.writeFileSync(path.join(folder, "secret"), "x");
  const server = createHttpServer(createService(db), { screens: folder }); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as AddressInfo).port, get = (p: string) => new Promise<http.IncomingMessage>((ok) => http.get({ host: "127.0.0.1", port, path: p }, (r) => { r.resume(); ok(r); }));
  try {
    assert.equal((await get("/")).statusCode, 503, "says that the screens are not built"); fs.writeFileSync(path.join(folder, "index.html"), "<!doctype html>");
    const r = await get("/?x=1"); assert.equal(r.statusCode, 200); assert.match(String(r.headers["content-security-policy"]), /default-src 'none'.*connect-src 'self'/);
    assert.equal((await get("/app.js")).headers["content-type"], "text/javascript; charset=utf-8");
    for (const p of ["/../package.json", "/%2e%2e/package.json", "/secret", "/.env", "//etc/passwd", "/nothing.js"]) assert.notEqual((await get(p)).statusCode, 200, p);
    assert.equal((await get("/health")).statusCode, 200); assert.equal((await get("/household")).statusCode, 401);
    assert.equal(sendScreen(folder, { method: "POST", url: "/" } as http.IncomingMessage, {} as http.ServerResponse), false);
  } finally { server.closeAllConnections(); server.close(); await db.close(); fs.rmSync(folder, { recursive: true }); }
});

test("the local database keeps the data after a restart", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "db-")), dir = path.join(folder, "db");
  try {
    let db = await openDb({ folder: dir }); const { key } = await createService(db).createHousehold({ name: "Home", settings: { monthlyBudget: 1000 } }); await db.close();
    db = await openDb({ folder: dir }); const s = createService(db); assert.equal((await s.household((await s.authenticate(key)).id)).name, "Home"); await db.close();
  } finally { fs.rmSync(folder, { recursive: true }); }
});
