/** Accounts, who sees what, and that nothing about a family is readable in the database. PGlite, and Postgres with TEST_DATABASE_URL_2 (an empty database). */
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { openDb, type Db } from "../backend/db.ts";
import { ACCOUNT_ROUTES, createHttpServer, HOUSEHOLD_ROUTES } from "../backend/http.ts";
import { noticesFor, RULES } from "../backend/privacy.ts";
import { createReminders } from "../backend/reminders.ts";
import { DEFAULTS } from "../engine/reminders.ts";
import { createService } from "../backend/service.ts";
import { same } from "../engine/i18n.ts";

const ADMIN = "a".repeat(32), PASS = "correct horse battery", rosa = { name: "Rosa", age: 41, sex: "female", weightKg: 71.3, heightCm: 163, activity: "low", conditions: ["hypertension"], medications: ["losartan"], allergies: ["peanut"], favorites: ["cazuela"] };
const hugo = { name: "Hugo", age: 29, sex: "male", weightKg: 88.7, heightCm: 176, activity: "moderate", conditions: ["high_cholesterol"], medications: ["levothyroxine"] }, nico = { name: "Nico", age: 9, sex: "male", weightKg: 31, heightCm: 135, activity: "high" };

test("every household route says who can use it", () => {
  for (const r of HOUSEHOLD_ROUTES) assert.ok(RULES[r.name], r.name);
  for (const r of HOUSEHOLD_ROUTES) if (r.path.startsWith("/people/:x")) assert.ok(["see", "edit", "owner"].includes(RULES[r.name].who), r.name);
});
test("notices about someone hidden are left out, and the others stay whole", () => {
  const f = (x: string, sees: string[]) => noticesFor([same(x)], new Set(sees), ["Ana", "Ana María", "Luis"]).map((t) => t.en);
  assert.deepEqual(f("Ana María: check her sodium", ["Ana María"]), ["Ana María: check her sodium"]);
  assert.deepEqual(f("Ana María: check her sodium", ["Ana", "Luis"]), []);
  assert.deepEqual(f("Ana, Luis: ask what the dish contains", ["Luis"]), ["Luis: ask what the dish contains"]);
  assert.deepEqual(f("Something about Ana here", ["Luis"]), []);
  assert.deepEqual(f("The budget does not cover this menu.", ["Luis"]), ["The budget does not cover this menu."]);
});

const absent = (x: unknown, what: RegExp) => assert.equal(what.exec(JSON.stringify(x))?.[0], undefined);

const bases: [string, () => Promise<Db>][] = [["PGlite", () => openDb({})]];
if (process.env.TEST_DATABASE_URL_2) bases.push(["Postgres", () => openDb({ url: process.env.TEST_DATABASE_URL_2, key: Buffer.alloc(32, 7) })]);
for (const [name, open] of bases) describe(name, () => {
  let db: Db, server: ReturnType<typeof createHttpServer>, base = "", address = "1.1.1.1", n = 0;
  before(async () => { db = await open(); server = createHttpServer(createService(db, { steps: 4000 }), { adminKey: ADMIN, closed: true, accounts: true, address: () => address }); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
  after(async () => { server.closeAllConnections(); server.close(); await db.close(); });
  /** `who` is a session cookie, or the admin key. */
  const call = async (who: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method, headers: { "accept-language": "en", ...(who && (path.startsWith("/admin") ? { authorization: `Bearer ${who}` } : { cookie: `__Host-session=${who}` })), ...(body !== undefined && { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const cookie = r.headers.get("set-cookie") ?? "", x = (await r.json()) as any;
    return { status: r.status, x, cookie, session: /__Host-session=([\w-]*)/.exec(cookie)?.[1] ?? "" };
  };
  const ok = async (p: ReturnType<typeof call>, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.x)); return r; };
  /** A household with its owner, who is Rosa, and Hugo and Nico without accounts. */
  async function family() {
    address = `10.0.0.${++n}`;
    const h = (await ok(call(ADMIN, "POST", "/admin/households", { name: "Los Canelos", lang: "en", settings: { monthlyBudget: 600000 } }), 201)).x, mail = `rosa${n}@example.com`;
    const j = await ok(call("", "POST", "/accounts", { token: h.key, email: mail, password: PASS }), 201), S = j.session, ids: Record<string, string> = {};
    for (const p of [rosa, hugo, nico]) ids[p.name] = (await ok(call(S, "POST", "/people", { profile: p, consent: { grantedBy: "Rosa", isGuardian: true } }), 201)).x.id;
    await ok(call(S, "PUT", "/account/person", { person: ids.Rosa }));
    return { h, S, ids, mail, code: j.x.recoveryCode as string };
  }
  const join = async (S: string, person: string, more: object = {}) => { const i = (await ok(call(S, "POST", "/invitations", { person }), 201)).x; return { token: i.token as string, ...(await call("", "POST", "/accounts", { token: i.token, email: `hugo${n}@example.com`, password: PASS, consent: true, ...more })) }; };

  test("the household's key opens one account and nothing else", async () => {
    const { h, S, mail } = await family();
    assert.equal((await fetch(`${base}/household`, { headers: { authorization: `Bearer ${h.key}` } })).status, 401, "the key does not read data");
    assert.equal((await call("", "POST", "/accounts", { token: h.key, email: "other@example.com", password: PASS })).status, 404, "it works once");
    assert.equal((await call("", "POST", "/households", { name: "x", settings: { monthlyBudget: 1 } })).status, 403, "families enter by invitation");
    assert.equal((await call("", "GET", "/household")).status, 401); assert.equal((await call("nope", "GET", "/plan")).status, 401);
    const me = (await ok(call(S, "GET", "/session"))).x; assert.deepEqual([me.accounts, me.me.role, me.me.email], [true, "owner", mail]);
    assert.equal((await call("", "GET", "/session")).x.me, null);
  });
  test("passwords, sessions and other sites", async () => {
    const { S, mail } = await family();
    for (const password of ["short", "aaaaaaaaaaaaaaaa", `${mail.split("@")[0]}-12345678`]) assert.equal((await call(S, "POST", "/account/password", { password: PASS, newPassword: password })).status, 400, password);
    const wrong = await call("", "POST", "/session", { email: mail, password: "not this one" }), unknown = await call("", "POST", "/session", { email: "nobody@example.com", password: "not this one" });
    assert.deepEqual([wrong.status, wrong.x], [unknown.status, unknown.x], "it does not say which emails exist"); assert.equal(wrong.session, "");
    const s = await ok(call("", "POST", "/session", { email: ` ${mail.toUpperCase()} `, password: PASS }));
    for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) assert.ok(s.cookie.includes(part), part); assert.ok(!JSON.stringify(s.x).includes(s.session));
    for (const h of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { origin: "null" }] as Record<string, string>[]) assert.equal((await call(S, "PATCH", "/household", { name: "x" }, h)).status, 403);
    await ok(call(S, "PATCH", "/household", { name: "Los Canelos" }, { origin: base, "sec-fetch-site": "same-origin" }));
    const c = await ok(call(S, "POST", "/account/password", { password: PASS, newPassword: "another good password" }));
    for (const old of [S, s.session]) assert.equal((await call(old, "GET", "/household")).status, 401, "changing the password closes every session");
    await ok(call(c.session, "DELETE", "/session")); assert.equal((await call(c.session, "GET", "/household")).status, 401);
  });
  test("recovery with the code, once, and with a link from the administration", async () => {
    const { h, S, mail, code } = await family();
    assert.equal((await call("", "POST", "/accounts/recover", { email: mail, code: "AAAA-AAAA-AAAA-AAAA-AAAA", password: "a brand new one" })).status, 401);
    const r = await ok(call("", "POST", "/accounts/recover", { email: mail, code: ` ${code.toLowerCase()} `, password: "a brand new one" }));
    assert.notEqual(r.x.recoveryCode, code); assert.equal((await call(S, "GET", "/household")).status, 401); await ok(call(r.session, "GET", "/household"));
    assert.equal((await call("", "POST", "/accounts/recover", { email: mail, code, password: "a brand new two" })).status, 401, "the code works once");
    const account = (await ok(call(ADMIN, "GET", `/admin/households/${h.id}`))).x.accounts[0].id, link = (await ok(call(ADMIN, "POST", `/admin/households/${h.id}/accounts/${account}/reset`))).x.token;
    assert.equal((await ok(call("", "POST", "/link", { token: link }))).x.kind, "reset");
    assert.equal((await call("", "POST", "/accounts", { token: link, email: "x@example.com", password: PASS })).status, 404, "a link to change the password does not make accounts");
    await ok(call("", "POST", "/accounts/reset", { token: link, password: "the third password" })); assert.equal((await call("", "POST", "/accounts/reset", { token: link, password: "the third password" })).status, 404);
    await ok(call("", "POST", "/session", { email: mail, password: "the third password" }));
  });
  test("attempts have a limit", async () => {
    const { mail } = await family(); let last = 0;
    for (let i = 0; i < 11; i++) last = (await call("", "POST", "/session", { email: mail, password: "guess" })).status;
    assert.equal(last, 429); assert.equal((await call("", "POST", "/session", { email: mail, password: PASS })).status, 429);
    address = "10.9.9.9"; const all = await Promise.all(Array.from({ length: 41 }, () => call("", "POST", "/link", { token: "x".repeat(30) }))); assert.ok(all.some((r) => r.status === 429));
  });
  test("each person decides who sees their health data", async () => {
    const { h, S, ids } = await family(), H = `/people/${ids.Hugo}`;
    await ok(call(S, "POST", `${H}/logs`, { kind: "headache" }), 201);
    const j = await join(S, ids.Hugo); assert.equal(j.status, 201, JSON.stringify(j.x)); const T = j.session;
    assert.equal((await call("", "POST", "/link", { token: j.token })).status, 404, "the invitation works once"); assert.equal((await call(S, "POST", "/invitations", { person: ids.Hugo })).status, 409); assert.equal((await call(S, "POST", "/invitations", { person: ids.Nico })).status, 400, "not under 16");
    const plan = (await ok(call(S, "POST", "/plan"), 201)).x.plan;
    const secret = /high_cholesterol|levothyroxine|88\.7|176|headache|carbohydrate/i;
    // Rosa cooks: she sees Hugo's dishes, but nothing about his health.
    const seen = (await ok(call(S, "GET", "/household"))).x, card = seen.people.find((p: any) => p.id === ids.Hugo);
    assert.deepEqual([card.hidden, card.hasAccount, card.canEdit, card.profile], [true, true, false, { name: "Hugo" }]); absent(card, secret);
    for (const v of [plan, (await ok(call(S, "GET", "/plan"))).x.plan]) { assert.deepEqual(v.goals.map((g: any) => g.name), ["Rosa", "Nico"]); assert.ok(v.days[0].meals[0].perPerson.some((p: any) => p.name === "Hugo")); assert.ok(!v.notices.some((t: string) => t.includes("Hugo"))); }
    for (const [m, r, b] of [["GET", `${H}/history`], ["GET", `${H}/progress`], ["GET", `${H}/rewards`], ["PATCH", H, { age: 30 }], ["POST", `${H}/weigh-ins`, { kg: 80 }], ["PUT", `${H}/meals/2026-01-01/lunch`, { done: true }]] as const) assert.equal((await call(S, m, r, b)).status, 403, `${m} ${r}`);
    const mine = (await ok(call(S, "GET", "/household/data"))).x; absent(mine, /high_cholesterol|levothyroxine|headache/); absent({ ...mine, plans: [] }, /Hugo|88\.7/); assert.ok(JSON.stringify(mine).includes("losartan"));
    // Hugo sees himself, and of Rosa and Nico only what the kitchen needs.
    const his = (await ok(call(T, "GET", "/household"))).x, r = his.people.find((p: any) => p.id === ids.Rosa);
    assert.equal(his.people.find((p: any) => p.id === ids.Hugo).consent.own, true); assert.deepEqual(r.profile, { name: "Rosa", allergies: ["peanut"] }); assert.equal(his.people.find((p: any) => p.id === ids.Nico).hidden, true);
    absent(his, /losartan|hypertension|71\.3/); absent({ ...(await ok(call(T, "GET", "/household/data"))).x, plans: [] }, /losartan|hypertension|71\.3|Rosa/);
    for (const [m, p, b] of [["POST", "/people", { profile: { ...nico, name: "Z" }, consent: { grantedBy: "Hugo", isGuardian: true } }], ["DELETE", `/people/${ids.Nico}`], ["POST", "/invitations", { person: ids.Nico }], ["POST", "/household/delete", { password: PASS }], ["DELETE", "/household"]] as const) assert.equal((await call(T, m, p, b)).status, 403, `${m} ${p}`);
    await ok(call(T, "POST", `${H}/weigh-ins`, { kg: 88 }), 201);
    // Sharing lets the family see, not change. It can be taken back.
    await ok(call(T, "PUT", "/account/sharing", { sharing: "household" })); await ok(call(S, "GET", `${H}/history`)); assert.equal((await call(S, "PATCH", H, { age: 30 })).status, 403);
    assert.equal((await ok(call(S, "GET", "/household"))).x.people.find((p: any) => p.id === ids.Hugo).profile.weightKg, 88.7);
    await ok(call(T, "PUT", "/account/sharing", { sharing: "private" })); assert.equal((await call(S, "GET", `${H}/history`)).status, 403);
    // The administration manages without reading health data.
    const A = `/admin/households/${h.id}`; for (const p of ["/plan", "/data", "/today", `${H}/history`, `${H}/progress`]) assert.equal((await call(ADMIN, "GET", A + p)).status, 403, p);
    absent((await ok(call(ADMIN, "GET", A))).x, /losartan|high_cholesterol|weightKg|goals|peanut/); assert.deepEqual((await ok(call(ADMIN, "PATCH", A + H, { activity: "high" }))).x, { ok: true });
    absent([(await ok(call(ADMIN, "GET", "/admin/overview"))).x, (await ok(call(ADMIN, "GET", "/admin/activity"))).x], /Hugo|Rosa|example\.com/);
  });
  test("reminders go to a phone only while its account is signed in", async () => {
    const { S, ids, mail } = await family(), sent: string[] = [], r = createReminders(createService(db), { accounts: true, now: () => new Date("2027-01-17T00:00:00Z"), send: async (to) => { sent.push(to.endpoint); } }); // 21:00 in Santiago
    const phone = (k: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}-${k}`, keys: { p256dh: Buffer.alloc(65, 4).toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") }, lang: "en", choices: { ...DEFAULTS, on: ["pause"], times: { ...DEFAULTS.times, pause: "21:00" } } });
    const on = (who: string, person: string, k: string) => call(who, "PUT", `/people/${person}/reminders`, phone(k)), left = async () => (await db.q("select endpoint from push_devices where endpoint like $1 order by 1", [`%/${n}-%`])).map((x) => x.endpoint.split("-").at(-1));
    await ok(on(S, ids.Rosa, "rosa")); await ok(on(S, ids.Hugo, "hugo")); await ok(on(S, ids.Nico, "nico"));
    assert.equal((await call("", "GET", "/reminders/key")).status, 401); await ok(call(S, "GET", "/reminders/key"));
    const T = (await join(S, ids.Hugo)).session; assert.deepEqual(await left(), ["nico", "rosa"], "with an account of his own, his reminders leave her phone");
    assert.equal((await on(S, ids.Hugo, "hugo")).status, 403); assert.equal((await on(T, ids.Nico, "x")).status, 403); await ok(on(T, ids.Hugo, "his"));
    absent((await ok(call(T, "GET", "/household/data"))).x.reminders, /Rosa|Nico/);
    await db.q("update push_devices set changed_at = '2027-01-15'"); await db.q("update push_devices set session_hash = null where endpoint like $1", [`%/${n}-nico`]);
    await r.sendDue(); const mine = sent.filter((x) => x.includes(`/${n}-`)).map((x) => x.split("-").at(-1)).sort(); assert.deepEqual(mine, ["his", "rosa"], "one from before there were accounts gets nothing");
    await ok(call(T, "DELETE", "/session")); assert.deepEqual(await left(), ["nico", "rosa"]);
    await ok(call(S, "POST", "/account/password", { password: PASS, newPassword: "another good password" })); assert.deepEqual(await left(), ["nico"]);
    const again = (await ok(call("", "POST", "/session", { email: mail, password: "another good password" }))).session; await ok(on(again, ids.Rosa, "rosa")); await ok(call(again, "POST", "/reminders/off", { endpoint: phone("rosa").endpoint })); assert.deepEqual(await left(), ["nico"]);
  });
  test("one family does not reach another", async () => {
    const a = await family(), b = await family();
    for (const [m, p, x] of [["GET", `/people/${a.ids.Rosa}/history`], ["PATCH", `/people/${a.ids.Rosa}`, { age: 30 }], ["DELETE", `/people/${a.ids.Rosa}`], ["POST", "/invitations", { person: a.ids.Hugo }], ["PUT", "/account/person", { person: a.ids.Hugo }]] as const) assert.equal((await call(b.S, m, p, x)).status, 404, `${m} ${p}`);
    const id = (await ok(call(a.S, "GET", "/accounts"))).x.accounts[0].id; assert.equal((await call(b.S, "PUT", `/accounts/${id}/role`, { role: "member" })).status, 404);
  });
  test("deleting an account deletes the person; the family needs someone who manages it", async () => {
    const { S, ids } = await family(); assert.equal((await call(S, "POST", "/account/delete", { password: PASS })).status, 409);
    const T = (await join(S, ids.Hugo)).session; await ok(call(S, "POST", "/plan"), 201);
    assert.equal((await call(S, "POST", "/account/delete", { password: PASS })).status, 409); assert.equal((await call(T, "POST", "/account/delete", { password: "nope" })).status, 403);
    await ok(call(T, "POST", "/account/delete", { password: PASS })); assert.equal((await call(T, "GET", "/session")).x.me, null);
    for (const t of ["people where id", "logs where person_id", "weigh_ins where person_id", "accounts where person_id"]) assert.equal((await db.q(`select 1 from ${t} = $1`, [ids.Hugo])).length, 0, t);
    assert.equal((await call(S, "GET", "/plan")).status, 404, "the menu had a copy of their data");
    assert.equal((await call(S, "DELETE", "/household")).status, 403); assert.equal((await call(S, "POST", "/household/delete", { password: "nope" })).status, 403);
    await ok(call(S, "POST", "/household/delete", { password: PASS })); assert.equal((await call(S, "GET", "/household")).status, 401); assert.equal((await db.q("select 1 from people where id = $1", [ids.Rosa])).length, 0);
  });
  test("in the database, nothing about the family can be read", async () => {
    const { S, ids, mail, h } = await family(), P = `/people/${ids.Rosa}`;
    await ok(call(S, "POST", `${P}/labs`, [{ test: "hba1c", value: 5.45, date: "2026-01-02", confirmed: true }]), 201); await ok(call(S, "POST", `${P}/reflections`, { mood: 4, note: "slept badly" }), 201); await ok(call(S, "POST", `${P}/logs`, { kind: "dizziness" }), 201);
    await ok(call(S, "POST", "/eating-out", { kind: "out", cost: 43210, place: "Donde Augusto" }), 201); await ok(call(S, "POST", "/plan"), 201);
    let all = ""; for (const { t } of await db.q("select table_name as t from information_schema.tables where table_schema = current_schema()")) all += JSON.stringify(await db.q(`select * from ${t}`));
    for (const x of ["Rosa", "Hugo", "Canelos", "losartan", "hypertension", "hba1c", "5.45", "slept", "dizziness", "71.3", "Augusto", "43210", mail, S, h.key, "cazuela"]) assert.ok(!all.includes(x), x);
    // A value moved to another row does not open.
    await db.q("update people set data = (select data from people where id = $2) where id = $1", [ids.Hugo, ids.Nico]); assert.equal((await call(S, "GET", "/household")).status, 500);
  });
});
