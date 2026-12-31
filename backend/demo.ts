/**
 * `npm run demo`: the app and the backoffice with made-up households and three weeks of made-up history. It lives in memory:
 * it does not read or touch local-data/, and it is gone when it stops.
 */
import { openDb } from "./db.ts";
import { exampleFiller, FAMILY_MEALS } from "./example.ts";
import { createHttpServer } from "./http.ts";
import { SCREENS, whereToOpen } from "./screens.ts";

const port = Number(process.env.PORT ?? 4700), host = process.env.HOST ?? "127.0.0.1", adminKey = "demo";
const { service: s, fill } = exampleFiller(await openDb({}));
console.log("Building made-up households, about half a minute...");
const family = await fill("family", "Familia de ejemplo", "es", 14, 0.92, FAMILY_MEALS), couple = await fill("prediabetes", "Made-up couple", "en", 23, 0.85);
await fill("over-budget", "Casa apretada", "es", 5, 0.6);
createHttpServer(s, { adminKey, screens: SCREENS }).listen(port, host, () => console.log(`Demo ready. Ctrl+C to stop it; nothing is saved.
${whereToOpen(host, port)}
Family (es): http://127.0.0.1:${port}/#key=${family}
Couple (en): http://127.0.0.1:${port}/#key=${couple}
Backoffice key: ${adminKey}`));
