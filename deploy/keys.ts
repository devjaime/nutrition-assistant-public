/** `npm run keys`: makes a data key, or, with NUTRITION_DATA_KEY set, gives only the public key of its backups. */
import crypto from "node:crypto";
import { createVault, parseDataKey } from "../backend/vault.ts";

const given = process.env.NUTRITION_DATA_KEY, key = given ? parseDataKey(given) : crypto.randomBytes(32);
if (!given) console.log(`NUTRITION_DATA_KEY (secret). Save it in a password manager before using it: without it the data and the backups cannot be opened, by anyone.\n${key.toString("base64")}\n`);
console.log(`BACKUP_PUBLIC_KEY (not secret). It only closes backups, it cannot open them.\n${createVault(key).backupKeys().publicKey}`);
