/** Builds what Vercel publishes, in .vercel/output: the screens as files and the backend as two private functions: one answers the app and the other sends the reminders. Nothing else of the repository is served. */
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";
import { PAGES, POLICY } from "../backend/screens.ts";
import "../web/build.mjs";

const root = path.join(import.meta.dirname, ".."), out = path.join(root, ".vercel", "output"), fn = path.join(out, "functions", "api.func"), reminders = path.join(out, "functions", "send-reminders.func");
fs.rmSync(out, { recursive: true, force: true });
for (const f of [fn, reminders]) fs.mkdirSync(f, { recursive: true });
fs.cpSync(path.join(root, "dist", "web"), path.join(out, "static"), { recursive: true });

const bundle = (entryPoints, outdir) => esbuild.build({
  entryPoints, outdir, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", target: "node22",
  external: ["@electric-sql/pglite", "pg-native"], legalComments: "linked", logLevel: "warning",
  banner: { js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);' }, // pg is CommonJS
});
await bundle({ index: path.join(root, "backend/online.ts"), worker: path.join(root, "backend/worker.ts") }, fn);
await bundle({ index: path.join(root, "backend/online-reminders.ts") }, reminders);
for (const f of [fn, reminders]) fs.copyFileSync(path.join(root, "backend/schema.sql"), path.join(f, "schema.sql"));
const json = (file, x) => fs.writeFileSync(file, JSON.stringify(x, null, 2) + "\n");
const settings = { runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 120, regions: ["gru1"] }; // São Paulo, next to the database
json(path.join(fn, ".vc-config.json"), settings);
json(path.join(reminders, ".vc-config.json"), { ...settings, experimentalTriggers: [{ type: "schedule/v1beta" }] }); // only the scheduler can call it
json(path.join(out, "config.json"), {
  version: 3,
  // Every half hour and only by day: each run keeps the database awake for five minutes, and the free plan has a monthly limit.
  schedules: { reminders: { schedule: "0,30 7-22 * * *", timezone: "America/Santiago", function: "send-reminders" } },
  routes: [
    { src: "/.*", headers: { "content-security-policy": POLICY, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" }, continue: true },
    ...Object.entries(PAGES).filter(([at]) => at !== "/").map(([at, file]) => ({ src: at, dest: `/${file}` })),
    { handle: "filesystem" },
    { src: "/.*", dest: "/api" },
  ],
});
