/** Builds what Vercel publishes, in .vercel/output: the screens as files and the backend as one private function. Nothing else of the repository is served. */
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";
import { PAGES, POLICY } from "../backend/screens.ts";
import "../web/build.mjs";

const root = path.join(import.meta.dirname, ".."), out = path.join(root, ".vercel", "output"), fn = path.join(out, "functions", "api.func");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(fn, { recursive: true });
fs.cpSync(path.join(root, "dist", "web"), path.join(out, "static"), { recursive: true });

await esbuild.build({
  entryPoints: { index: path.join(root, "backend/online.ts"), worker: path.join(root, "backend/worker.ts") }, outdir: fn, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", target: "node22",
  external: ["@electric-sql/pglite", "pg-native"], legalComments: "linked", logLevel: "warning",
  banner: { js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);' }, // pg is CommonJS
});
fs.copyFileSync(path.join(root, "backend/schema.sql"), path.join(fn, "schema.sql"));
const json = (file, x) => fs.writeFileSync(file, JSON.stringify(x, null, 2) + "\n");
json(path.join(fn, ".vc-config.json"), { runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 120, regions: ["gru1"] }); // São Paulo, next to the database
json(path.join(out, "config.json"), {
  version: 3,
  routes: [
    { src: "/.*", headers: { "content-security-policy": POLICY, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" }, continue: true },
    ...Object.entries(PAGES).filter(([at]) => at !== "/").map(([at, file]) => ({ src: at, dest: `/${file}` })),
    { handle: "filesystem" },
    { src: "/.*", dest: "/api" },
  ],
});
