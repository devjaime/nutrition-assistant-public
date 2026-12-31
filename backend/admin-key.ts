/** The admin key: NUTRITION_ADMIN_KEY, or a file in local-data/ that only this user can read. It is never printed. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const LOCAL_DATA = process.env.NUTRITION_DATA ?? path.join(import.meta.dirname, "..", "local-data");
const FILE = path.join(LOCAL_DATA, "admin-key");
export function readAdminKey(): string | undefined {
  return process.env.NUTRITION_ADMIN_KEY || (fs.existsSync(FILE) ? fs.readFileSync(FILE, "utf8").trim() : undefined);
}
export function ensureAdminKey(): string {
  const key = readAdminKey();
  if (key) return key;
  const made = crypto.randomBytes(32).toString("base64url");
  fs.mkdirSync(LOCAL_DATA, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, made + "\n", { mode: 0o600, flag: "wx" });
  return made;
}
