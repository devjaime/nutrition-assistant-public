/** Builds the screens into dist/web. `node web/build.mjs --watch` rebuilds on every change. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as esbuild from "esbuild";

const web = import.meta.dirname, root = path.join(web, ".."), out = path.join(root, "dist", "web"), require = createRequire(import.meta.url);
const packageOf = (name) => { let d = path.dirname(require.resolve(name)); while (!fs.existsSync(path.join(d, "package.json")) || JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8")).name !== name) d = path.dirname(d); return d; };
const copy = (from, to) => { const f = path.join(out, to); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.cpSync(from, f, { recursive: true }); };

fs.rmSync(out, { recursive: true, force: true });
for (const f of ["index.html", "backoffice.html", "manifest.webmanifest", "icons"]) copy(path.join(web, f), f);
fs.rmSync(path.join(out, "icons", "mascot.mjs"));
for (const f of ["gabarito", "figtree"]) copy(path.join(packageOf(`@fontsource-variable/${f}`), "files", `${f}-latin-wght-normal.woff2`), `fonts/${f}.woff2`);
// Only used to read lab reports, and only downloaded then.
copy(path.join(packageOf("pdfjs-dist"), "build/pdf.worker.min.mjs"), "vendor/pdf.worker.min.mjs");
copy(path.join(packageOf("tesseract.js"), "dist/worker.min.js"), "vendor/tesseract.worker.min.js");
const core = path.join(root, "node_modules/tesseract.js-core");
for (const f of fs.readdirSync(core)) if (/-lstm\.wasm\.js$/.test(f)) copy(path.join(core, f), `vendor/${f}`);
copy(path.join(packageOf("@tesseract.js-data/spa"), "4.0.0_best_int/spa.traineddata.gz"), "vendor/spa.traineddata.gz");

/** The offline copy needs app.js and every chunk it always loads. A new build gets a new cache, and the old one is deleted. */
const offline = { name: "offline", setup(build) { build.onEnd(({ metafile }) => {
  if (!metafile) return;
  const outputs = Object.fromEntries(Object.entries(metafile.outputs).map(([f, o]) => [path.relative(out, path.resolve(f)), o])), files = new Set();
  const add = (f) => { if (files.has(f) || !outputs[f]) return; files.add(f); for (const i of outputs[f].imports) if (i.kind === "import-statement") add(path.relative(out, path.resolve(i.path))); };
  add("app.js");
  const shell = ["index.html", ...files, "app.css", "fonts/gabarito.woff2", "fonts/figtree.woff2", "icons/icon.svg", "manifest.webmanifest"], hash = createHash("sha256");
  for (const f of shell) hash.update(fs.readFileSync(path.join(out, f)));
  fs.writeFileSync(path.join(out, "sw.js"), fs.readFileSync(path.join(web, "sw.js"), "utf8").replace("= CACHE_NAME", `= "screens-${hash.digest("hex").slice(0, 12)}"`).replace("= SHELL_FILES", `= ${JSON.stringify(shell.map((f) => (f === "index.html" ? "/" : `/${f}`)))}`));
}); } };

const options = {
  entryPoints: ["app.tsx", "backoffice.tsx", "app.css", "backoffice.css"].map((f) => path.join(web, f)), outdir: out, bundle: true, minify: true, format: "esm", splitting: true, chunkNames: "chunks/[name]-[hash]",
  target: ["es2022", "safari16.4"], jsx: "automatic", jsxImportSource: "preact", external: ["/fonts/*"], legalComments: "linked", logLevel: "warning", metafile: true, plugins: [offline],
};
if (process.argv.includes("--watch")) { await (await esbuild.context({ ...options, minify: false })).watch(); console.log("Watching web/"); } else await esbuild.build(options);
