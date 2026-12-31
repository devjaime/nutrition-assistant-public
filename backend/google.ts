/**
 * Entering with Google: OpenID Connect, with the code exchanged from the server. No script from Google runs in the app and no token is kept:
 * all that stays is a tag of the Google account's id. https://developers.google.com/identity/openid-connect/openid-connect
 */
import crypto from "node:crypto";
import { T } from "../engine/i18n.ts";
import { ApiError } from "./service.ts";
import type { Vault } from "./vault.ts";

/** `site` is the address of the app, such as https://example.com. The other two are for tests. */
export interface GoogleApp { id: string; secret: string; site: string; authorize?: string; fetch?: typeof fetch }
/** `enter` signs in or starts an account, also with a link in `token`. `link` and `confirm` are about the account that is open, while its `session` (hashed) lasts. */
export interface Ask { purpose: "enter" | "link" | "confirm"; account?: string; session?: string; token?: string }
/** What Google said a moment ago, waiting for the person: who they are, to make an account, or that they are still `account`. */
export interface Identity { sub?: string; email?: string; account?: string }
export const GOOGLE_MINUTES = 10;

const random = () => crypto.randomBytes(32).toString("base64url");
const equal = (a: unknown, b: string) => typeof a === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** A value only this server can read or make, for a cookie that lasts a few minutes. */
const pack = (vault: Vault, place: string, x: object) => Buffer.from(vault.seal({ ...x, until: Date.now() + GOOGLE_MINUTES * 60_000 }, place)).toString("base64url");
function unpack(vault: Vault, place: string, text: string): any {
  if (!text) return null;
  try { const x = vault.open(Buffer.from(text, "base64url").toString(), place); return x.until > Date.now() ? x : null; } catch { return null; }
}
export const packIdentity = (vault: Vault, x: Identity) => pack(vault, "google:identity", x);
export const openIdentity = (vault: Vault, text: string): Identity | null => unpack(vault, "google:identity", text);

export function createGoogle(vault: Vault, app: GoogleApp) {
  const back = `${new URL(app.site).origin}/google/return`, call = app.fetch ?? fetch;
  const failed = () => new ApiError(502, T("Google did not answer as expected. Try again.", "Google no respondió como se esperaba. Prueba de nuevo."));
  return {
    /** Where to send the person, and the cookie that ties the way back to this same browser. */
    start(ask: Ask, lang: string) {
      const flow = { ...ask, state: random(), nonce: random(), verifier: random() }, url = new URL(app.authorize ?? "https://accounts.google.com/o/oauth2/v2/auth");
      for (const [k, v] of Object.entries({
        client_id: app.id, redirect_uri: back, response_type: "code", scope: "openid email", state: flow.state, nonce: flow.nonce, prompt: "select_account", hl: lang,
        code_challenge: crypto.createHash("sha256").update(flow.verifier).digest("base64url"), code_challenge_method: "S256",
      })) url.searchParams.set(k, v);
      return { url: url.href, flow: pack(vault, "google:flow", flow) };
    },
    /** Back from Google. null = the person changed their mind, or this is not the browser that started, or it took too long. */
    async finish(cookie: string, query: URLSearchParams): Promise<{ ask: Ask; sub: string; email: string } | null> {
      const flow = unpack(vault, "google:flow", cookie), code = query.get("code");
      if (!flow || !equal(query.get("state"), flow.state) || !code) return null;
      const r = await call("https://oauth2.googleapis.com/token", { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ code, client_id: app.id, client_secret: app.secret, redirect_uri: back, grant_type: "authorization_code", code_verifier: flow.verifier }) });
      const answer = (await r.json().catch(() => null)) as { id_token?: unknown } | null;
      if (!r.ok || typeof answer?.id_token !== "string") throw failed();
      // It comes straight from Google over TLS, with our secret, so Google says its signature does not need checking. The rest does.
      let x: any; try { x = JSON.parse(Buffer.from(answer.id_token.split(".")[1], "base64url").toString()); } catch { throw failed(); }
      if (!["https://accounts.google.com", "accounts.google.com"].includes(x.iss) || x.aud !== app.id || !(x.exp * 1000 > Date.now()) || !equal(x.nonce, flow.nonce) || typeof x.sub !== "string" || !x.sub) throw failed();
      if (x.email_verified !== true || typeof x.email !== "string") throw failed();
      const { purpose, account, session, token } = flow;
      return { ask: { purpose, account, session, token }, sub: x.sub, email: x.email.trim().toLowerCase() };
    },
  };
}
export type Google = ReturnType<typeof createGoogle>;
