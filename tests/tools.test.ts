import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ADMIN_ROUTES, HOUSEHOLD_ROUTES } from "../backend/http.ts";
import { OPERATIONS } from "../tools/admin.ts";
import { audit } from "../tools/audit.ts";
import { randomHousehold, randomTest } from "../tools/random.ts";
import { parseHousehold } from "../tools/schema.ts";
import { openHousehold, applyChanges, catalog, planFor } from "../tools/households.ts";

const root = fileURLToPath(new URL("..", import.meta.url)), folder = fs.mkdtempSync(path.join(os.tmpdir(), "households-")), PORT = String(20000 + (process.pid % 20000));
const env = { ...process.env, NUTRITION_HOUSEHOLDS: folder, NUTRITION_ADMIN_KEY: "test-key", NUTRITION_BACKEND: `http://127.0.0.1:${PORT}`, NUTRITION_LANG: "en" } as Record<string, string>;
after(() => fs.rmSync(folder, { recursive: true }));
const cli = (...a: string[]) => new Promise<{ code: number; out: string; err: string }>((ok) => execFile(process.execPath, [path.join(root, "dist/cli.mjs"), ...a], { env }, (e, out, err) => ok({ code: e ? (e.code as number) : 0, out, err })));
async function withMcp(f: (use: (name: string, a?: object) => Promise<{ bad: boolean; text: string }>, c: Client) => Promise<void>) {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "dist/mcp.mjs")], env }));
  try { await f(async (name, a = {}) => { const r: any = await c.callTool({ name, arguments: a as any }); return { bad: !!r.isError, text: r.content[0].text as string }; }, c); } finally { await c.close(); }
}

test("60 random households without failures", () => {
  const r = randomTest(catalog, 60, 9001, "2027-01-15");
  assert.deepEqual(r.findings, []);
  assert.ok(r.hasMenu > 30 && r.withoutMenu > 0 && r.notAffordable > 0, "the test has to cover all three cases");
});

test("the audit does detect bad plans", () => {
  const { household, plan } = planFor(applyChanges(openHousehold("family"), { people: { Ana: { allergies: ["egg"] } } }));
  assert.deepEqual(audit(catalog, household, plan), []);
  const breaks = (f: (p: any) => void, says: RegExp, h = household) => { const p = structuredClone(plan); f(p); const x = audit(catalog, h, p); assert.ok(x.some((y) => says.test(y.en)), `${says} is not in ${JSON.stringify(x.slice(0, 3))}`); };
  const dishOf = (p: any, n: string) => p.days[0].meals[1].perPerson.find((x: any) => x.name === n).dish;
  breaks((p) => (dishOf(p, "Ana").recipe = "rice_egg"), /with egg/);
  breaks((p) => (dishOf(p, "Tomas").recipe = "chicken_potatoes"), /vegetarian/);
  breaks((p) => (p.monthlyCost += 5000), /monthly cost/);
  breaks((p) => p.purchases.forEach((c: any) => (c.lines = c.lines.filter((l: any) => l.food !== "rice"))), /Rice is missing/);
  breaks((p) => p.days.forEach((d: any) => (d.meals[0].perPerson[0].dish.kcal = 5)), /dishes add up/);
  breaks((p) => (p.goals[0].kcal = 900), /below the floor|deficit/);
  breaks((p) => (p.affordable = false), /affordable/);
  const kidney = structuredClone(household); kidney.people[0].conditions = ["kidney_disease"];
  breaks(() => {}, /without a menu of its own/, kidney);
});

test("random households are repeatable and valid", () => {
  for (let i = 1; i < 200; i++) assert.deepEqual(parseHousehold(randomHousehold(i, "2027-01-15")), randomHousehold(i, "2027-01-15"));
});

test("a misspelled field is rejected, in both languages", () => {
  assert.throws(() => applyChanges(openHousehold("single"), { household: { budget: 1 } }), /budget/);
  assert.throws(() => applyChanges(openHousehold("single"), { people: { Ana: { conditions: ["diabetis"] } } }), (e: any) => /conditions/.test(e.text.en) && /Opción inválida|inválid/i.test(e.text.es));
  assert.throws(() => applyChanges(openHousehold("single"), { people: { Nobody: {} } }), /Nobody/);
});

test("CLI: commands, both languages, errors and exit codes", async () => {
  const [plan, planEs, bad, day, unknown] = await Promise.all([cli("plan", "single"), cli("plan", "single", "--lang", "es"), cli("plan", "../../etc/passwd"), cli("day", "single", "40"), cli("fly", "single")]);
  assert.equal(plan.code, 0); assert.match(plan.out, /Estimated cost/); assert.match(planEs.out, /Costo estimado/);
  for (const x of [bad, day, unknown]) { assert.equal(x.code, 1); assert.ok(x.err && !x.err.includes("    at ")); }
  assert.match((await cli("day", "single", "40", "--lang", "es")).err, /El día va de 1 a 28/);
  assert.match((await cli("search", "papas fritas")).out, /French fries/); assert.match((await cli("search", "french fries", "--lang", "es")).out, /papas fritas/);
  assert.equal((await cli("new", "home", "--from", "single")).code, 0);
  assert.equal((await cli("new", "home", "--from", "family")).code, 1, "does not replace a saved household");
  assert.match((await cli("feel", "home", "--person", "ana", "--how", "hunger")).out, /Ana/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "home.json"), "utf8")).people[0].logs.length, 1);
  assert.equal((await cli("feel", "single", "--person", "ana", "--how", "hunger")).code, 1, "examples are not changed");
});

test("MCP: the official client lists and uses the tools", () => withMcp(async (use, c) => {
  const { tools } = await c.listTools();
  assert.equal(tools.length, 20);
  assert.match((await use("list_households")).text, /family/);
  assert.match((await use("show_plan", { household: "single" })).text, /Estimated cost/);
  assert.match((await use("show_plan", { household: "single", lang: "es" })).text, /Costo estimado/);
  assert.match((await use("show_plan", { household: "insulin" })).text, /insulin/);
  assert.match((await use("compare", { household: "single", changes: { household: { monthlyBudget: 200000 } } })).text, /Monthly cost/);
  assert.ok((await use("show_plan", { household: "nothing" })).bad);
  assert.ok((await use("show_day", { household: "single", day: 99 })).bad);
  assert.ok((await use("change_household", { household: "single", changes: {} })).bad, "examples are not changed");
  assert.ok(!(await use("save_household", { name: "another", data: openHousehold("single") })).bad);
  assert.ok((await use("save_household", { name: "another", data: openHousehold("family") })).bad);
  assert.match((await use("log", { household: "another", person: "Ana", kind: "dizziness", redFlags: ["fainting"] })).text, /131/);
}));

test("MCP: also serves clients with the old handshake", async () => {
  const p = spawn(process.execPath, [path.join(root, "dist/mcp.mjs")], { env });
  const line = new Promise<any>((ok) => { let b = ""; p.stdout.on("data", (d) => { b += d; if (b.includes("\n")) ok(JSON.parse(b.split("\n")[0])); }); });
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } }) + "\n");
  assert.equal((await line).result.serverInfo.name, "nutrition-assistant");
  p.stdin.end();
});

test("every admin operation has a route in the backend", () => {
  const plain = (x: string) => x.replace(/\{\w+\}/g, ":x"), routes = new Set([...ADMIN_ROUTES.map((r) => `${r.method} ${r.path}`), ...HOUSEHOLD_ROUTES.map((r) => `${r.method} /households/:x${r.path.replace(/^\/household/, "")}`)]);
  for (const [name, o] of Object.entries(OPERATIONS)) assert.ok(routes.has(`${o.method} ${plain(o.path)}`), name);
});

describe("administration from the CLI and MCP, against a running backend", () => {
  let server: ChildProcess;
  const data = path.join(folder, "backend");
  before(async () => {
    assert.match((await cli("admin", "overview")).err, /does not answer/);
    server = spawn(process.execPath, [path.join(root, "backend/server.ts")], { env: { ...env, PORT, NUTRITION_DATA: data, DATABASE_URL: "" }, stdio: ["ignore", "pipe", "inherit"] });
    await new Promise<void>((ok) => server.stdout!.on("data", (d) => { if (String(d).includes("ready")) ok(); }));
  });
  after(async () => { const gone = new Promise((ok) => server.once("exit", ok)); server.kill("SIGTERM"); await gone; });
  const run = async (...a: string[]) => { const r = await cli("admin", ...a, "--json"); assert.equal(r.code, 0, r.err); return JSON.parse(r.out); };

  test("households and members", async () => {
    const made = await run("create_household", "--data", '{"name":"Test","lang":"en","settings":{"monthlyBudget":300000}}');
    assert.ok(made.id && made.key);
    await run("add_person", "--household", "test", "--data", '{"profile":{"name":"Ana","age":38,"sex":"female","weightKg":66,"heightCm":162,"activity":"low"},"consent":{"grantedBy":"Ana"}}');
    assert.deepEqual((await run("update_person", "--household", "Test", "--person", "ana", "--data", '{"allergies":["egg"]}')).goals.avoidAllergens, ["egg"]);
    assert.match((await cli("admin", "add_person", "--household", "Test")).err, /needs data, for example/);
    assert.match((await cli("admin", "create_plan", "--household", "Test", "--lang", "es")).out, /Costo estimado/);
    const today = (await run("household", "--household", "Test")).today, who = ["--household", "Test", "--person", "Ana"];
    await run("mark_meal", ...who, "--date", today, "--meal", "lunch", "--data", '{"done":true}'); await run("add_reflection", ...who, "--data", '{"mood":4}');
    assert.deepEqual((await run("history", ...who)).meals, [{ date: today, meal: "lunch" }]);
    assert.equal((await run("rewards", ...who)).streak, 1); const p = await run("progress", ...who, "--period", "month"); assert.deepEqual([p.period, p.mealsDone, p.averageMood], ["month", 1, 4]);
    await withMcp(async (use) => { assert.equal(JSON.parse((await use("admin_read", { operation: "progress", household: "Test", person: "Ana", filter: { period: "year" } })).text).buckets.length, 12); assert.ok(!(await use("admin_delete", { operation: "remove_reflection", household: "Test", person: "Ana", date: today, confirmed: true })).bad); });
    const [h] = await run("households");
    assert.deepEqual([h.name, h.people, h.plan.day], ["Test", 1, 1]);
    assert.match((await cli("admin", "delete_person", "--household", "Test", "--person", "Ana")).err, /--yes/);
    assert.equal((await run("household", "--household", "Test")).people.length, 1, "nothing is deleted without --yes");
    assert.equal((await run("delete_person", "--household", "Test", "--person", "Ana", "--yes")).ok, true);
    const o = await run("overview");
    assert.equal(o.people, 0); assert.ok(o.catalog.recipes > 100 && o.activity.some((x: any) => x.action === "delete_person" && x.actor === "admin"));
  });

  test("a household saved for the CLI goes into the backend whole, or not at all", async () => {
    fs.copyFileSync(path.join(root, "examples/prediabetes.json"), path.join(folder, "copy.json"));
    assert.equal((await run("import_household", "copy", "--granted-by", "Ana")).people, 2);
    const h = await run("household", "--household", "copy");
    assert.deepEqual(h.people.map((p: any) => p.profile.name), ["Luis", "Ana"]);
    assert.equal((await run("export", "--household", "copy")).household.people[0].labs.length, 2);
    fs.writeFileSync(path.join(folder, "wrong.json"), JSON.stringify({ ...openHousehold("family"), pantry: { gold: 5 } }));
    assert.match((await cli("admin", "import_household", "wrong", "--granted-by", "Ana")).err, /gold/);
    assert.ok(!(await run("households")).some((x: any) => x.name === "wrong"));
  });

  test("products, prices and recipes from MCP", () => withMcp(async (use) => {
    const read = async (operation: string, a: object = {}) => JSON.parse((await use("admin_read", { operation, ...a })).text), id = (await read("products", { filter: { food: "rice" } }))[0].id;
    const { sample, ...before } = await read("product", { id }), saved = JSON.parse((await use("admin_write", { operation: "save_product", id, data: { price: 990 } })).text);
    assert.deepEqual({ ...saved, capturedAt: "" }, { ...before, price: 990, capturedAt: "" }, "only what was sent changes, and it is no longer an example"); assert.equal(sample, true);
    assert.equal((await read("products", { filter: { food: "rice" } })).find((x: any) => x.id === id).price, 990);
    const recipe = { name: { en: "Test rice", es: "Arroz de prueba" }, meal: "lunch", minutes: 20, steps: { en: "Cook.", es: "Cocina." }, ingredients: { rice: 80, egg: 55 } };
    assert.match((await use("admin_write", { operation: "save_recipe", id: "test_rice", data: { ...recipe, name: { en: "Test rice" } } })).text, /Check this data|es/, "both languages are required");
    assert.match((await use("admin_write", { operation: "save_recipe", id: "test_rice", data: { ...recipe, ingredients: { gold: 5 } } })).text, /gold/);
    assert.ok(!(await use("admin_write", { operation: "save_recipe", id: "test_rice", data: recipe })).bad);
    assert.equal((await read("recipes", { filter: { q: "prueba" }, lang: "es" }))[0].name, "Arroz de prueba");
    assert.ok((await use("admin_delete", { operation: "remove_recipe", id: "test_rice" })).bad, "deleting needs confirmed");
    assert.ok(!(await use("admin_delete", { operation: "remove_recipe", id: "test_rice", confirmed: true })).bad);
    assert.ok(!(await use("admin_write", { operation: "restore_product", id })).bad);
    assert.notEqual((await read("products", { filter: { food: "rice" } })).find((x: any) => x.id === id).price, 990);
  }));
});
