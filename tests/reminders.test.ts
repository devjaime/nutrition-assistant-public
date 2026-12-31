/** Rulo's reminders: when each one is due, what it may say, and that each phone gets it once. */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import * as webpush from "web-push";
import { openDb } from "../backend/db.ts";
import { createHttpServer } from "../backend/http.ts";
import { createReminders, type Send } from "../backend/reminders.ts";
import { createService } from "../backend/service.ts";
import { DEFAULTS, dueNow, messageFor, REMINDERS, TIMES, type Choices, type Facts } from "../engine/reminders.ts";

const all: Choices = { ...DEFAULTS, on: [...REMINDERS] }, facts: Facts = { date: "2027-01-16", unwell: false, urgent: false, menu: { day: 3, days: 28 }, eaten: [], left: 12, paused: false };

test("a reminder is due at its time and a little later, never before", () => {
  const at = (time: string, date = "2027-01-15") => dueNow(all, { date, time });
  assert.deepEqual(at("13:29"), []); assert.deepEqual(at("13:30"), ["lunch"]); assert.deepEqual(at("14:15"), ["lunch"]); assert.deepEqual(at("14:30"), []);
  assert.deepEqual(at("11:00", "2027-01-16"), ["shopping"], "2027-01-16 is a Saturday"); assert.deepEqual(at("11:00"), []);
  assert.deepEqual(dueNow(all, { date: "2027-01-15", time: "13:45" }, { date: "2027-01-15", time: "13:40" }), [], "just turned on: lunch waits for tomorrow");
  assert.deepEqual(dueNow(all, { date: "2027-01-15", time: "13:45" }, { date: "2027-01-14", time: "13:40" }), ["lunch"]);
  assert.equal(TIMES[0], "07:00"); assert.equal(TIMES.at(-1), "22:30");
});

test("it only interrupts when there is something to do", () => {
  const says = (k: (typeof REMINDERS)[number], f: Partial<Facts> = {}, c = all) => messageFor(k, { ...facts, ...f }, c);
  assert.ok(says("lunch")); assert.equal(says("lunch", { eaten: ["lunch"] }), null); assert.equal(says("lunch", { menu: null }), null); assert.equal(says("lunch", { menu: { day: 29, days: 28 } }), null);
  assert.match(says("shopping")!.body.en, /12 products/); assert.match(says("shopping", { left: 1 })!.body.es, /Queda 1 producto\./); assert.equal(says("shopping", { left: 0 }), null);
  assert.deepEqual([26, 27, 28, 29, 30].map((day) => !!says("menu", { menu: { day, days: 28 } })), [false, true, false, true, false]);
  assert.equal(says("pause", { paused: true }), null);
  assert.ok(says("lunch", { unwell: true })); assert.equal(says("shopping", { unwell: true }), null);
  for (const k of REMINDERS) assert.equal(says(k, { urgent: true, unwell: true }), null, "after a serious symptom Rulo keeps quiet");
});

test("the dish is written only if the person asked for it", () => {
  const dish = { en: "Lentil stew", es: "Guiso de lentejas" };
  assert.doesNotMatch(messageFor("lunch", { ...facts, dish }, all)!.body.es, /lentejas/);
  assert.match(messageFor("lunch", { ...facts, dish }, { ...all, showDish: true })!.body.es, /Guiso de lentejas/);
});

test("nothing on the lock screen scolds or talks about health", () => {
  for (const k of REMINDERS) for (let d = 1; d <= 9; d++) for (const unwell of [false, true]) {
    const m = messageFor(k, { ...facts, date: `2027-02-0${d}`, unwell, menu: { day: k === "menu" ? 27 : 3, days: 28 } }, all); if (!m) continue;
    const text = Object.values(m.title).concat(Object.values(m.body)).join(" ");
    assert.doesNotMatch(text, /weigh|kilo|kcal|calor|diet|diab|gluc|insulin|remedio|medic|streak|racha|forgot|olvid|missed|faltaste|should|deber/i, text);
  }
});

const ana = { name: "Ana", age: 38, sex: "female", weightKg: 66, heightCm: 162, activity: "low" }, luis = { name: "Luis", age: 40, sex: "male", weightKg: 80, heightCm: 174, activity: "moderate" };
const phone = (n: number, choices: Partial<Choices> = {}) => { const e = crypto.createECDH("prime256v1"); return { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: e.generateKeys("base64url"), auth: crypto.randomBytes(16).toString("base64url") }, lang: "es", choices: { ...DEFAULTS, ...choices } }; };

test("each phone gets its person's reminders, once, and stops when it should", async () => {
  let clock = new Date("2027-01-15T10:00:00Z"), fail = 0; const out: { to: string; m: any }[] = []; // 07:00 in Santiago
  const send: Send = async (to, payload) => { if (fail) throw Object.assign(new Error("push"), { statusCode: fail }); out.push({ to: to.endpoint.split("/").at(-1)!, m: JSON.parse(payload) }); };
  const db = await openDb({}), s = createService(db, { today: () => "2027-01-15", steps: 6000 }), r = createReminders(s, { now: () => clock, send }), server = createHttpServer(s, { reminders: r, adminKey: "admin" });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const call = async (key: string, method: string, at: string, body?: unknown) => { const y = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${at}`, { method, headers: { authorization: `Bearer ${key}`, ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: y.status, x: (await y.json()) as any }; };
  try {
    const make = async () => (await s.createHousehold({ name: "Trial", settings: { monthlyBudget: 400000 } })), h = await make(), other = await make();
    const add = async (p: object) => (await call(h.key, "POST", "/people", { profile: p, consent: { grantedBy: "Ana" } })).x.id as string, a = await add(ana), l = await add(luis);
    assert.equal((await call(h.key, "POST", "/plan")).status, 201);

    assert.equal((await call(other.key, "PUT", `/people/${a}/reminders`, phone(1))).status, 404, "another household cannot listen in");
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com.evil.cl/x", "https://fcm.googleapis.com:8443/x"]) assert.equal((await call(h.key, "PUT", `/people/${a}/reminders`, { ...phone(1), endpoint })).status, 400, endpoint);
    assert.equal((await call(h.key, "PUT", `/people/${a}/reminders`, phone(1, { times: { ...DEFAULTS.times, lunch: "03:00" } }))).status, 400);
    const one = phone(1), two = phone(2);
    assert.equal((await call(h.key, "PUT", `/people/${a}/reminders`, one)).status, 200); assert.equal((await call(h.key, "PUT", `/people/${l}/reminders`, two)).status, 200);
    const key = (await call(h.key, "GET", "/reminders/key")).x.publicKey; assert.equal(Buffer.from(key, "base64url").length, 65);
    assert.equal((await createReminders(s, { send }).publicKey()).publicKey, key, "the key pair survives a restart");

    assert.equal((await call(h.key, "PUT", `/people/${a}/meals/2027-01-15/lunch`, { done: true })).status, 200);
    clock = new Date("2027-01-15T16:35:00Z"); // 13:35: Ana already had lunch
    assert.deepEqual(await r.sendDue(), { sent: 1 }); assert.deepEqual(out.map((o) => [o.to, o.m.tag]), [["2", "lunch"]]); assert.ok(!/Luis|Ana/.test(JSON.stringify(out)));
    assert.deepEqual(await Promise.all([r.sendDue(), r.sendDue()]), [{ sent: 0 }, { sent: 0 }]);

    clock = new Date("2027-01-15T23:30:00Z"); fail = 500; assert.deepEqual(await r.sendDue(), { sent: 0 });
    fail = 0; clock = new Date("2027-01-16T00:00:00Z"); // 21:00 of the same day in Santiago: second try
    assert.deepEqual(await r.sendDue(), { sent: 2 });

    assert.equal((await call(h.key, "POST", "/reminders/test", { endpoint: one.endpoint })).status, 200); assert.equal((await call(h.key, "POST", "/reminders/test", { endpoint: one.endpoint })).status, 429);
    assert.equal((await call(other.key, "POST", "/reminders/test", { endpoint: one.endpoint })).status, 404); await call(other.key, "POST", "/reminders/off", { endpoint: one.endpoint });
    const count = async () => (await db.q("select count(*)::int as n from push_devices"))[0].n; assert.equal(await count(), 2);
    const copy = JSON.stringify((await call(h.key, "GET", "/household/data")).x.reminders); assert.match(copy, /lunch/); assert.doesNotMatch(copy, /fcm/);

    fail = 410; clock = new Date("2027-01-16T11:30:00Z"); await r.sendDue(); assert.equal(await count(), 0, "a phone that left is forgotten");
    fail = 0; await call(h.key, "PUT", `/people/${a}/reminders`, one); await call(h.key, "PUT", `/people/${l}/reminders`, one); assert.equal(await count(), 1, "one person per phone");
    assert.equal((await call(h.key, "POST", "/reminders/off", { endpoint: one.endpoint })).status, 200); assert.equal(await count(), 0);
    await call(h.key, "PUT", `/people/${a}/reminders`, one); await s.newKey(h.id); assert.equal(await count(), 0, "a new household key silences the old phones");
  } finally { server.closeAllConnections(); server.close(); await db.close(); }
});

test("the push library signs and encrypts for the phone", async () => {
  const p = phone(1), keys = webpush.generateVAPIDKeys(), d = await webpush.generateRequestDetails({ endpoint: p.endpoint, keys: p.keys }, "secret words", { vapidDetails: { subject: "https://example.org", ...keys }, TTL: 60, urgency: "high", topic: "lunch" });
  assert.match(String(d.headers.Authorization), /^vapid t=/); assert.equal(d.headers["Content-Encoding"], "aes128gcm"); assert.ok(!d.body!.includes("secret words"));
});
