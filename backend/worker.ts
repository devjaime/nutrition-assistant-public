/** Builds the menu in another thread, so the server keeps answering. */
import { parentPort, workerData } from "node:worker_threads";
import { withChanges, withStorePrices } from "../engine/catalog.ts";
import { same, TextError } from "../engine/i18n.ts";
import { buildPlan } from "../engine/plan.ts";
import { catalog } from "../tools/households.ts";
try { parentPort!.postMessage({ plan: buildPlan(withStorePrices(withChanges(catalog, workerData.changes), workerData.prices), workerData.household, { steps: workerData.steps }) }); }
catch (e) { parentPort!.postMessage({ error: e instanceof TextError ? e.text : same((e as Error).message) }); }
