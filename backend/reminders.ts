/** Notifications: which phone gets them, for whom, and sending them. Reads households only through the service. */
import type { Lang, Text } from "../engine/i18n.ts";
import { T } from "../engine/i18n.ts";
import type { Meal } from "../engine/types.ts";
import { dueNow, HELLO, messageFor, REMINDERS, TIMES, type Choices, type Facts, type Message, type Reminder } from "../engine/reminders.ts";
import * as webpush from "web-push";
import { z } from "zod";
import { LIVE } from "./accounts.ts";
import { ApiError, notFound, type Service } from "./service.ts";

/** Only the browsers' own push services: the address comes from outside and the server writes to it. */
const PUSH_SERVICES = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;
const endpoint = z.url().max(1000).refine((x) => { try { const u = new URL(x); return u.protocol === "https:" && !u.port && !u.username && PUSH_SERVICES.test(u.hostname); } catch { return false; } });
const time = z.enum(TIMES as [string, ...string[]]), bytes = (n: number) => z.string().regex(/^[\w-]+=*$/).refine((x) => Buffer.from(x, "base64url").length === n);
const kind = z.enum(REMINDERS);
export const ReminderInputs = {
  device: z.strictObject({
    endpoint, keys: z.strictObject({ p256dh: bytes(65), auth: bytes(16) }), lang: z.enum(["en", "es"]),
    choices: z.strictObject({ on: z.array(kind).max(REMINDERS.length), times: z.strictObject(Object.fromEntries(REMINDERS.map((k) => [k, time])) as Record<Reminder, typeof time>), shoppingDay: z.number().int().min(0).max(6), showDish: z.boolean() }),
  }),
  endpoint: z.strictObject({ endpoint }),
};
type Device = z.infer<typeof ReminderInputs.device>;
export interface Target { endpoint: string; keys: { p256dh: string; auth: string } }
interface VapidKeys { publicKey: string; privateKey: string }
export type Send = (to: Target, payload: string, o: { ttl: number; topic: string; keys: VapidKeys }) => Promise<void>;
const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "example.org"; // who sends, as push services ask. Never a person's address
const sendWithWebPush: Send = async (to, payload, o) => {
  await webpush.sendNotification(to, payload, { vapidDetails: { subject: `https://${site}`, ...o.keys }, TTL: o.ttl, urgency: "high", topic: o.topic, timeout: 8000 });
};

const MAX_DEVICES = 30, HOUR = 3600;
export function createReminders(s: Service, o: { now?: () => Date; send?: Send; /** Only phones whose account is still signed in. */ accounts?: boolean } = {}) {
  const db = s.db, now = o.now ?? (() => new Date()), send = o.send ?? sendWithWebPush;
  const local = (d: Date) => { const [date, time] = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" }).format(d).split(" "); return { date, time }; };
  let keys: Promise<VapidKeys> | undefined;
  /** Made once per database. Changing them would silence every phone until it opens the app again. */
  const vapid = () => (keys ??= (async () => {
    await db.q("insert into app_keys (name, value) values ('vapid', $1::jsonb) on conflict do nothing", [JSON.stringify(db.vault.seal(webpush.generateVAPIDKeys(), "app_keys:vapid"))]);
    return db.vault.open((await db.q("select value from app_keys where name = 'vapid'"))[0].value, "app_keys:vapid") as VapidKeys;
  })().catch((e) => { keys = undefined; throw e; }));

  /** Sends, and forgets phones that no longer want notifications. Returns whether it arrived at the push service. */
  async function deliver(d: { id: string; endpoint: string; p256dh: string; auth: string; lang: Lang }, tag: string, m: Message, ttl: number): Promise<boolean> {
    const say = (x: Text) => x[d.lang];
    try { await send({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify({ title: say(m.title), body: say(m.body), url: m.url, tag, lang: d.lang }), { ttl, topic: tag, keys: await vapid() }); return true; }
    catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.q("delete from push_devices where id = $1", [d.id]); else console.error("A notification was not sent:", status ?? "no answer");
      return false;
    }
  }

  async function factsOf(householdId: string, personId: string, date: string, k: Reminder): Promise<Facts | null> {
    const person = (await s.household(householdId)).people.find((p) => p.id === personId);
    if (!person) return null;
    const plan = await s.plan(householdId).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; }), past = await s.history(householdId, personId), name = person.profile.name;
    const logs = past.logs.filter((l) => l.date === date), mine = !!plan && plan.plan.days.some((d) => d.meals.some((m) => m.perPerson.some((p) => p.name === name)));
    const dish = plan?.plan.days[plan.day - 1]?.meals.find((m) => m.meal === k)?.perPerson.find((p) => p.name === name)?.dish;
    let left = 0; // eating out is never written: a locked phone should not say that nobody is home
    if (k === "shopping" && plan) {
      // The list of this week or, once it is all bought, the next one if it starts within three days.
      const week = Math.ceil(plan.day / 7), pending = async (w: number) => (plan.plan.purchases[w - 1] ? (await s.purchases(householdId, w)).lines.filter((l) => !l.done).length : 0);
      if (plan.day <= plan.plan.days.length) left = (await pending(week)) || (week * 7 + 1 - plan.day <= 3 ? await pending(week + 1) : 0);
    }
    return {
      date, unwell: logs.some((l) => l.kind !== "off_plan"), urgent: logs.some((l) => l.redFlags?.length), menu: plan && mine ? { day: plan.day, days: plan.plan.days.length } : null,
      eaten: (plan?.mealsDone ?? []).filter((m) => m.personId === personId && m.date === date).map((m) => m.meal as Meal), ...(dish && dish.kind !== "out" && { dish: dish.name }), left, paused: past.reflections.some((r) => r.date === date),
    };
  }

  const r = {
    publicKey: async () => ({ publicKey: (await vapid()).publicKey }),
    /** Each phone gets the notifications of one person, the one chosen on it. */
    async save(householdId: string, personId: string, x: Device, session?: string) {
      if (!(await s.household(householdId)).people.some((p) => p.id === personId)) throw notFound(T("That person does not exist.", "No existe esa persona."));
      const [{ n }] = await db.q("select count(*)::int as n from push_devices where household_id = $1 and endpoint <> $2", [householdId, x.endpoint]);
      if (n >= MAX_DEVICES) throw new ApiError(409, T("Too many phones already get notifications for this household.", "Ya hay demasiados teléfonos con avisos en esta familia."));
      await db.q(`insert into push_devices (household_id, person_id, endpoint, p256dh, auth, lang, choices, changed_at, session_hash) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
        on conflict (endpoint) do update set household_id = excluded.household_id, person_id = excluded.person_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, choices = excluded.choices, session_hash = excluded.session_hash,
        changed_at = case when push_devices.choices = excluded.choices and push_devices.person_id = excluded.person_id then push_devices.changed_at else excluded.changed_at end`,
        [householdId, personId, x.endpoint, x.keys.p256dh, x.keys.auth, x.lang, JSON.stringify(x.choices), now().toISOString(), session ?? null]);
      return { ok: true };
    },
    async remove(householdId: string, x: { endpoint: string }) { await db.q("delete from push_devices where household_id = $1 and endpoint = $2", [householdId, x.endpoint]); return { ok: true }; },
    async test(householdId: string, x: { endpoint: string }) {
      const [d] = await db.q("select * from push_devices where household_id = $1 and endpoint = $2", [householdId, x.endpoint]);
      if (!d) throw notFound(T("Turn on the notifications on this phone first.", "Activa primero los avisos en este teléfono."));
      const [first] = await db.q("insert into push_sent (device_id, date, kind) values ($1, $2, $3) on conflict do nothing returning kind", [d.id, local(now()).date, `test ${local(now()).time}`]);
      if (!first) throw new ApiError(429, T("Wait a minute before trying again.", "Espera un minuto antes de probar de nuevo."));
      if (!(await deliver(d as any, "hello", HELLO, 300))) throw new ApiError(502, T("The notification could not be sent. Turn them off and on again.", "No se pudo enviar el aviso. Apágalos y vuelve a encenderlos."));
      return { ok: true };
    },
    /** Sends what is due. Safe to run at any time and more than once: each reminder goes out once a day per phone. */
    async sendDue(): Promise<{ sent: number }> {
      const t = local(now()), devices = await db.q(o.accounts ? `select d.* from push_devices d join sessions s on s.token_hash = d.session_hash where ${LIVE}` : "select * from push_devices"), jobs: (() => Promise<void>)[] = [];
      let sent = 0;
      for (const d of devices) for (const k of dueNow(d.choices as Choices, t, local(new Date(d.changed_at)))) jobs.push(async () => {
        const [mine] = await db.q("insert into push_sent (device_id, date, kind) values ($1, $2, $3) on conflict do nothing returning kind", [d.id, t.date, k]);
        if (!mine) return;
        const again = () => db.q("delete from push_sent where device_id = $1 and date = $2 and kind = $3", [d.id, t.date, k]);
        try {
          const f = await factsOf(d.household_id, d.person_id, t.date, k), m = f && messageFor(k, f, d.choices as Choices);
          if (!m) return;
          if (await deliver(d as any, k, m, k === "shopping" || k === "menu" ? 4 * HOUR : HOUR)) sent++; else await again();
        } catch (e) { await again(); console.error("A reminder failed:", e instanceof Error ? e.name : "unknown error"); }
      });
      for (let i = 0; i < jobs.length; i += 10) await Promise.all(jobs.slice(i, i + 10).map((j) => j()));
      if (jobs.length) await db.q("delete from push_sent where date < $1::date - 7", [t.date]);
      return { sent };
    },
    /** For a backend that stays on. Online, a scheduled function calls `sendDue`. */
    start() { let busy = false; const timer = setInterval(async () => { if (busy) return; busy = true; try { await r.sendDue(); } catch (e) { console.error("Reminders:", e instanceof Error ? e.message : "unknown error"); } finally { busy = false; } }, 60_000); timer.unref(); return () => clearInterval(timer); },
  };
  return r;
}
export type Reminders = ReturnType<typeof createReminders>;
