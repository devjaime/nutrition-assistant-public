/** Draws the notification pictures again after changing web/mascot.tsx: `node web/icons/mascot.mjs`. Needs Playwright with Chromium, which the app itself does not use. */
import path from "node:path";
import { createRequire } from "node:module";
import * as esbuild from "esbuild";
const { chromium } = createRequire(import.meta.url)("playwright"), here = import.meta.dirname, mascot = JSON.stringify(path.join(here, "..", "mascot.tsx"));
const code = `import { render } from "preact"; import { Head } from ${mascot};
const face = <svg id="face" width="192" height="192" viewBox="0 0 192 192"><circle cx="96" cy="96" r="96" fill="#8e1f54" /><g transform="translate(14 22) scale(.82)"><Head /></g></svg>;
const badge = <svg id="badge" width="96" height="96" viewBox="16 0 168 168"><path fill="#fff" fill-rule="evenodd" d="M38 17q0-7 7-4l33 20q22-5 44 0l33-20q7-3 7 4l-4 40q8 12 8 27c0 10 9 14 6 18s-12 2-17 10c-10 14-30 22-55 22s-45-8-55-22c-5-8-14-6-17-10s6-8 6-18q0-15 8-27ZM100 72c-9-10-31-12-43-2-9 8-18 20-20 28 15 6 36 6 47-5 5-5 10-7 16-7s11 2 16 7c11 11 32 11 47 5-2-8-11-20-20-28-12-10-34-8-43 2Z" /><circle cx="73" cy="82" r="9" fill="#fff" /><circle cx="127" cy="82" r="9" fill="#fff" /></svg>;
render(<>{face}{badge}</>, document.body);`;
const { outputFiles: [f] } = await esbuild.build({ stdin: { contents: code, loader: "tsx", resolveDir: here }, bundle: true, write: false, jsx: "automatic", jsxImportSource: "preact" });
const browser = await chromium.launch(), page = await browser.newPage();
await page.setContent("<body style='margin:0;background:transparent'>"); await page.addScriptTag({ content: f.text });
for (const [id, name] of [["face", "rulo-192"], ["badge", "rulo-badge"]]) await page.locator(`#${id}`).screenshot({ path: path.join(here, `${name}.png`), omitBackground: true });
await browser.close();
