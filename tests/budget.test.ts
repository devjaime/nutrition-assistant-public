import "./made-up-catalog.ts";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import type { AddressInfo } from "node:net";
import { budgetFor, budgetOfMonth, changeBudget, familyMealSlots, type FamilyMeal } from "../engine/budget.ts";
import { withStorePrices } from "../engine/catalog.ts";
import { buildPlan } from "../engine/plan.ts";
import { openDb } from "../backend/db.ts";
import { createHttpServer } from "../backend/http.ts";
import { createPriceSync, readOffer, robotsAllow } from "../backend/prices.ts";
import { createService } from "../backend/service.ts";
import { audit } from "../tools/audit.ts";
import { catalog } from "../tools/households.ts";

const ana = { name: "Ana", age: 38, sex: "female", weightKg: 66, heightCm: 162, activity: "low" } as const, luis = { name: "Luis", age: 40, sex: "male", weightKg: 82, heightCm: 174, activity: "moderate" } as const;
const sunday: FamilyMeal = { kind: "out", day: "sunday", meal: "lunch", times: 4, cost: 40000 }, friday: FamilyMeal = { kind: "delivery", day: "friday", meal: "dinner", times: 2, cost: 25000 };

test("the budget changes from a month on, or only for one month", () => {
  let xs = changeBudget(undefined, { month: "2027-03", amount: 500000 });
  xs = changeBudget(xs, { month: "2027-04", amount: 900000, once: true });
  const h = { monthlyBudget: 400000, budgetChanges: xs };
  assert.deepEqual(["2027-02", "2027-03", "2027-04", "2027-05"].map((m) => budgetOfMonth(h, m)), [400000, 500000, 900000, 500000]);
  assert.equal(changeBudget(xs, { month: "2027-04", amount: 600000 }).length, 2, "the new one replaces the one for that month alone");
  assert.equal(budgetFor(h, "2027-02-15"), 450000, "14 days of February and 14 of March");
  assert.equal(budgetFor({ monthlyBudget: 400000 }, "2027-02-15"), 400000);
});

test("family meals fall on their weekday and do not move when the menu is rebuilt", () => {
  const dates = (from: string) => familyMealSlots([sunday, friday], from).map((x) => ({ i: x.index, date: new Date(Date.parse(from) + x.day * 864e5) }));
  const a = dates("2027-01-15"), b = dates("2027-01-23");
  assert.equal(a.filter((x) => x.i === 0).length, 4); assert.equal(a.filter((x) => x.i === 1).length, 2);
  assert.ok(a.every((x) => x.date.getUTCDay() === (x.i ? 5 : 0)));
  const last = Date.parse("2027-01-15") + 27 * 864e5, both = (xs: typeof a) => xs.filter((x) => +x.date >= Date.parse("2027-01-23") && +x.date <= last).map((x) => +x.date);
  assert.deepEqual(both(a), both(b));
  // The same day shared by eating out and ordering takes turns.
  const shared = familyMealSlots([{ ...sunday, times: 2 }, { ...sunday, kind: "delivery", times: 2 }], "2027-01-15");
  assert.equal(new Set(shared.map((x) => x.day)).size, 4);
});

test("eating out comes out of the budget and the menu at home makes room for it", () => {
  const h = { people: [ana, luis], monthlyBudget: 570000, today: "2027-01-15", familyMeals: [sunday, friday] } as any, p = buildPlan(catalog, h, { steps: 20000 }), without = buildPlan(catalog, { ...h, familyMeals: [] }, { steps: 20000 });
  assert.ok(p.affordable); assert.deepEqual(audit(catalog, h, p), []);
  assert.equal(p.familyMeals.length, 6); assert.equal(p.monthlyFamilyMealsCost, Math.round((4 * 40000 + 2 * 25000) * (365 / 12 / 28)));
  assert.ok(p.monthlyCost - p.monthlyFamilyMealsCost < without.monthlyCost);
  assert.ok(p.roomPerFamilyMeal! >= 35000);
  for (const x of p.familyMeals) for (const y of p.days[x.day - 1].meals.find((m) => m.meal === x.meal)!.perPerson) assert.ok(y.dish.kind === x.kind && y.dish.estimated && !y.dish.ingredients.length);
});

test("when it does not fit, it says how much each time could cost", () => {
  const h = { people: [ana, luis], monthlyBudget: 380000, today: "2027-01-15", familyMeals: [{ ...sunday, cost: 90000 }] } as any, p = buildPlan(catalog, h, { steps: 20000 });
  assert.ok(!p.affordable && p.roomPerFamilyMeal! < 90000); assert.ok(p.notices.some((x) => /could|costs up to|nothing left/.test(x.en)));
  assert.throws(() => buildPlan(catalog, { ...h, familyMeals: [sunday, { ...sunday, times: 1 }] }), /more than 4/);
});

test("with insulin, a meal out does not count as calculated carbohydrates", () => {
  const h = { people: [{ ...luis, conditions: ["diabetes"], usesHypoglycemics: true, professionalGoals: { kcal: 1900, carbsPerMealG: { breakfast: 45, lunch: 60, dinner: 50, snack: 20 } } }], monthlyBudget: 400000, today: "2027-01-15", familyMeals: [sunday] } as any;
  assert.ok(buildPlan(catalog, h, { steps: 8000 }).notices.some((x) => x.en.includes("Do not use the estimate for insulin")));
});

test("robots.txt: the longest rule wins, and rules for other robots do not count", () => {
  const r = "User-agent: Bad\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /*checkout*\nDisallow: *.pdf\n";
  assert.deepEqual(["/rice/p", "/api/catalog", "/x/checkout/1", "/a.pdf"].map((p) => robotsAllow(r, p)), [true, false, false, false]);
  assert.ok(robotsAllow("", "/rice/p")); assert.ok(!robotsAllow("User-agent: *\nDisallow: /", "/rice/p"));
});

const page = (sku: string, price: number, stock = "InStock") => `<html><script type="application/ld+json">{"@type":"Product","sku":"${sku}","offers":{"@type":"Offer","priceCurrency":"CLP","price":${price},"availability":"https://schema.org/${stock}"}}</script></html>`;
test("reads the price only for the product that was asked for", () => {
  assert.deepEqual(readOffer(page("5", 990), "5"), { price: 990, inStock: true });
  assert.equal(readOffer(page("6", 990), "5"), undefined); assert.equal(readOffer("<html>Are you a robot?</html>"), undefined);
  assert.equal(readOffer(page("5", 990, "OutOfStock"))!.inStock, false);
});

test("a product the store no longer has gives way only if there is another for that food", () => {
  const rice = catalog.products.filter((p) => p.food === "rice"), gone = (xs: typeof rice) => xs.map((p) => ({ id: p.id!, price: null, available: false, checkedAt: "2027-01-15T10:00:00Z" }));
  assert.equal(withStorePrices(catalog, gone(rice.slice(1))).products.filter((p) => p.food === "rice").length, 1);
  assert.equal(withStorePrices(catalog, gone(rice)).products.filter((p) => p.food === "rice").length, rice.length);
  assert.equal(withStorePrices(catalog, [{ id: rice[0].id!, price: 5, available: true, checkedAt: "2020-01-01T10:00:00Z" }]).products.find((p) => p.id === rice[0].id)!.price, rice[0].price, "an older check does not count");
});

test("the daily check", async (t) => {
  const db = await openDb({}); let now = new Date("2027-01-15T12:00:00Z"); // 9 in the morning in Chile
  const s = createService(db, { today: () => now.toISOString().slice(0, 10), steps: 8000 }), asked: string[] = [], answers = new Map<string, [number, string]>();
  const products = catalog.products.filter((p) => p.store === "jumbo"), byUrl = new Map(catalog.products.map((p) => [p.url, p]));
  let mode = "normal";
  const fake = (async (u: string) => {
    asked.push(u); if (u.endsWith("/robots.txt")) return new Response(mode === "closed" ? "User-agent: *\nDisallow: /" : "User-agent: *\nAllow: /\nDisallow: /api/");
    if (mode === "refuses") return new Response("", { status: 403 }); if (mode === "down") throw new TypeError("fetch failed");
    const [status, text] = answers.get(u) ?? [200, page(byUrl.get(u)!.id!.split("-")[1], byUrl.get(u)!.price)]; return new Response(text, { status });
  }) as unknown as typeof fetch;
  const sync = createPriceSync(db, s, { fetch: fake, pause: 0, retryPause: 0, now: () => now }), run = async (stores?: string[]) => { sync.start(stores); await sync.finished(); return (await sync.status()).find((x) => x.store === "jumbo")!; };
  const server = createHttpServer(s, { adminKey: "admin", prices: sync }); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  after(async () => { server.closeAllConnections(); server.close(); await db.close(); });
  const [a, b, c, d] = products, sku = (p: typeof a) => p.id!.split("-")[1], priceOf = async (p: typeof a) => (await s.catalogNow(db.q)).products.find((x) => x.id === p.id)?.price;

  await t.test("saves what changed, and leaves out what it cannot trust", async () => {
    assert.equal((await sync.status())[0].status, "never");
    answers.set(a.url, [200, page(sku(a), a.price + 100)]); answers.set(b.url, [404, ""]); answers.set(c.url, [200, page(sku(c), c.price * 9)]); answers.set(d.url, [200, "<html></html>"]);
    assert.deepEqual(await sync.due(), ["jumbo", "santaisabel"]);
    const r = await run();
    assert.deepEqual([r.status, r.changed, r.missing, r.unclear, r.checkedToday], ["done", 1, 1, 2, products.length - 2]);
    assert.equal(r.lastCheckedAt, now.toISOString());
    assert.equal(await priceOf(a), a.price + 100); assert.equal(await priceOf(c), c.price);
    assert.deepEqual((await sync.changes()).map((x) => [x.id, x.before, x.price]), [[a.id, a.price, a.price + 100]]);
    assert.deepEqual(await sync.due(), [], "once a day");
    assert.ok(asked.every((u) => /^https:\/\/www\.(jumbo|santaisabel)\.cl\/(robots\.txt$|(?!api\/))/.test(u)));
  });
  await t.test("the next day it starts again; a refusal stops it until the day after", async () => {
    now = new Date("2027-01-16T12:00:00Z"); mode = "refuses"; asked.length = 0;
    assert.deepEqual(await sync.due(), ["jumbo", "santaisabel"]);
    const r = await run(["jumbo"]); assert.equal(r.status, "blocked"); assert.equal(asked.length, 2, "robots.txt and one page");
    assert.equal(r.lastCheckedAt, "2027-01-15T12:00:00.000Z", "it still says when the prices are from");
    assert.deepEqual(await sync.due(), ["santaisabel"]);
    now = new Date("2027-01-17T12:00:00Z"); mode = "closed"; asked.length = 0;
    assert.equal((await run(["jumbo"])).status, "blocked"); assert.equal(asked.length, 1);
  });
  await t.test("without a connection it tries again an hour later, up to three times", async () => {
    now = new Date("2027-01-18T08:00:00Z"); assert.deepEqual(await sync.due(), [], "it is 5 in the morning");
    now = new Date("2027-01-18T12:00:00Z"); mode = "down";
    assert.equal((await run(["jumbo"])).status, "failed"); assert.ok(!(await sync.due()).includes("jumbo"));
    for (const hour of ["13:30", "15:00"]) { now = new Date(`2027-01-18T${hour}:00Z`); assert.ok((await sync.due()).includes("jumbo")); await run(["jumbo"]); }
    now = new Date("2027-01-18T20:00:00Z"); assert.ok(!(await sync.due()).includes("jumbo")); mode = "normal";
  });
  await t.test("the family sees when prices were checked, and what its list costs now", async () => {
    const call = async (key: string, method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "accept-language": "en", ...(key && { authorization: `Bearer ${key}` }), ...(body !== undefined && { "content-type": "application/json" }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }); return { status: r.status, x: (await r.json()) as any }; };
    const k = (await call("", "POST", "/households", { name: "Trial", settings: { monthlyBudget: 300000 } })).x.key; await call(k, "POST", "/people", { profile: ana, consent: { grantedBy: "Ana" } });
    assert.equal((await call(k, "POST", "/plan")).status, 201);
    const line = (await call(k, "GET", "/purchases/1")).x.lines.find((l: any) => l.store === "jumbo")!; assert.equal(line.currentCost, line.cost);
    now = new Date("2027-01-19T12:00:00Z"); answers.set(line.url, [200, page(sku(byUrl.get(line.url)!), line.cost / line.packages + 10)]);
    assert.equal((await call("admin", "POST", "/admin/prices/check?store=jumbo")).status, 202); await sync.finished();
    const again = (await call(k, "GET", "/purchases/1")).x.lines.find((l: any) => l.food === line.food); assert.deepEqual([again.cost, again.currentCost, again.priceDate], [line.cost, line.cost + 10 * line.packages, "2027-01-19"]);
    assert.equal((await call(k, "GET", "/prices")).x.stores[0].lastCheckedAt, now.toISOString());
    assert.equal((await call("admin", "POST", "/admin/prices/check?store=lider")).status, 400); assert.equal((await call(k, "POST", "/admin/prices/check")).status, 401);
    // What the administration writes by hand counts until the next check.
    await call("admin", "PUT", `/admin/products/${a.id}`, { price: 777 }); assert.equal(await priceOf(a), 777);
  });
});

test("budget over HTTP: months, actual spending and meals out", async () => {
  const db = await openDb({}); let today = "2027-01-15"; const server = createHttpServer(createService(db, { today: () => today, steps: 8000 }), { adminKey: "admin" }); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, call = async (key: string, method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "accept-language": "en", ...(key && { authorization: `Bearer ${key}` }), ...(body !== undefined && { "content-type": "application/json" }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }); return { status: r.status, x: (await r.json()) as any }; };
  try {
    const k = (await call("", "POST", "/households", { name: "Trial", settings: { monthlyBudget: 300000 } })).x.key, other = (await call("", "POST", "/households", { name: "Other", settings: { monthlyBudget: 1 } })).x.key;
    await call(k, "POST", "/people", { profile: ana, consent: { grantedBy: "Ana" } });
    assert.equal((await call(k, "PATCH", "/household", { settings: { familyMeals: [{ ...sunday, cost: 15000 }] } })).status, 200);
    assert.equal((await call(k, "PATCH", "/household", { settings: { familyMeals: [{ ...sunday, day: "someday" }] } })).status, 400);
    const { x: made } = await call(k, "POST", "/plan"); assert.equal(made.plan.familyMeals.length, 4);
    assert.equal((await call(k, "GET", "/household")).x.menuOutdated, false);
    assert.equal((await call(k, "PUT", "/budget/2027-08", { amount: 500000 })).status, 200);
    assert.equal((await call(k, "GET", "/household")).x.menuOutdated, false, "a change far ahead does not touch this menu");
    assert.equal((await call(k, "PUT", "/budget/2027-02", { amount: 390000, once: true })).status, 200);
    assert.equal((await call(k, "GET", "/household")).x.menuOutdated, true);
    for (const [m, b] of [["2026-12", { amount: 1000 }], ["2027-13", { amount: 1000 }], ["2027-03", { amount: 0 }]] as const) assert.equal((await call(k, "PUT", `/budget/${m}`, b)).status, 400);
    const line = made.plan.purchases[0].lines[0]; await call(k, "PUT", `/purchases/1/${line.food}`, { done: true, actualPrice: 5000 });
    const out = await call(k, "POST", "/eating-out", { kind: "out", cost: 21000, place: "Somewhere" }); assert.equal(out.status, 201);
    assert.equal((await call(k, "POST", "/eating-out", { kind: "out", cost: 21000, date: "2027-02-01" })).status, 400);
    let b = (await call(k, "GET", "/budget")).x; const month = (m: string) => b.months.find((x: any) => x.month === m);
    assert.deepEqual(month("2027-01").spent, { groceries: 5000, eatingOut: 21000, total: 26000, left: 274000 });
    assert.deepEqual([month("2027-02").amount, month("2027-02").once, month("2027-02").spent, month("2027-03").amount], [390000, true, null, 300000]);
    assert.equal(b.plan.familyMeals.length, 4); assert.equal(new Date(b.plan.familyMeals[0].date).getUTCDay(), 0);
    assert.equal((await call(other, "DELETE", `/eating-out/${out.x.id}`)).status, 404); assert.equal((await call(k, "DELETE", `/eating-out/${out.x.id}`)).status, 200);
    // An example price stops being one when someone writes a real one.
    const pr = "/admin/products/" + catalog.products.find((x) => x.food === "rice")!.id;
    assert.equal((await call("admin", "PUT", pr, { sample: true })).status, 200); assert.equal((await call("admin", "GET", pr)).x.sample, true);
    assert.equal((await call("admin", "PUT", pr, { price: 1500 })).status, 200); assert.equal((await call("admin", "GET", pr)).x.sample, undefined);
    // Changing "the budget" once there is a schedule keeps the months that went by.
    today = "2027-03-10"; await call(k, "PATCH", "/household", { settings: { monthlyBudget: 350000 } }); b = (await call(k, "GET", "/budget")).x;
    assert.deepEqual([month("2027-01").amount, month("2027-02").amount, month("2027-03").amount, b.amount], [300000, 390000, 350000, 350000]);
    assert.equal((await call(k, "DELETE", "/budget/2027-08")).status, 200); assert.equal((await call(k, "DELETE", "/budget/2027-08")).status, 404);
  } finally { server.closeAllConnections(); server.close(); await db.close(); }
});
