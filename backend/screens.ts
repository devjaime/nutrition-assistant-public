/** Serves the screens built by `npm run build` (dist/web). They are plain files: every piece of data goes through the API and its keys. */
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SCREENS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "web");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".gz": "application/octet-stream", ".txt": "text/plain; charset=utf-8",
};
export const PAGES: Record<string, string> = { "/": "index.html", "/backoffice": "backoffice.html", "/privacy": "index.html" };
/** Nothing from other sites, so health data has nowhere to go. */
export const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** true if the address was a screen. The rest is for the API. */
export function sendScreen(folder: string, req: http.IncomingMessage, res: http.ServerResponse): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const asked = (req.url ?? "/").split("?")[0], name = PAGES[asked] ?? asked.slice(1);
  if (!/^[\w-]+(\/[\w-]+)*(\.[\w-]+)+$/.test(name)) return false; // no "..", no hidden files
  const file = path.join(folder, name), type = TYPES[path.extname(file)];
  if (!type) return false;
  let body: Buffer;
  try { body = fs.readFileSync(file); } catch {
    if (!PAGES[asked]) return false;
    res.writeHead(503, { "content-type": TYPES[".txt"] }); res.end("The screens are not built yet. Run: npm run build\nLas pantallas todavía no están construidas. Ejecuta: npm run build\n"); return true;
  }
  res.writeHead(200, { "content-type": type, "content-length": body.length, "cache-control": "no-cache", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": POLICY });
  res.end(req.method === "HEAD" ? undefined : body); return true;
}

export function whereToOpen(host: string, port: number): string {
  const at = (h: string) => `App: http://${h}:${port}/   Backoffice: http://${h}:${port}/backoffice`;
  if (!["0.0.0.0", "::"].includes(host)) return at(host);
  const lan = Object.values(os.networkInterfaces()).flat().filter((x) => x && x.family === "IPv4" && !x.internal).map((x) => x!.address);
  return ["127.0.0.1", ...lan].map(at).join("\n");
}
