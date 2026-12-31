/**
 * Encryption of what a family writes. Each household has its own random key, kept in the database wrapped with the data key,
 * which lives outside it (NUTRITION_DATA_KEY). With the database alone, names and health data cannot be read.
 * AES-256-GCM. Every value is tied to its table, column and row, so it cannot be moved to another place unnoticed.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const VERSION = "v1.";
function seal(key: Buffer, value: unknown, place: string): string {
  const text = Buffer.from(JSON.stringify(value)), small = text.length > 1000, body = small ? zlib.gzipSync(text) : text, iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(place));
  return VERSION + Buffer.concat([Buffer.from([small ? 1 : 0]), iv, c.update(body), c.final(), c.getAuthTag()]).toString("base64url");
}
function open(key: Buffer, text: string, place: string): any {
  if (!text.startsWith(VERSION)) throw new Error("This value is not encrypted as expected.");
  const b = Buffer.from(text.slice(VERSION.length), "base64url");
  if (b.length < 29) throw new Error("This encrypted value is cut.");
  const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(1, 13), { authTagLength: 16 }).setAAD(Buffer.from(place));
  d.setAuthTag(b.subarray(-16));
  const body = Buffer.concat([d.update(b.subarray(13, -16)), d.final()]);
  return JSON.parse((b[0] ? zlib.gunzipSync(body) : body).toString("utf8"));
}

/** Seals and opens the values of one household. `place` says where the value lives, such as `people:<id>`. */
export interface Box { seal(value: unknown, place: string): string; open(text: string, place: string): any; /** Same text, same tag: to find a value without storing it. */ tag(text: string): string }
export interface Vault extends Box {
  newKey(household: string): string;
  box(household: string, wrapped: string): Box;
  /** Backups are sealed for this key. The private half comes from the data key, so there is one secret to keep. */
  backupKeys(): { publicKey: string; privateKey: crypto.KeyObject };
}
const derive = (key: Buffer, use: string) => Buffer.from(crypto.hkdfSync("sha256", key, "nutrition-assistant", use, 32));
const boxWith = (key: Buffer): Box => { const data = derive(key, "values"), tags = derive(key, "tags"); return { seal: (v, p) => seal(data, v, p), open: (t, p) => open(data, t, p), tag: (t) => crypto.createHmac("sha256", tags).update(t).digest("base64url") }; };

export function createVault(key: Buffer): Vault {
  if (key.length !== 32) throw new Error("The data key needs 32 bytes.");
  const wrap = derive(key, "household keys"), known = new Map<string, Box>();
  return {
    ...boxWith(derive(key, "accounts")),
    newKey: (household) => seal(wrap, crypto.randomBytes(32).toString("base64"), `household:${household}`),
    box(household, wrapped) {
      const at = `${household}:${wrapped}`, old = known.get(at);
      if (old) return old;
      const b = boxWith(Buffer.from(open(wrap, wrapped, `household:${household}`), "base64"));
      if (known.size >= 200) known.clear();
      known.set(at, b); return b;
    },
    backupKeys() {
      const der = Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), derive(key, "backups")]); // PKCS 8 header of an X25519 key
      const privateKey = crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
      return { privateKey, publicKey: crypto.createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64") };
    },
  };
}

/** 32 bytes in base64 or hexadecimal, as `npm run keys` or `openssl rand` give them. */
export function parseDataKey(text: string): Buffer {
  const s = text.trim(), b = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, "hex") : /^[\w+/-]{43}=?$/.test(s) ? Buffer.from(s, "base64") : null;
  if (b?.length !== 32) throw new Error("NUTRITION_DATA_KEY needs 32 bytes in base64. Run npm run keys to make one.");
  return b;
}
export function envDataKey(): Buffer {
  if (!process.env.NUTRITION_DATA_KEY) throw new Error("NUTRITION_DATA_KEY is missing. Run npm run keys to make one, and see docs/deploy.md.");
  return parseDataKey(process.env.NUTRITION_DATA_KEY);
}
/** For the local database: NUTRITION_DATA_KEY, or a file next to it. Lose the file and the data cannot be read. */
export function localDataKey(folder: string): Buffer {
  if (process.env.NUTRITION_DATA_KEY) return parseDataKey(process.env.NUTRITION_DATA_KEY);
  const file = path.join(path.dirname(folder), "data-key");
  if (fs.existsSync(file)) return parseDataKey(fs.readFileSync(file, "utf8"));
  fs.mkdirSync(path.dirname(folder), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, crypto.randomBytes(32).toString("base64") + "\n", { mode: 0o600, flag: "wx" });
  return parseDataKey(fs.readFileSync(file, "utf8"));
}
