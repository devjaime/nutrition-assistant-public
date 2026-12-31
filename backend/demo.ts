/**
 * `npm run demo` (`npm run demo -- --accounts` to try it as it is online, with accounts; add `--plans` for the free and the paid plan): the app and the backoffice with made-up households and three weeks of made-up history. It lives in memory:
 * it does not read or touch local-data/, and it is gone when it stops.
 */
import { openDb } from "./db.ts";
import { exampleFiller, FAMILY_MEALS } from "./example.ts";
import { createHttpServer } from "./http.ts";
import { createReminders } from "./reminders.ts";
import { SCREENS, whereToOpen } from "./screens.ts";

const port = Number(process.env.PORT ?? 4700), host = process.env.HOST ?? "127.0.0.1", adminKey = "demo", accounts = process.argv.includes("--accounts"), plans = process.argv.includes("--plans");
const { service: s, fill } = exampleFiller(await openDb({}));
console.log("Building made-up households, about half a minute...");
const family = await fill("family", "Familia de ejemplo", "es", 14, 0.92, FAMILY_MEALS), couple = await fill("prediabetes", "Made-up couple", "en", 23, 0.85);
await fill("over-budget", "Casa apretada", "es", 5, 0.6);
const reminders = createReminders(s, { accounts }); reminders.start();
createHttpServer(s, { adminKey, screens: SCREENS, accounts, plans, closed: accounts, signUp: accounts, contact: accounts ? "privacy@example.com" : undefined, reminders }).listen(port, host, () => console.log(`Demo ready. Ctrl+C to stop it; nothing is saved.
${whereToOpen(host, port)}
Family (es): http://localhost:${port}/#key=${family}
Couple (en): http://localhost:${port}/#key=${couple}
Backoffice key: ${adminKey}`));
