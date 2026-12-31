/**
 * The daily price check. It reads the public page of each product, one request at a time per store and with a pause, only where
 * the store's robots.txt allows it. If a store refuses, it stops until the next day: blocks are never worked around.
 * Prices go to the database, not to the files of the project. Lider does not allow this, so its prices come from receipts.
 */
import type { Product } from "../engine/types.ts";
import type { Db } from "./db.ts";
import type { Service } from "./service.ts";

export const SITES: Record<string, string> = { jumbo: "www.jumbo.cl", santaisabel: "www.santaisabel.cl" };
const AGENT = "price-check/1.0";
/** A jump this big is more likely a different package than a new price: it is not used. */
const TOO_BIG = 3;

export type SyncStatus = "running" | "done" | "blocked" | "failed";
export interface StoreStatus {
  store: string; status: SyncStatus | "never"; lastCheckedAt: string | null; lastTriedAt: string | null;
  products: number; checkedToday: number; changed: number; missing: number; unclear: number; detail: string | null;
}
export interface PriceOptions { fetch?: typeof globalThis.fetch; pause?: number; retryPause?: number; now?: () => Date }

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
class Refused extends Error {}

/** Whether robots.txt lets any robot read the path. The longest rule that matches wins; on a tie, the one that allows. */
export function robotsAllow(robots: string, path: string): boolean {
  let applies = false, reading = false, best = { size: -1, allow: true };
  for (const line of robots.split(/\r?\n/)) {
    const [, field, value] = /^\s*([\w-]+)\s*:\s*([^#]*?)\s*(?:#.*)?$/.exec(line) ?? [];
    if (!field) continue;
    const k = field.toLowerCase();
    if (k === "user-agent") { applies = (reading && applies) || value === "*"; reading = true; continue; }
    if (k !== "allow" && k !== "disallow") continue;
    reading = false;
    if (!applies || !value) continue;
    const rule = new RegExp("^" + value.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replace(/\$(?!$)/g, "\\$"));
    if (rule.test(path) && (value.length > best.size || (value.length === best.size && k === "allow"))) best = { size: value.length, allow: k === "allow" };
  }
  return best.allow;
}
/** Price in the data the page publishes for search engines. Undefined when it cannot be read. */
export function readOffer(html: string, sku?: string): { price: number; inStock: boolean } | undefined {
  for (const [, text] of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data: any;
    try { data = JSON.parse(text); } catch { continue; }
    for (const x of Array.isArray(data) ? data : [data]) {
      if (x?.["@type"] !== "Product" || (sku && x.sku !== undefined && String(x.sku) !== sku)) continue;
      const o = Array.isArray(x.offers) ? x.offers[0] : x.offers, price = Math.round(Number(o?.price));
      if (price > 0 && (!o.priceCurrency || o.priceCurrency === "CLP")) return { price, inStock: !/OutOfStock|Discontinued|SoldOut/i.test(o.availability ?? "") };
    }
  }
  return undefined;
}

export function createPriceSync(db: Db, s: Service, o: PriceOptions = {}) {
  const get = o.fetch ?? globalThis.fetch, pause = o.pause ?? 1000, now = o.now ?? (() => new Date());
  const running = new Map<string, Promise<void>>();
  const halt = new AbortController();
  let stopping = false;
  const localDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(d);
  const ours = (p: Product) => { try { const u = new URL(p.url); return u.protocol === "https:" && u.hostname === SITES[p.store] && !p.sample; } catch { return false; } };
  const productsOf = async (store: string) => (await s.catalogNow(db.q, false)).products.filter((p) => p.id && p.store === store && ours(p));

  async function read(url: string): Promise<{ status: number; text: string; url: string }> {
    for (let n = 0; ; n++) {
      try {
        const r = await get(url, { headers: { "user-agent": AGENT, accept: "text/html,text/plain" }, signal: AbortSignal.any([halt.signal, AbortSignal.timeout(40_000)]) });
        if ([401, 403, 429].includes(r.status)) throw new Refused(`HTTP ${r.status}`);
        if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
        return { status: r.status, text: await r.text(), url: r.url || url };
      } catch (e) { if (e instanceof Refused || stopping || n >= 1) throw e; await wait(o.retryPause ?? 5000); }
    }
  }

  async function check(store: string): Promise<void> {
    const count = { checked: 0, changed: 0, missing: 0, unclear: 0 };
    const [{ id }] = await db.q("insert into price_syncs (store, started_at, status) values ($1, $2, 'running') returning id", [store, now().toISOString()]);
    let status: SyncStatus = "done", detail: string | null = null, inARow = 0;
    try {
      const robots = await read(`https://${SITES[store]}/robots.txt`), rules = robots.status === 200 ? robots.text : "";
      const known = new Map((await db.q("select product_id, price, available, checked_at from store_prices where store = $1", [store])).map((x) => [x.product_id, x]));
      const today = localDay(now());
      for (const p of await productsOf(store)) {
        const old = known.get(p.id);
        if (old && localDay(new Date(old.checked_at)) === today) continue; // picks up where an interrupted check stopped
        if (stopping) throw new Error("The backend was stopped");
        if (!robotsAllow(rules, new URL(p.url).pathname)) throw new Refused("robots.txt does not allow it");
        await wait(pause);
        let price: number | null = null, available = false;
        try {
          const r = await read(p.url), sku = new RegExp(`^${store}-(\\d+)$`).exec(p.id!)?.[1], offer = r.status === 200 && new URL(r.url).hostname === SITES[store] ? readOffer(r.text, sku) : undefined;
          const reference = old?.price ?? p.price;
          if (r.status === 404 || r.status === 410) count.missing++;
          else if (!offer || offer.price > reference * TOO_BIG || offer.price < reference / TOO_BIG) { count.unclear++; if (!offer && ++inARow >= 10) throw new Refused("The pages no longer show the price as before"); continue; }
          else { price = offer.price; available = offer.inStock; if (!available) count.missing++; }
          inARow = 0;
        } catch (e) { if (e instanceof Refused) throw e; count.unclear++; if (++inARow >= 5) throw e; continue; }
        const before = old ? old.price : p.price, changed = price !== null && price !== before;
        if (changed) count.changed++;
        count.checked++;
        await db.q(`insert into store_prices (product_id, store, price, previous_price, available, checked_at, changed_at) values ($1, $2, $3, $4, $5, $6, $7)
          on conflict (product_id) do update set price = coalesce(excluded.price, store_prices.price), previous_price = case when $8 then excluded.previous_price else store_prices.previous_price end,
          available = excluded.available, checked_at = excluded.checked_at, changed_at = coalesce(excluded.changed_at, store_prices.changed_at)`,
          [p.id, store, price, changed ? before : null, available, now().toISOString(), changed ? now().toISOString() : null, changed]);
      }
    } catch (e) { status = e instanceof Refused ? "blocked" : "failed"; detail = (e as Error).message.slice(0, 200); }
    await db.q("update price_syncs set finished_at = $2, status = $3, checked = $4, changed = $5, missing = $6, unclear = $7, detail = $8 where id = $1", [id, now().toISOString(), status, count.checked, count.changed, count.missing, count.unclear, detail]);
  }

  const a = {
    /** Starts the check and does not wait for it. A store that is already being checked is left alone. */
    start(stores = Object.keys(SITES)): string[] {
      const started = stores.filter((x) => SITES[x] && !running.has(x));
      for (const x of started) running.set(x, check(x).catch((e) => console.error("Price check:", x, (e as Error).message)).finally(() => running.delete(x)));
      return started;
    },
    async finished() { await Promise.all(running.values()); },
    /** When each store was last consulted, and how it went. */
    async status(): Promise<StoreStatus[]> {
      const today = localDay(now()), out: StoreStatus[] = [];
      for (const store of Object.keys(SITES)) {
        const [last] = await db.q("select started_at, status, missing, unclear, detail from price_syncs where store = $1 order by id desc limit 1", [store]);
        const rows = await db.q("select checked_at, changed_at from store_prices where store = $1", [store]), times = rows.map((x) => new Date(x.checked_at)), latest = times.length ? new Date(Math.max(...times.map(Number))) : null;
        out.push({ store, status: running.has(store) ? "running" : !last ? "never" : last.status === "running" ? "failed" : last.status, lastCheckedAt: latest?.toISOString() ?? null, lastTriedAt: last ? new Date(last.started_at).toISOString() : null,
          products: (await productsOf(store)).length, checkedToday: times.filter((x) => localDay(x) === today).length, changed: rows.filter((x) => x.changed_at && localDay(new Date(x.changed_at)) === today).length, missing: last?.missing ?? 0, unclear: last?.unclear ?? 0, detail: last?.detail ?? null });
      }
      return out;
    },
    /** The latest prices that moved. */
    async changes(limit = 50) {
      const c = new Map((await s.catalogNow(db.q)).products.map((p) => [p.id, p]));
      return (await db.q("select product_id, store, price, previous_price, changed_at from store_prices where changed_at is not null and available order by changed_at desc, product_id limit $1", [limit]))
        .flatMap((x) => { const p = c.get(x.product_id); return p ? [{ id: x.product_id, name: p.name, store: x.store, before: x.previous_price, price: x.price, changedAt: new Date(x.changed_at).toISOString() }] : []; });
    },
    /** Stores that still need today's check: from 6 in the morning, once a day, and up to three tries if the connection fails. */
    async due(): Promise<string[]> {
      const t = now(), today = localDay(t), hour = +new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", hour12: false }).format(t), out: string[] = [];
      for (const store of Object.keys(SITES)) {
        if (running.has(store) || !(await productsOf(store)).length) continue;
        const rows = await db.q("select started_at, status from price_syncs where store = $1 and started_at > $2::timestamptz - interval '3 days' order by id desc", [store, t.toISOString()]);
        // A check that was cut off goes on where it stopped, without waiting.
        const mine = rows.filter((x) => localDay(new Date(x.started_at)) === today && x.status !== "running");
        if (mine.some((x) => x.status === "done" || x.status === "blocked") || mine.length >= 3) continue;
        if (mine.length && +t - +new Date(mine[0].started_at) < 3600_000) continue;
        if (hour >= 6 || !rows.length) out.push(store);
      }
      return out;
    },
    /** Looks every ten minutes, so a computer that was asleep catches up when it wakes up. */
    daily() {
      const look = async () => { try { const xs = await a.due(); if (xs.length && !stopping) a.start(xs); } catch (e) { console.error("Price check:", (e as Error).message); } };
      const timer = setInterval(look, 600_000); timer.unref(); void look();
      return async () => { stopping = true; halt.abort(); clearInterval(timer); await a.finished(); };
    },
  };
  return a;
}
export type PriceSync = ReturnType<typeof createPriceSync>;
