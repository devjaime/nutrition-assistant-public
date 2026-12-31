/** Sends the reminders that are due. Vercel runs it on a schedule (deploy/build.mjs) and it has no public address. */
import type http from "node:http";
import { attachDatabasePool } from "@vercel/functions";
import { openDb } from "./db.ts";
import { createReminders, type Reminders } from "./reminders.ts";
import { createService } from "./service.ts";
import { envDataKey } from "./vault.ts";

let ready: Promise<Reminders> | undefined;
async function start() {
  const url = process.env.DATABASE_URL; if (!url) throw new Error("DATABASE_URL is missing.");
  return createReminders(createService(await openDb({ url, key: envDataKey(), onPool: attachDatabasePool })), { accounts: true });
}
export default async function scheduled(req: http.IncomingMessage, res: http.ServerResponse) {
  const end = (status: number) => { res.writeHead(status, { "cache-control": "no-store" }); res.end(); };
  if (req.headers["ce-type"] !== "com.vercel.schedule.v1beta") return end(400);
  try { const { sent } = await (await (ready ??= start())).sendDue(); console.log(`Reminders sent: ${sent}`); end(200); }
  catch (e) { ready = undefined; console.error("The reminders did not run:", e instanceof Error ? e.message : "unknown error"); end(500); }
}
