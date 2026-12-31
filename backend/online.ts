/**
 * The backend as a Vercel function, with Postgres (Neon) in DATABASE_URL. Nobody can create a household without the administration unless
 * NUTRITION_SIGN_UP=open,
 * and without a long NUTRITION_ADMIN_KEY the administration is off. Built by deploy/build.mjs.
 */
import type http from "node:http";
import { attachDatabasePool } from "@vercel/functions";
import { openDb } from "./db.ts";
import { createHandler } from "./http.ts";
import { createService } from "./service.ts";
import { envDataKey } from "./vault.ts";

type Handler = ReturnType<typeof createHandler>;
async function start(): Promise<Handler> {
  const url = process.env.DATABASE_URL, key = process.env.NUTRITION_ADMIN_KEY?.trim();
  if (!url) throw new Error("DATABASE_URL is missing.");
  if (key && key.length < 32) console.error("NUTRITION_ADMIN_KEY needs 32 characters or more, so the administration is off.");
  const db = await openDb({ url, key: envDataKey(), onPool: attachDatabasePool });
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, NUTRITION_SITE: site } = process.env, contact = process.env.NUTRITION_CONTACT?.trim();
  if ((id || secret) && !(id && secret && site)) console.error("Google needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and NUTRITION_SITE, so it is off.");
  const wantsSignUp = process.env.NUTRITION_SIGN_UP?.trim() === "open", signUp = wantsSignUp && !!contact;
  if (wantsSignUp && !contact) console.error("NUTRITION_CONTACT is missing, so nobody new can sign up: people need someone to write to about their data.");
  return createHandler(createService(db, { threads: 1, dailyPlans: 12, worker: new URL("./worker.mjs", import.meta.url) }), { adminKey: key && key.length >= 32 ? key : undefined, closed: true, accounts: true, plans: process.env.NUTRITION_PLANS === "on", signUp, contact, google: id && secret && site ? { id: id.trim(), secret: secret.trim(), site: site.trim() } : undefined, address: (req) => String(req.headers["x-vercel-forwarded-for"] ?? ""), checksPrices: false });
}
let ready: Promise<Handler> | undefined;
export default async function online(req: http.IncomingMessage, res: http.ServerResponse) {
  let handler: Handler;
  try { handler = await (ready ??= start()); } catch (e) {
    ready = undefined; // the next request tries again
    console.error("The backend did not start:", e instanceof Error ? e.message : "unknown error");
    const error = { en: "The assistant is not available right now. Try again in a minute.", es: "El asistente no está disponible ahora. Prueba de nuevo en un minuto." };
    res.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify({ error })); return;
  }
  await handler(req, res);
}
