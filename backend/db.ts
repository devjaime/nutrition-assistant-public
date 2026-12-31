/** The same database in two places: Postgres inside the process (PGlite) locally, or a Postgres server such as Neon with DATABASE_URL. */
import fs from "node:fs";
import type { Pool } from "pg";

type Row = Record<string, any>;
export type Query = (sql: string, values?: unknown[]) => Promise<Row[]>;
export interface Db { q: Query; tx<X>(f: (q: Query) => Promise<X>): Promise<X>; close(): Promise<void> }

export async function openDb(o: { url?: string; folder?: string; onPool?: (pool: Pool) => void }): Promise<Db> {
  const schema = fs.readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
  if (o.url) {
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
      close: () => pool.end(),
    };
    await db.tx(async (q) => { await q("select pg_advisory_xact_lock(72160)"); await q(schema); });
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (o.folder) fs.mkdirSync(o.folder, { recursive: true, mode: 0o700 });
  const db = await PGlite.create(o.folder);
  await db.exec(schema);
  return {
    q: async (s, v) => (await db.query<Row>(s, v as any[])).rows,
    tx: (f) => db.transaction((t) => f(async (s, v) => (await t.query<Row>(s, v as any[])).rows)) as Promise<any>,
    close: () => db.close(),
  };
}
