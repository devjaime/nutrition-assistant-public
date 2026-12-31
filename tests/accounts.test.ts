/** Accounts, who sees what, and that nothing about a family is readable in the database. PGlite, and Postgres with TEST_DATABASE_URL_2 (an empty database). */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { openDb, type Db } from "../backend/db.ts";
import { ACCOUNT_ROUTES, createHttpServer, HOUSEHOLD_ROUTES } from "../backend/http.ts";
import { noticesFor, RULES } from "../backend/privacy.ts";
import { createGoogle, type GoogleApp } from "../backend/google.ts";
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

/** Google, made up: `who` is the account the person picks there, and `lie` changes what the answer says. */
const google = { who: { sub: "g-1", email: "ana@google.example.com" }, lie: {} as object, asked: new Map<string, URLSearchParams>() };
const APP: GoogleApp = { id: "app-id", secret: "app-secret", site: "https://app.example/", fetch: (async (_url: string, o: { body: URLSearchParams }) => {
  const b = o.body, q = google.asked.get(b.get("code")!); google.asked.delete(b.get("code")!);
  if (!q || b.get("client_secret") !== "app-secret" || b.get("redirect_uri") !== q.get("redirect_uri") || createHash("sha256").update(b.get("code_verifier")!).digest("base64url") !== q.get("code_challenge")) return Response.json({ error: "invalid_grant" }, { status: 400 });
  const token = { iss: "https://accounts.google.com", aud: q.get("client_id"), exp: Date.now() / 1000 + 3600, nonce: q.get("nonce"), email_verified: true, ...google.who, ...google.lie };
  return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(token)).toString("base64url")}.x` });
}) as unknown as typeof fetch };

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
  describe("signing up and entering with Google", () => {
    let server2: ReturnType<typeof createHttpServer>, at = "";
    before(async () => { server2 = createHttpServer(createService(db, { steps: 4000 }), { closed: true, accounts: true, signUp: true, google: APP, contact: "hi@example.com", address: () => address }); await new Promise<void>((ok) => server2.listen(0, "127.0.0.1", ok)); at = `http://127.0.0.1:${(server2.address() as AddressInfo).port}`; });
    after(() => { server2.closeAllConnections(); server2.close(); });
    /** A browser: keeps its cookies, and does not follow the way back by itself. */
    const browser = () => {
      const jar = new Map<string, string>();
      const go = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
        const r = await fetch(at + path, { method, redirect: "manual", headers: { "accept-language": "en", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(body !== undefined && { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
        for (const c of r.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!; assert.match(c, /; HttpOnly; Secure; SameSite=(Lax|Strict)$/); if (v) jar.set(k, v); else jar.delete(k); }
        return { status: r.status, x: (await r.json()) as any, to: r.headers.get("location") };
      };
      /** Goes to Google, picks an account there and comes back. */
      const toGoogle = async (path = "/google", body: object = {}, change: (q: URLSearchParams) => void = () => {}) => {
        const r = await go("POST", path, body); assert.equal(r.status, 200, JSON.stringify(r.x));
        const q = new URL(r.x.url).searchParams, code = `code-${Math.random()}`; google.asked.set(code, q);
        assert.deepEqual([q.get("redirect_uri"), q.get("scope")], ["https://app.example/google/return", "openid email"]);
        const back = new URLSearchParams({ state: q.get("state")!, code }); change(back); return (await go("GET", `/google/return?${back}`)).to;
      };
      return { jar, go, toGoogle, session: async () => (await go("GET", "/session")).x };
    };
    const home = { name: "Los Boldos", settings: { monthlyBudget: 500000 }, agree: true }, someone = () => { address = `10.1.0.${++n}`; google.lie = {}; google.who = { sub: `g-${n}`, email: `person${n}@google.example.com` }; return google.who; };

    test("closed by default, also for Google", async () => {
      address = `10.2.0.${++n}`;
      assert.equal((await call("", "POST", "/sign-up", { ...home, email: "new@example.com", password: PASS })).status, 403); assert.equal((await call("", "POST", "/google", {})).status, 404);
      const s = (await call("", "GET", "/session")).x; assert.deepEqual([s.signUp, s.google], [false, false]);
    });
    test("with email and password", async () => {
      const { email } = someone(), b = browser(), mine = { ...home, email, password: PASS };
      for (const bad of [{ agree: false }, { agree: undefined }, { password: undefined }, { email: undefined }, { password: "short" }]) assert.equal((await b.go("POST", "/sign-up", { ...mine, ...bad })).status, 400, JSON.stringify(bad));
      assert.equal((await b.go("POST", "/sign-up", mine, { origin: "https://evil.example" })).status, 403);
      const count = async () => (await db.q("select count(*)::int as n from households"))[0].n, before = await count(), r = await b.go("POST", "/sign-up", mine);
      assert.equal(r.status, 201, JSON.stringify(r.x)); assert.match(r.x.recoveryCode, /^(\w{4}-){4}\w{4}$/); assert.equal(r.x.key, undefined);
      assert.equal((await b.go("GET", "/household")).x.name, "Los Boldos"); assert.deepEqual([(await b.session()).me.role, await count()], ["owner", before + 1]);
      assert.equal((await browser().go("POST", "/sign-up", mine)).status, 409); assert.equal(await count(), before + 1, "nothing is left of a sign up that fails");
      assert.equal((await db.q("select agreed_on::text as d from accounts where email_tag = $1", [db.vault.tag(`email:${email}`)]))[0].d.length, 10);
    });
    test("with Google: the family, coming back, and what needs confirming", async () => {
      const who = someone(), b = browser();
      assert.equal(await b.toGoogle(), "/#new"); assert.deepEqual((await b.session()).identity, { email: who.email, confirmed: false });
      const r = await b.go("POST", "/sign-up", home); assert.equal(r.status, 201, JSON.stringify(r.x)); assert.equal(r.x.recoveryCode, undefined);
      const s = await b.session(); assert.deepEqual([s.me.email, s.me.password, s.me.google, s.identity], [who.email, false, true, null]);
      const c = browser(); assert.equal(await c.toGoogle(), "/#today"); assert.equal((await c.session()).me.id, s.me.id);
      for (const password of [PASS, "null"]) assert.equal((await c.go("POST", "/session", { email: who.email, password })).status, 401, "it has no password");
      assert.equal((await c.go("POST", "/accounts/recover", { email: who.email, code: "AAAA-AAAA-AAAA-AAAA-AAAA", password: PASS })).status, 401);
      // Without a password, Google again before deleting. Another Google account does not do.
      assert.equal((await c.go("POST", "/household/delete", {})).status, 403); assert.equal((await c.go("POST", "/account/code", {})).status, 403);
      google.who = { sub: "somebody-else", email: "else@google.example.com" }; assert.equal(await c.toGoogle("/account/google/confirm"), "/#google=other"); assert.equal((await c.go("POST", "/household/delete", {})).status, 403);
      google.who = who; assert.equal(await c.toGoogle("/account/google/confirm"), "/#google=confirmed"); assert.equal((await c.session()).identity.confirmed, true);
      const p = await c.go("POST", "/account/password", { newPassword: PASS }); assert.equal(p.status, 200, JSON.stringify(p.x)); assert.ok(p.x.recoveryCode);
      assert.equal((await c.go("POST", "/household/delete", {})).status, 403, "one confirmation, one use"); assert.equal((await c.go("POST", "/household/delete", { password: PASS })).status, 200);
      assert.equal(await browser().toGoogle(), "/#new", "deleted is deleted");
    });
    test("Google does not open an account just because the email is the same", async () => {
      const who = someone(), b = browser(); await b.go("POST", "/sign-up", { ...home, email: who.email, password: PASS });
      assert.equal(await browser().toGoogle(), "/#google=password");
      assert.equal((await b.go("POST", "/account/google", {})).status, 403); assert.equal((await b.go("POST", "/account/google", { password: "wrong one" })).status, 403);
      assert.equal(await b.toGoogle("/account/google", { password: PASS }), "/#google=linked");
      const c = browser(); assert.equal(await c.toGoogle(), "/#today"); assert.equal((await c.session()).me.id, (await b.session()).me.id);
      const other = browser(); someone(); await other.go("POST", "/sign-up", { ...home, email: google.who.email, password: PASS }); google.who = who; assert.equal(await other.toGoogle("/account/google", { password: PASS }), "/#google=taken");
      // Someone who knew the password cannot leave their own Google connected.
      const thief = browser(); await thief.go("POST", "/session", { email: who.email, password: PASS }); await b.go("POST", "/account/google/remove", { password: PASS }); google.who = { sub: "thief", email: "thief@google.example.com" };
      const r = await thief.go("POST", "/account/google", { password: PASS }), q = new URL(r.x.url).searchParams; google.asked.set("late", q);
      const { recoveryCode } = (await b.go("POST", "/account/password", { password: PASS, newPassword: "another good password" })).x;
      assert.equal((await thief.go("GET", `/google/return?state=${q.get("state")}&code=late`)).to, "/#google=again");
      google.who = who; assert.equal(await b.toGoogle("/account/google", { password: "another good password" }), "/#google=linked");
      assert.equal((await b.go("POST", "/accounts/recover", { email: who.email, code: recoveryCode, password: PASS })).status, 200); assert.equal((await b.session()).me.google, false, "recovering disconnects it");
      assert.equal(await browser().toGoogle(), "/#google=password");
    });
    test("an invitation can be used with Google", async () => {
      const { S, ids, h } = await family(), token = (await ok(call(S, "POST", "/invitations", { person: ids.Hugo }), 201)).x.token; const who = someone(), b = browser();
      assert.equal(await b.toGoogle("/google", { token }), `/#invite=${token}`);
      assert.equal((await b.go("POST", "/accounts", { token })).status, 400, "their permission is still needed");
      assert.equal((await b.go("POST", "/accounts", { token, consent: true })).status, 201);
      const { me } = await b.session(); assert.deepEqual([me.role, me.person, me.email], ["member", ids.Hugo, who.email]); assert.equal((await b.go("GET", "/household")).x.id, h.id);
    });
    test("a way back that was not asked for, or an answer that is not right, opens nothing", async () => {
      someone(); const b = browser();
      assert.equal(await b.toGoogle("/google", {}, (q) => q.set("state", "a".repeat(43))), "/#google=again"); assert.equal(await b.toGoogle("/google", {}, (q) => { q.delete("code"); q.set("error", "access_denied"); }), "/#google=again");
      const r = await b.go("POST", "/google", {}), q = new URL(r.x.url).searchParams; google.asked.set("theirs", q);
      assert.equal((await browser().go("GET", `/google/return?state=${q.get("state")}&code=theirs`)).to, "/#google=again", "another browser");
      assert.equal((await b.go("GET", `/google/return?state=${q.get("state")}&code=unknown`)).to, "/#google=failed");
      for (const lie of [{ aud: "another-app" }, { iss: "https://evil.example" }, { exp: 1 }, { nonce: "x" }, { sub: "" }, { email_verified: false }]) { google.lie = lie; assert.equal(await b.toGoogle(), "/#google=failed", JSON.stringify(lie)); }
      assert.equal(b.jar.size, 0); assert.equal((await b.session()).identity, null);
      b.jar.set("__Host-identity", Buffer.from("v1.made.up").toString("base64url")); assert.equal((await b.go("POST", "/sign-up", home)).status, 400);
      const g = createGoogle(db.vault, APP), { flow } = g.start({ purpose: "enter" }, "es"); b.jar.set("__Host-identity", flow); assert.equal((await b.go("POST", "/sign-up", home)).status, 400, "a cookie does not pass for another");
    });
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
