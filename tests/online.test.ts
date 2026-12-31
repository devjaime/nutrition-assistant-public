/** What changes when the backend is on the internet, and what the Vercel build publishes. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { openDb } from "../backend/db.ts";
import { createHttpServer } from "../backend/http.ts";
import { createService } from "../backend/service.ts";

const root = path.join(import.meta.dirname, "..");

test("online, only the administration creates households, and menus have a daily limit", async () => {
  const db = await openDb({}), server = createHttpServer(createService(db, { steps: 3000, dailyPlans: 2 }), { adminKey: "a".repeat(32), closed: true, accounts: true, checksPrices: false });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  let session = "";
  const call = async (key: string, method: string, at: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${at}`, { method, headers: { ...(key && { authorization: `Bearer ${key}` }), ...(session && { cookie: session }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.headers.get("set-cookie")) session = r.headers.get("set-cookie")!.split(";")[0];
    return { status: r.status, x: (await r.json()) as any };
  };
  try {
    const h = { name: "Trial", settings: { monthlyBudget: 300000 } };
    assert.equal((await call("", "POST", "/households", h)).status, 403);
    assert.equal((await call("", "GET", "/admin/products")).status, 401);
    assert.equal((await call("a".repeat(32), "POST", "/admin/prices/check")).status, 409);
    const key = (await call("a".repeat(32), "POST", "/admin/households", h)).x.key as string;
    assert.equal((await call(key, "GET", "/admin/products")).status, 401);
    assert.equal((await call(key, "GET", "/household")).status, 401, "the key only opens the first account");
    assert.equal((await call("", "POST", "/accounts", { token: key, email: "ana@example.com", password: "four words that rhyme" })).status, 201);
    await call("", "POST", "/people", { profile: { name: "Ana", age: 38, sex: "female", weightKg: 66, heightCm: 162, activity: "low" }, consent: { grantedBy: "Ana" } });
    assert.deepEqual([(await call("", "POST", "/plan")).status, (await call("", "POST", "/plan")).status, (await call("", "POST", "/plan")).status], [201, 201, 429]);
  } finally { server.closeAllConnections(); server.close(); await db.close(); }
});

test("the Vercel build publishes the screens only: no prices, code or household files", () => {
  execFileSync(process.execPath, [path.join(root, "deploy/build.mjs")]);
  const out = path.join(root, ".vercel/output"), files = (d: string) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  assert.deepEqual(files(path.join(out, "functions")).map((f) => path.basename(f)).filter((f) => !f.endsWith(".LEGAL.txt")).sort(), [".vc-config.json", ".vc-config.json", "index.mjs", "index.mjs", "schema.sql", "schema.sql", "worker.mjs"]);
  const config = (f: string) => JSON.parse(fs.readFileSync(path.join(out, f), "utf8")), { schedules } = config("config.json");
  assert.deepEqual(config(`functions/${schedules.reminders.function}.func/.vc-config.json`).experimentalTriggers, [{ type: "schedule/v1beta" }], "only the scheduler can call the reminders");
  const products = JSON.parse(fs.readFileSync(path.join(root, "engine/data/products.json"), "utf8")) as { name: string }[], names = products.map((p) => p.name).filter((n) => n.length > 15).slice(0, 50);
  assert.ok(names.length);
  for (const f of files(path.join(out, "static"))) {
    assert.doesNotMatch(f, /\.(ts|tsx|map|jsonl?|sql)$/);
    const text = fs.readFileSync(f, "utf8");
    assert.ok(!names.some((n) => text.includes(n)), `store products in ${f}`);
  }
});
