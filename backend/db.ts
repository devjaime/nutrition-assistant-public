/** The same database in two places: Postgres inside the process (PGlite) locally, or a Postgres server such as Neon with DATABASE_URL. */
import crypto from "node:crypto";
import fs from "node:fs";
import type { Pool } from "pg";
import { upgrade } from "./upgrade.ts";
import { createVault, localDataKey, type Vault } from "./vault.ts";

type Row = Record<string, any>;
export type Query = (sql: string, values?: unknown[]) => Promise<Row[]>;
export interface Db { q: Query; tx<X>(f: (q: Query) => Promise<X>): Promise<X>; close(): Promise<void>; vault: Vault }

/** Upgrades the tables and checks that the data key is the one that sealed them. */
async function prepare(q: Query, vault: Vault, schema: string, run: (sql: string) => Promise<unknown>) {
  await upgrade(q, vault);
  await run(schema);
  // The pair that signs notifications may come from before the encryption. It is sealed, never replaced: phones only accept that one.
  for (const k of await q("select name, value from app_keys where jsonb_typeof(value) = 'object'")) await q("update app_keys set value = $2::jsonb where name = $1", [k.name, JSON.stringify(vault.seal(k.value, `app_keys:${k.name}`))]);
  const [m] = await q("select value from meta where key = 'data-key'");
  if (!m) await q("insert into meta (key, value) values ('data-key', $1)", [vault.seal("ok", "meta")]);
  else try { vault.open(m.value, "meta"); } catch { throw new Error("The data key is not the one this database was made with, so its data cannot be read. Check NUTRITION_DATA_KEY."); }
}

/** `key` is the data key. Without it, a local folder keeps its own and a database in memory gets one that dies with it. */
export async function openDb(o: { url?: string; folder?: string; key?: Buffer; onPool?: (pool: Pool) => void }): Promise<Db> {
  const schema = fs.readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
  if (o.url) {
    if (!o.key) throw new Error("NUTRITION_DATA_KEY is missing. Run npm run keys to make one.");
    const vault = createVault(o.key);
    const { Pool } = (await import("pg")).default;
    const pool = new Pool({ connectionString: o.url, max: 5 });
    o.onPool?.(pool);
    pool.on("error", (e) => console.error("Lost connection to the database:", e.message));
    const db: Db = {
      q: async (s, v) => (await pool.query(s, v)).rows,
      async tx(f) {
        const c = await pool.connect();
        try { await c.query("begin"); const r = await f(async (s, v) => (await c.query(s, v)).rows); await c.query("commit"); return r; }
        catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
      },
      close: () => pool.end(), vault,
    };
    try { await db.tx(async (q) => { await q("select pg_advisory_xact_lock(72160)"); await prepare(q, vault, schema, q); }); } catch (e) { await pool.end().catch(() => {}); throw e; }
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (o.folder) fs.mkdirSync(o.folder, { recursive: true, mode: 0o700 });
  const vault = createVault(o.key ?? (o.folder ? localDataKey(o.folder) : crypto.randomBytes(32))), db = await PGlite.create(o.folder);
  try { await db.transaction((t) => prepare(async (s, v) => (await t.query<Row>(s, v as any[])).rows, vault, schema, (s) => t.exec(s))); } catch (e) { await db.close().catch(() => {}); throw e; }
  return {
    q: async (s, v) => (await db.query<Row>(s, v as any[])).rows,
    tx: (f) => db.transaction((t) => f(async (s, v) => (await t.query<Row>(s, v as any[])).rows)) as Promise<any>,
    close: () => db.close(), vault,
  };
}
