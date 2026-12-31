/** `DATABASE_URL=... BACKUP_PUBLIC_KEY=... npm run backup -- <folder>`: saves a sealed copy of the database. It only reads, and prints counts, never data. */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { makeBackup } from "../backend/backup.ts";

const { DATABASE_URL: url, BACKUP_PUBLIC_KEY: key } = process.env, folder = process.argv[2] ?? "backups";
if (!url || !key) throw new Error("Set DATABASE_URL and BACKUP_PUBLIC_KEY, see docs/security.md.");
const c = new pg.Client({ connectionString: url });
await c.connect();
try {
  await c.query("begin isolation level repeatable read read only");
  const { file, rows } = await makeBackup(async (s, v) => (await c.query(s, v)).rows, key), name = path.join(folder, `nutrition-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.backup`);
  await c.query("commit");
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); fs.writeFileSync(name, file, { mode: 0o600, flag: "wx" });
  console.log(`${name}, ${Math.ceil(file.length / 1024)} KB\n${Object.entries(rows).map(([k, n]) => `${k} ${n}`).join(", ")}`);
} finally { await c.end(); }
