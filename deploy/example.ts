/** `DATABASE_URL=... npm run example:online`: saves one made-up family in the online database and prints the key that opens it. */
import { createAdmin } from "../backend/admin.ts";
import { exampleFiller, FAMILY_MEALS } from "../backend/example.ts";
import { openDb } from "../backend/db.ts";
import { createService } from "../backend/service.ts";
import { envDataKey } from "../backend/vault.ts";
import { listHouseholds } from "../tools/households.ts";

const url = process.env.DATABASE_URL, name = "Familia de ejemplo";
if (!url) throw new Error("Set DATABASE_URL to the online database.");
if (listHouseholds().saved.includes("family")) throw new Error('There is a saved household called "family". Run this from a clean copy, so real data is never uploaded.');
const db = await openDb({ url, key: envDataKey() });
try {
  if ((await createAdmin(db, createService(db)).households()).some((h) => h.name === name)) throw new Error(`"${name}" is already there. For a new key: ./assistant admin, see docs/deploy.md`);
  console.log("Building the made-up family, about half a minute...");
  console.log(`Ready. Open the site with /#key=${await exampleFiller(db).fill("family", name, "es", 14, 0.92, FAMILY_MEALS)}`);
} finally { await db.close(); }
