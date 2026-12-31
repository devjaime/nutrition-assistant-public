/**
 * Copies of the whole database, to keep outside it. What is encrypted there stays encrypted, and the file is sealed again for the public key
 * of the backups: whoever makes or stores a copy cannot open it. Opening one needs the data key.
 */
import crypto from "node:crypto";
import zlib from "node:zlib";
import type { Db, Query } from "./db.ts";
import type { Vault } from "./vault.ts";

/** In the order they are put back. Sessions, links, attempts and phones with reminders are left out: a restored database starts with everyone signed out. */
export const TABLES = ["meta", "households", "people", "accounts", "subscriptions", "labs", "logs", "weigh_ins", "meals_done", "reflections", "prices", "plans", "purchases", "eating_out", "catalog_changes", "store_prices", "price_syncs", "activity", "app_keys"] as const;
export const LEFT_OUT = ["sessions", "invitations", "attempts", "push_devices", "push_sent"];
type Tables = Record<string, object[]>;
const MAGIC = "NABK1";
const keyFrom = (secret: Buffer, once: Buffer) => Buffer.from(crypto.hkdfSync("sha256", secret, once, "nutrition-assistant backup", 32));

/** `q` should be inside one read-only transaction, so that every table is from the same moment. */
export async function makeBackup(q: Query, publicKey: string): Promise<{ file: Buffer; rows: Record<string, number> }> {
  const tables: Tables = {}, at = new Date().toISOString();
  for (const t of TABLES) tables[t] = (await q(`select to_jsonb(x) as x from ${t} x`)).map((r) => r.x);
  if (!tables.meta.length) throw new Error("This database has no data key mark: it is not one of ours, or it is older than the encryption.");
  const to = crypto.createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
  if (to.asymmetricKeyType !== "x25519") throw new Error("BACKUP_PUBLIC_KEY is not the one npm run keys gives.");
  const mine = crypto.generateKeyPairSync("x25519"), once = mine.publicKey.export({ format: "der", type: "spki" }), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", keyFrom(crypto.diffieHellman({ privateKey: mine.privateKey, publicKey: to }), once), iv);
  const body = [c.update(zlib.gzipSync(JSON.stringify({ at, tables }))), c.final()];
  return { file: Buffer.concat([Buffer.from(MAGIC), once, iv, c.getAuthTag(), ...body]), rows: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])) };
}
export function openBackup(file: Buffer, vault: Vault): { at: string; tables: Tables } {
  if (file.subarray(0, 5).toString() !== MAGIC) throw new Error("That file is not a backup of the assistant.");
  const once = file.subarray(5, 49), iv = file.subarray(49, 61), tag = file.subarray(61, 77);
  const secret = crypto.diffieHellman({ privateKey: vault.backupKeys().privateKey, publicKey: crypto.createPublicKey({ key: once, format: "der", type: "spki" }) });
  const d = crypto.createDecipheriv("aes-256-gcm", keyFrom(secret, once), iv, { authTagLength: 16 }); d.setAuthTag(tag);
  try { return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(file.subarray(77)), d.final()])).toString("utf8")); } catch { throw new Error("The backup does not open: it was made for another data key, or the file is damaged."); }
}
/** Only into a database without households, so that it never replaces what is there. */
export const restore = (db: Db, { tables }: { tables: Tables }) => db.tx(async (q) => {
  if ((await q("select 1 from households limit 1")).length || (await q("select 1 from accounts limit 1")).length) throw new Error("This database already has households. Restore into an empty one.");
  await q("delete from meta");
  for (const t of TABLES) {
    if (!tables[t]?.length) continue;
    await q(`insert into ${t} overriding system value select * from jsonb_populate_recordset(null::${t}, $1::jsonb)`, [JSON.stringify(tables[t])]);
    if (t === "price_syncs" || t === "activity") await q(`select setval(pg_get_serial_sequence('${t}', 'id'), (select max(id) from ${t}))`);
  }
});
