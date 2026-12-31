/** Local MCP server (stdio) over the same engine the CLI uses, plus the administration of the backend. */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { parseLang, T, TextError, type Lang, type Text } from "../engine/i18n.ts";
import { importHousehold, OPERATIONS, operationsBy, paramsOf, runOperation } from "./admin.ts";
import * as q from "./queries.ts";
import { Household, LogEntry } from "./schema.ts";
import { applyChanges, listHouseholds, openHousehold, openSaved, saveHousehold, today, type Changes } from "./households.ts";

const DEFAULT: Lang = parseLang(process.env.NUTRITION_LANG) ?? "es";
const lang = z.enum(["en", "es"]).default(DEFAULT).describe("Language of the answer: the one the person is writing in");
const household = z.string().describe("Name of a saved household or an example. Use list_households to see them"), person = z.string().describe("The person's name, as written in the household");
const week = z.number().int().min(1).max(4);
const changes = z.strictObject({
  household: z.record(z.string(), z.unknown()).optional().describe('Household fields, for example {"monthlyBudget": 350000}'),
  people: z.record(z.string(), z.record(z.string(), z.unknown())).optional().describe('By name, for example {"Ana": {"conditions": ["prediabetes"], "favorites": ["lentils"], "medications": ["metformin"], "objective": "lose"}}. null removes a field and lists are replaced whole'),
});
const INSTRUCTIONS = `Menus and grocery lists for families in Chile, in English and Spanish. The engine is deterministic and no nutritionist has reviewed it yet.
Show the engine's notices as they come, above all the health ones and the ones saying the budget is not enough. Do not add medical advice, do not estimate goals the engine refuses to give, and do not make up test values, medications or a professional's goals. If a fact is not confirmed, write it in pending and say so.
Set lang to the language the person writes in. To try a change use compare, which saves nothing. Use save_household, change_household, log or the admin_write and admin_delete tools only when the person asks for it.
The admin_ tools work on the backend, which has to be running. Confirm with the person before admin_delete: deleting a household or a person cannot be undone. What these tools read reaches the conversation: for tests, prefer the examples.`;

function createServer(): McpServer {
  const s = new McpServer({ name: "nutrition-assistant", version: "0.1.0" }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  const reply = (text: string, isError = false) => ({ ...(isError && { isError }), content: [{ type: "text" as const, text }] });
  const answer = async (l: Lang, f: () => Text | string | Promise<Text | string>) => { try { const x = await f(); return reply(typeof x === "string" ? x : x[l]); } catch (e) { return reply(e instanceof TextError ? e.text[l] : (e as Error).message, true); } };
  const reads = { readOnlyHint: true, openWorldHint: false }, writes = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

  s.registerTool("list_households", { title: "List households", description: "Saved households and made-up examples.", inputSchema: z.strictObject({ lang }), annotations: reads }, (a) => answer(a.lang, () => JSON.stringify(listHouseholds())));
  s.registerTool("show_household", { title: "Show household", description: "Input data of a household: people, budget and preferences.", inputSchema: z.strictObject({ household, lang }), annotations: reads }, (a) => answer(a.lang, () => JSON.stringify(openHousehold(a.household), null, 2)));
  s.registerTool("show_goals", { title: "Show goals", description: "Daily goals of each person, active guidelines and notices. Fast: it does not build the menu.", inputSchema: z.strictObject({ household, lang }), annotations: reads }, (a) => answer(a.lang, () => q.goals(openHousehold(a.household))));
  s.registerTool("show_plan", { title: "Show plan", description: "Builds the 28-day plan and sums up cost, nutrition per person and notices. Can take up to 20 seconds.", inputSchema: z.strictObject({ household, lang }), annotations: reads }, (a) => answer(a.lang, () => q.summary(openHousehold(a.household))));
  s.registerTool("show_week", { title: "Show week", description: "Dishes of a week, per person.", inputSchema: z.strictObject({ household, week, person: person.optional(), lang }), annotations: reads }, (a) => answer(a.lang, () => q.week(openHousehold(a.household), a.week, a.person)));
  s.registerTool("show_day", { title: "Show day", description: "Meals of a day per person. With recipes=true it adds amounts and steps.", inputSchema: z.strictObject({ household, day: z.number().int().min(1).max(28), person: person.optional(), recipes: z.boolean().optional(), lang }), annotations: reads }, (a) => answer(a.lang, () => q.day(openHousehold(a.household), a.day, a.person, a.recipes)));
  s.registerTool("show_shopping", { title: "Show shopping list", description: "Shopping list for a week, by supermarket and with prices.", inputSchema: z.strictObject({ household, week, lang }), annotations: reads }, (a) => answer(a.lang, () => q.purchases(openHousehold(a.household), a.week)));
  s.registerTool("read_labs", { title: "Read lab results", description: "How the engine reads a person's confirmed blood tests. It guides meals, it does not diagnose.", inputSchema: z.strictObject({ household, person, lang }), annotations: reads }, (a) => answer(a.lang, () => q.labs(openHousehold(a.household), a.person)));
  s.registerTool("explain_dish", { title: "Explain dish", description: "Why a person can or cannot eat a dish. Searches by dish name or ingredient, in English or Spanish.", inputSchema: z.strictObject({ household, person, dish: z.string().min(2), lang }), annotations: reads }, (a) => answer(a.lang, () => q.explain(openHousehold(a.household), a.person, a.dish)));
  s.registerTool("search_dishes", { title: "Search dishes", description: "Which dishes the engine has for a taste in everyday English or Spanish, such as french fries or sandía. Useful before saving favorites.", inputSchema: z.strictObject({ text: z.string().min(2).max(40), lang }), annotations: reads }, (a) => answer(a.lang, () => q.search(a.text)));
  s.registerTool("compare", { title: "Compare changes", description: "Shows the plan before and after some changes, without saving anything. Can take up to 40 seconds.", inputSchema: z.strictObject({ household, changes, lang }), annotations: reads }, (a) => answer(a.lang, () => q.compare(openHousehold(a.household), a.changes as Changes)));
  s.registerTool("check_plan", { title: "Check plan", description: "Computes a plan again separately and lists engine failures: allergies, diets, conditions, calories, purchases and costs.", inputSchema: z.strictObject({ household, lang }), annotations: reads }, (a) => answer(a.lang, () => q.check(openHousehold(a.household)).text));
  s.registerTool("random_test", { title: "Random test", description: "Tests the engine with made-up households and lists the failures. About 0.3 seconds per household.", inputSchema: z.strictObject({ count: z.number().int().min(1).max(100).default(30), seed: z.number().int().min(1).default(1), lang }), annotations: reads }, (a) => answer(a.lang, () => q.random(a.count, a.seed).text));
  s.registerTool("save_household", { title: "Save household", description: "Saves a whole household on this computer. Does not replace an existing one unless replace=true.", inputSchema: z.strictObject({ name: z.string(), data: Household, replace: z.boolean().default(false), lang }), annotations: writes }, (a) => answer(a.lang, () => { const f = saveHousehold(a.name, a.data, a.replace); return T(`Saved in ${f}`, `Guardado en ${f}`); }));
  s.registerTool("change_household", { title: "Change household", description: "Applies and saves changes to a household that is already saved.", inputSchema: z.strictObject({ household, changes, lang }), annotations: writes }, (a) => answer(a.lang, () => {
    const h = applyChanges(openSaved(a.household), a.changes as Changes), g = q.goals(h); saveHousehold(a.household, h, true); return T(`Saved.\n\n${g.en}`, `Guardado.\n\n${g.es}`);
  }));
  s.registerTool("log", { title: "Log how they feel", description: "Saves hunger, discomfort, red flag symptoms or food off plan for today, and shows how the goals change.", inputSchema: z.strictObject({ household, person, kind: LogEntry.shape.kind, redFlags: LogEntry.shape.redFlags, approxKcal: LogEntry.shape.approxKcal, lang }), annotations: { ...writes, destructiveHint: false } }, (a) => answer(a.lang, () => {
    const h = openSaved(a.household), r = q.feel(h, a.person, a.kind, h.today ?? today(), a.approxKcal, a.redFlags); saveHousehold(a.household, r.household, true); return r.text;
  }));

  const list = (kind: "read" | "write" | "delete") => operationsBy(kind).map((k) => { const o = OPERATIONS[k], p = paramsOf(o); return `${k}${p.length ? ` (${p.join(", ")})` : ""}: ${o.about.en}${o.data ? `. data like ${o.data}` : ""}`; }).join("\n");
  const names = (kind: "read" | "write" | "delete") => z.enum(operationsBy(kind) as [string, ...string[]]);
  const target = {
    household: z.string().optional().describe("Name or id of a household in the backend"), person: z.string().optional().describe("Name or id of a member"),
    week: z.string().regex(/^[1-4]$/).optional(), id: z.string().optional().describe("Id of a food, product, recipe or log"),
    account: z.string().optional().describe("Id of an account, only for reset_access"), date: z.string().optional().describe("YYYY-MM-DD"), month: z.string().optional().describe("YYYY-MM"), meal: z.string().optional().describe("breakfast, lunch, dinner or snack"),
  };
  s.registerTool("admin_read", { title: "Admin: read", description: `Reads the administration of the backend. Operations:\n${list("read")}\nLists accept filter.`, inputSchema: z.strictObject({ operation: names("read"), ...target, filter: z.strictObject({ q: z.string(), food: z.string(), store: z.string(), meal: z.string(), limit: z.string(), period: z.enum(["day", "week", "month", "year"]) }).partial().optional(), lang }), annotations: reads },
    (a) => answer(a.lang, async () => JSON.stringify(await runOperation(a.operation, { household: a.household, person: a.person, week: a.week, id: a.id, date: a.date, month: a.month, account: a.account, meal: a.meal, ...a.filter }, a.lang), null, 1)));
  s.registerTool("admin_write", { title: "Admin: write", description: `Creates or changes things in the backend. Operations:\n${list("write")}`, inputSchema: z.strictObject({ operation: names("write"), ...target, data: z.unknown().optional(), lang }), annotations: writes },
    (a) => answer(a.lang, async () => {
      const r = await runOperation(a.operation, { household: a.household, person: a.person, week: a.week, id: a.id, date: a.date, month: a.month, account: a.account, meal: a.meal }, a.operation === "create_plan" ? "all" : a.lang, a.data);
      return a.operation === "create_plan" ? q.describePlan(r.plan) : JSON.stringify(r, null, 1);
    }));
  s.registerTool("admin_delete", { title: "Admin: delete", description: `Deletes things in the backend. Ask the person first. Operations:\n${list("delete")}`, inputSchema: z.strictObject({ operation: names("delete"), ...target, confirmed: z.literal(true).describe("true only after the person said yes to this exact deletion"), lang }), annotations: writes },
    (a) => answer(a.lang, async () => JSON.stringify(await runOperation(a.operation, { household: a.household, person: a.person, week: a.week, id: a.id, date: a.date, month: a.month, account: a.account, meal: a.meal }, a.lang))));
  s.registerTool("admin_import_household", { title: "Admin: import household", description: "Copies a household saved on this computer (list_households) into the backend, with its members, tests and logs. Returns the household's key once.", inputSchema: z.strictObject({ name: z.string(), grantedBy: z.string().min(1).describe("Who authorizes the use of the members' data"), lang }), annotations: { ...writes, destructiveHint: false } },
    (a) => answer(a.lang, async () => JSON.stringify(await importHousehold(a.name, a.grantedBy, a.lang))));
  return s;
}
serveStdio(createServer, { onerror: (e) => console.error(e.message) });
