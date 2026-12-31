/** Gives every example product a made-up page, so the daily check has something to read. Nothing is asked to a real store. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const from = path.join(import.meta.dirname, "..", "engine", "data"), to = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-"));
for (const f of ["foods.json", "recipes.json"]) fs.copyFileSync(path.join(from, f), path.join(to, f));
const products = JSON.parse(fs.readFileSync(path.join(from, "products.json"), "utf8")).map(({ sample: _, ...p }: any, i: number) => ({ ...p, id: `${p.store}-${1000 + i}`, url: `https://www.${p.store}.cl/made-up-${1000 + i}/p` }));
fs.writeFileSync(path.join(to, "products.json"), JSON.stringify(products));
process.env.NUTRITION_CATALOG = to; // read by the modules imported after this one
process.on("exit", () => fs.rmSync(to, { recursive: true, force: true }));
