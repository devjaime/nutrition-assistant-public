/**
 * `NUTRITION_DATA_KEY=... npm run restore -- <file>`: checks a backup. It puts it in a database in memory and opens every value of every household.
 * With `--into` it is also saved in DATABASE_URL, which has to be empty.
 */
import fs from "node:fs";
import { openBackup, restore } from "../backend/backup.ts";
import { openDb } from "../backend/db.ts";
import { createService } from "../backend/service.ts";
import { envDataKey } from "../backend/vault.ts";

const args = process.argv.slice(2), into = args.includes("--into"), name = args.find((x) => !x.startsWith("--")), key = envDataKey(), url = process.env.DATABASE_URL;
if (!name) throw new Error("Say which backup: npm run restore -- <file>");
if (into && !url) throw new Error("Set DATABASE_URL to the empty database.");
const trial = await openDb({ key });
try {
  const copy = openBackup(fs.readFileSync(name), trial.vault); await restore(trial, copy);
  const s = createService(trial), ids = (await trial.q("select id from households")).map((x) => x.id as string);
  for (const id of ids) await s.exportData(id);
  for (const a of await trial.q("select id, email from accounts")) trial.vault.open(a.email, `accounts:${a.id}`);
  console.log(`The backup of ${copy.at} opens whole: ${ids.length} households, ${copy.tables.people.length} people, ${copy.tables.plans.length} menus.`);
  if (into) { const db = await openDb({ url: url!, key }); try { await restore(db, copy); } finally { await db.close(); } console.log("Restored. Everyone has to sign in again."); }
} finally { await trial.close(); }
