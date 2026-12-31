/** The free plan's limits, the trial and the gift, both with accounts and with the household key. */
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { openDb, type Db } from "../backend/db.ts";
import { createHttpServer } from "../backend/http.ts";
import { createService } from "../backend/service.ts";

const ADMIN = "a".repeat(32), adult = (name: string) => ({ name, age: 40, sex: "female", weightKg: 66, heightCm: 162, activity: "low" });
let db: Db, today = "2027-01-15"; const servers: ReturnType<typeof createHttpServer>[] = [];
/** With the plans on, off, and with accounts, over the same database. */
let on = "", off = "", online = "";
before(async () => {
  db = await openDb({}); const s = createService(db, { today: () => today, steps: 4000 });
  const listen = async (o: object) => { const server = createHttpServer(s, { adminKey: ADMIN, ...o }); servers.push(server); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); return `http://127.0.0.1:${(server.address() as AddressInfo).port}`; };
  on = await listen({ plans: true }); off = await listen({}); online = await listen({ plans: true, accounts: true, closed: true });
});
after(async () => { for (const x of servers) { x.closeAllConnections(); x.close(); } await db.close(); });
const call = async (base: string, key: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(base + path, { method, headers: { "accept-language": "en", ...(key && (base === online && !path.startsWith("/admin") ? { cookie: `__Host-session=${key}` } : { authorization: `Bearer ${key}` })), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, x: (await r.json()) as any, session: /__Host-session=([\w-]+)/.exec(r.headers.get("set-cookie") ?? "")?.[1] ?? "" };
};
const add = (base: string, k: string, name: string) => call(base, k, "POST", "/people", { profile: adult(name), consent: { grantedBy: name } });
const create = async (settings: object = {}) => (await call(on, "", "POST", "/households", { name: "Trial", settings: { monthlyBudget: 400000, ...settings } })).x as { id: string; key: string };

test("the free plan has its limits, the trial lifts them and its end deletes nothing", async () => {
  today = "2027-01-15"; const { key: k } = await create();
  const say = async (status: number, method: string, path: string, body?: unknown) => { const r = await call(on, k, method, path, body); assert.equal(r.status, status, `${method} ${path} ${JSON.stringify(r.x).slice(0, 200)}`); return r.x; };
  let sub = (await say(200, "GET", "/household")).subscription; assert.deepEqual([sub.plan, sub.kind, sub.trialAvailable, sub.limits.people], ["free", null, true, 2]);
  assert.equal((await add(on, k, "Ana")).status, 201); assert.equal((await add(on, k, "Berta")).status, 201); assert.equal((await add(on, k, "Carla")).status, 402);
  await say(402, "PATCH", "/household", { settings: { stores: ["jumbo", "santaisabel"] } });

  const made = await say(201, "POST", "/plan"); assert.deepEqual(made.plan.days.map((d: any) => d.meals.length > 0).slice(0, 5), [true, true, true, false, false]);
  const v = await say(200, "GET", "/plan"); assert.equal(v.plan.days.length, 28, "the days keep their place");
  assert.equal(new Set(v.plan.purchases.flatMap((x: any) => x.lines.map((l: any) => l.store))).size, 1); assert.deepEqual(v.plan.byStore, []); assert.ok(v.plan.purchases[0].lines.length && !v.plan.purchases[1].lines.length);
  await say(200, "GET", "/purchases/1"); await say(402, "GET", "/purchases/2"); await say(402, "GET", "/spending");
  assert.ok((await say(200, "GET", "/budget")).months.every((m: any) => m.spent === null));
  const [ana] = (await say(200, "GET", "/household")).people; await say(200, "GET", `/people/${ana.id}/progress?period=week`); await say(402, "GET", `/people/${ana.id}/progress?period=year`);
  assert.ok((await say(200, "GET", "/household/data")).plans[0].plan.days[27].meals.length, "the download has everything");

  await say(402, "POST", "/plan"); await say(200, "PATCH", `/people/${ana.id}`, { allergies: ["peanut"] }); await say(201, "POST", "/plan");
  today = "2027-01-20"; await say(200, "GET", "/purchases/2"); await say(402, "GET", "/purchases/3"); // day 6 sees day 8, so the list of week 2
});
test("the trial: once, 30 days, and it ends by itself", async () => {
  today = "2027-01-15"; const { key: k } = await create(); await add(on, k, "Ana"); await add(on, k, "Berta");
  const t = await call(on, k, "POST", "/subscription/trial"); assert.deepEqual([t.status, t.x.plan, t.x.kind, t.x.until], [201, "family", "trial", "2027-02-13"]);
  assert.equal((await call(on, k, "POST", "/subscription/trial")).status, 409);
  assert.equal((await add(on, k, "Carla")).status, 201); const v = (await call(on, k, "POST", "/plan")).x.plan; assert.ok(v.days[27].meals.length && v.byStore.length > 1);
  today = "2027-02-13"; assert.equal((await call(on, k, "GET", "/subscription")).x.plan, "family", "the last day counts");
  today = "2027-02-14"; const end = (await call(on, k, "GET", "/household")).x; assert.deepEqual([end.subscription.plan, end.subscription.trialAvailable, end.people.length], ["free", false, 3]);
  assert.equal((await call(on, k, "POST", "/subscription/trial")).status, 409); assert.equal((await add(on, k, "Diana")).status, 402);
});
test("only the administration gives or ends a plan, and with the plans off nothing is limited", async () => {
  today = "2027-01-15"; const { id, key: k } = await create(), path = `/admin/households/${id}/subscription`;
  for (const key of [k, "x"]) assert.equal((await call(on, key, "PUT", path, {})).status, 401); assert.equal((await call(on, k, "PUT", "/subscription", {})).status, 405);
  assert.equal((await call(on, ADMIN, "PUT", path, { until: "2027-01-14" })).status, 400);
  const g = await call(on, ADMIN, "PUT", path, {}); assert.deepEqual([g.status, g.x.kind, g.x.until], [200, "gift", null]); assert.equal((await call(on, ADMIN, "GET", path)).x.plan, "family");
  const e = await call(on, ADMIN, "DELETE", path); assert.deepEqual([e.x.plan, e.x.trialAvailable], ["free", true]);
  assert.equal((await call(on, ADMIN, "PUT", "/admin/households/00000000-0000-4000-8000-000000000000/subscription", {})).status, 404);
  for (const n of ["Ana", "Berta", "Carla"]) assert.equal((await add(off, k, n)).status, 201);
  assert.equal((await call(off, k, "GET", "/household")).x.subscription, undefined); assert.equal((await call(off, k, "POST", "/subscription/trial")).status, 409);
});
test("with accounts, who manages the family starts the trial and the others only see it", async () => {
  const { id, key } = (await call(online, ADMIN, "POST", "/admin/households", { name: "Los Canelos", settings: { monthlyBudget: 500000 } })).x, password = "correct horse battery";
  const owner = (await call(online, "", "POST", "/accounts", { token: key, email: "rosa@example.com", password })).session; await add(online, owner, "Rosa"); const hugo = (await add(online, owner, "Hugo")).x.id;
  assert.equal((await add(online, owner, "Nico")).status, 402);
  const { token } = (await call(online, owner, "POST", "/invitations", { person: hugo })).x, member = (await call(online, "", "POST", "/accounts", { token, email: "hugo@example.com", password, consent: true })).session;
  assert.equal((await call(online, member, "POST", "/subscription/trial")).status, 403); assert.equal((await call(online, member, "GET", "/subscription")).x.plan, "free");
  assert.equal((await call(online, owner, "POST", "/subscription/trial")).status, 201); assert.equal((await call(online, member, "GET", "/household")).x.subscription.kind, "trial");
  assert.equal((await call(online, ADMIN, "GET", `/admin/households/${id}/subscription`)).x.kind, "trial");
});
