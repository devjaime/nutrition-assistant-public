/** Turns notifications on and off on this phone. The choices stay here and on the server, which only learns the address the browser gives it. */
import { DEFAULTS, type Choices } from "../engine/reminders.ts";
import { T } from "../engine/i18n.ts";
import { call, canEdit, Failure, state } from "./state.ts";

export interface Saved { person: string; choices: Choices }
export type PushState = "unsupported" | "insecure" | "install" | "denied" | "off" | "on";
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
export const saved = (): Saved | null => { try { const s = JSON.parse(localStorage.getItem("reminders") ?? "null"); return s && { ...s, choices: { ...DEFAULTS, ...s.choices } }; } catch { return null; } };
const keep = (s: Saved | null) => { try { if (s) localStorage.setItem("reminders", JSON.stringify(s)); else localStorage.removeItem("reminders"); } catch { /* the server still has them */ } };
export function pushState(): PushState {
  if (!isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return isApple() && !installed() ? "install" : "unsupported";
  return Notification.permission === "denied" ? "denied" : Notification.permission === "granted" && saved() ? "on" : "off";
}

const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => { if (!a) return false; const x = new Uint8Array(a); return x.length === b.length && x.every((v, i) => v === b[i]); };
const decode = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
async function subscription(): Promise<PushSubscription> {
  const { publicKey } = await call<{ publicKey: string }>("GET", "/reminders/key"), key = decode(publicKey), manager = (await navigator.serviceWorker.ready).pushManager;
  let s = await manager.getSubscription();
  if (s && !same(s.options.applicationServerKey, key)) { await s.unsubscribe(); s = null; }
  return s ?? manager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}
async function send(x: Saved) { const { endpoint, keys } = (await subscription()).toJSON(); await call("PUT", `/people/${x.person}/reminders`, { endpoint, keys: { p256dh: keys!.p256dh, auth: keys!.auth }, lang: state.lang, choices: x.choices }); }

/** Call it straight from a tap: browsers only ask for permission then. Returns whether the person allowed it. */
export async function turnOn(x: Saved): Promise<boolean> {
  if ((await Notification.requestPermission()) !== "granted") return false;
  try { await send(x); } catch (e) { throw e instanceof Failure ? e : new Failure(T("This browser could not turn on notifications. Try again, or try another browser.", "Este navegador no pudo activar los avisos. Prueba de nuevo o con otro navegador."), 0); }
  keep(x); return true;
}
/** Forgets this phone here and on the server. If the server does not answer, the browser's address stops working anyway. */
export async function turnOff(key = state.key) {
  keep(null);
  if (!("serviceWorker" in navigator)) return;
  const s = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription(); if (!s) return;
  if (key || state.me) await call("POST", "/reminders/off", { endpoint: s.endpoint }, key).catch(() => { /* cancelled below */ });
  await s.unsubscribe();
}
export async function test() { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); await call("POST", "/reminders/test", { endpoint: s?.endpoint ?? "" }); }
/** On opening the app: browsers change the address now and then, and the language may be another. Also cleans up when the person was deleted, or now has an account of their own. */
export async function refresh() {
  const x = saved(); if (!x || pushState() !== "on" || !state.household || state.offline) return;
  if (!state.household.people.some((p) => p.id === x.person && canEdit(p))) return turnOff();
  await send(x);
}
