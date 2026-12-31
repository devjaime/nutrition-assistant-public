import path from "node:path";
import { ensureAdminKey, LOCAL_DATA } from "./admin-key.ts";
import { openDb } from "./db.ts";
import { createHttpServer } from "./http.ts";
import { SCREENS, whereToOpen } from "./screens.ts";
import { createService } from "./service.ts";

const port = Number(process.env.PORT ?? 4600), host = process.env.HOST ?? "127.0.0.1", url = process.env.DATABASE_URL;
const db = await openDb(url ? { url } : { folder: path.join(LOCAL_DATA, "db") });
const server = createHttpServer(createService(db), { adminKey: ensureAdminKey(), screens: SCREENS });
server.on("error", async (e: NodeJS.ErrnoException) => { console.error(e.code === "EADDRINUSE" ? `Port ${port} is already in use. Try PORT=4601 npm run backend` : e.message); await db.close(); process.exit(1); });
server.listen(port, host, () => console.log(`Backend ready at http://${host}:${port} with ${url ? "Postgres" : "the local database in local-data/"}. Ctrl+C to stop it.\n${whereToOpen(host, port)}`));
let closing = false;
for (const x of ["SIGINT", "SIGTERM"] as const) process.on(x, () => { if (closing) return; closing = true; server.closeIdleConnections(); server.close(async () => { await db.close(); process.exit(0); }); });
