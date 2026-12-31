import fs from "node:fs";
import { parseArgs } from "node:util";
import { parseLang, T, TextError, type Lang, type Text } from "../engine/i18n.ts";
import { importHousehold, OPERATIONS, paramsOf, runOperation, show } from "./admin.ts";
import * as q from "./queries.ts";
import { randomHousehold } from "./random.ts";
import { applyChanges, listHouseholds, openHousehold, openSaved, parseJson, saveHousehold, today, type Changes } from "./households.ts";
import { parseHousehold, SYMPTOMS, type HouseholdJson } from "./schema.ts";

const HELP = T(`Menus and grocery lists from the terminal.

Usage: ./assistant <command> <household> [options]

  households                           List saved households and examples
  new <household> --from <example>     Copy an example to edit it in households/<household>.json
  plan <household>                     Cost, nutrition per person and notices
  goals <household>                    Each person's goals, without building a menu
  week <household> [1-4] [--person X]  The dishes of a week
  day <household> [1-28] [--person X] [--recipes]
  shopping <household> [1-4]           Shopping list for a week
  labs <household> --person X          What the engine reads in their tests
  explain <household> --person X --dish <name or ingredient>
                                       Why they can or cannot eat a dish
  feel <household> --person X --how ${SYMPTOMS.join("|")} [--kcal N]
                                       Save how they feel today and show how the goals change
  search <text>                        Which dishes there are for a taste, such as "french fries"
  change <household> --data '<json>'   Save changes to a saved household
  compare <household> --data '<json>'  Before and after, without saving anything
  check <household>                    Compute the plan again separately and look for failures
  random [count] [--seed N]            Test with made-up households
  random --show N                      Show the made-up household of seed N
  admin                                Administer the backend. Run it alone to see its operations

Changes: {"household":{"monthlyBudget":350000},"people":{"Ana":{"conditions":["prediabetes"]}}}
Per person: tastes, favorites, avoid, allergies, conditions, medications, objective, targetWeightKg, pending and more. See docs/tools.md.
null removes a field. <household> can also be the path of a .json file.
--json gives the whole plan in plan and day. --lang en|es picks the language; without it, your system's language is used.`,
`Menús y listas de compras desde la terminal.

Uso: ./assistant <orden> <hogar> [opciones]

  households                           Lista los hogares guardados y los ejemplos
  new <hogar> --from <ejemplo>         Copia un ejemplo para editarlo en households/<hogar>.json
  plan <hogar>                         Costo, nutrientes por persona y avisos
  goals <hogar>                        Metas de cada persona, sin armar menú
  week <hogar> [1-4] [--person X]      Los platos de una semana
  day <hogar> [1-28] [--person X] [--recipes]
  shopping <hogar> [1-4]               Lista de compras de una semana
  labs <hogar> --person X              Qué lee el motor en sus exámenes
  explain <hogar> --person X --dish <nombre o ingrediente>
                                       Por qué puede o no comer un plato
  feel <hogar> --person X --how ${SYMPTOMS.join("|")} [--kcal N]
                                       Guarda cómo se siente hoy y muestra el cambio de metas
  search <texto>                       Qué platos hay para un gusto, como "papas fritas"
  change <hogar> --data '<json>'       Guarda cambios en un hogar ya guardado
  compare <hogar> --data '<json>'      Antes y después, sin guardar nada
  check <hogar>                        Recalcula el plan aparte y busca fallas
  random [cantidad] [--seed N]         Prueba con hogares inventados
  random --show N                      Muestra el hogar inventado de la semilla N
  admin                                Administra el backend. Escríbelo solo para ver sus operaciones

Cambios: {"household":{"monthlyBudget":350000},"people":{"Ana":{"conditions":["prediabetes"]}}}
Por persona: tastes, favorites, avoid, allergies, conditions, medications, objective, targetWeightKg, pending y más. Mira docs/tools.md.
null borra un campo. <hogar> también puede ser la ruta de un archivo .json.
--json entrega el plan completo en plan y day. --lang en|es elige el idioma; sin eso, se usa el de tu sistema.`);

const adminHelp = (lang: Lang) => [
  T("Usage: ./assistant admin <operation> [options]. The backend has to be running (npm run backend).", "Uso: ./assistant admin <operación> [opciones]. El backend tiene que estar andando (npm run backend).")[lang], "",
  ...Object.entries(OPERATIONS).map(([k, o]) => `  ${[k, ...paramsOf(o).map((p) => `--${p} X`), ...(o.data ? ["--data '<json>'"] : [])].join(" ").padEnd(66)} ${o.about[lang]}`),
  `  ${"import_household <name> --granted-by X".padEnd(66)} ${T("Copy a household from households/ into the backend", "Copia un hogar de households/ al backend")[lang]}`, "",
  T(`--household and --person accept a name or an id. Lists accept --q, --food, --store, --meal and --limit. Deleting needs --yes.
Example of data for save_recipe: '{"minutes":25}'. Use the operation without --data to see its own example.`, `--household y --person aceptan un nombre o un id. Las listas aceptan --q, --food, --store, --meal y --limit. Para borrar hace falta --yes.
Ejemplo de datos para save_recipe: '{"minutes":25}'. Usa la operación sin --data para ver su propio ejemplo.`)[lang]].join("\n");

let lang: Lang = parseLang(process.env.NUTRITION_LANG) ?? parseLang(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG) ?? "en";

async function main(): Promise<number> {
  const s = { type: "string" } as const, b = { type: "boolean" } as const;
  const { values: o, positionals: [command, first, second] } = parseArgs({ allowPositionals: true, options: {
    lang: s, person: s, dish: s, how: s, kcal: s, data: s, from: s, seed: s, show: s, recipes: b, json: b, help: { type: "boolean", short: "h" },
    household: s, week: s, id: s, q: s, food: s, store: s, meal: s, limit: s, period: s, date: s, month: s, account: s, "granted-by": s, yes: b,
  } });
  if (o.lang) { const l = parseLang(o.lang); if (!l) throw new TextError(T(`There is no language "${o.lang}". Use en or es.`, `No hay idioma "${o.lang}". Usa en o es.`)); lang = l; }
  const say = (x: Text | string) => { console.log(typeof x === "string" ? x : x[lang]); return 0; };
  if (!command || command === "help" || (o.help && command !== "admin")) { say(HELP); return command || o.help ? 0 : 1; }
  const number = (x: string | undefined, d: number) => { if (x === undefined) return d; if (!/^\d+$/.test(x)) throw new TextError(T(`"${x}" is not a number.`, `"${x}" no es un número.`)); return +x; };
  const need = (x: string | undefined, en: string, es = en) => { if (!x) throw new TextError(T(`${en} is missing. See ./assistant help.`, `Falta ${es}. Mira ./assistant help.`)); return x; };
  const name = () => need(first, "The household name", "el nombre del hogar");
  const household = (): HouseholdJson => { const x = name(); return x.endsWith(".json") ? parseHousehold(parseJson(fs.readFileSync(x, "utf8"), x)) : openHousehold(x); };
  const data = () => parseJson(need(o.data, "--data"), "--data");

  switch (command) {
    case "households": { const l = listHouseholds(), none = T("none", "ninguno")[lang]; return say(T(`Saved: ${l.saved.join(", ") || none}\nExamples: ${l.examples.join(", ")}`, `Guardados: ${l.saved.join(", ") || none}\nEjemplos: ${l.examples.join(", ")}`)); }
    case "new": { const f = saveHousehold(name(), openHousehold(need(o.from, "--from")), false); return say(T(`Done. Edit it in ${f}`, `Listo. Edítalo en ${f}`)); }
    case "plan": return say(o.json ? JSON.stringify(q.planJson(household(), lang), null, 2) : q.summary(household()));
    case "goals": return say(q.goals(household()));
    case "week": return say(q.week(household(), number(second, 1), o.person));
    case "day": return say(o.json ? JSON.stringify(q.planJson(household(), lang).days[number(second, 1) - 1] ?? null, null, 2) : q.day(household(), number(second, 1), o.person, o.recipes));
    case "shopping": return say(q.purchases(household(), number(second, 1)));
    case "labs": return say(q.labs(household(), need(o.person, "--person")));
    case "explain": return say(q.explain(household(), need(o.person, "--person"), need(o.dish, "--dish")));
    case "feel": {
      const h = openSaved(name()), r = q.feel(h, need(o.person, "--person"), need(o.how, "--how"), h.today ?? today(), o.kcal ? number(o.kcal, 0) : undefined);
      saveHousehold(name(), r.household, true); return say(r.text);
    }
    case "search": return say(q.search([need(first, "The text", "el texto"), second].filter(Boolean).join(" ")));
    case "compare": return say(q.compare(household(), data() as Changes));
    case "change": { const h = applyChanges(openSaved(name()), data() as Changes); saveHousehold(name(), h, true); const g = q.goals(h); return say(T(`Saved.\n\n${g.en}`, `Guardado.\n\n${g.es}`)); }
    case "check": { const r = q.check(household()); say(r.text); return r.ok ? 0 : 2; }
    case "random": {
      if (o.show) return say(JSON.stringify(randomHousehold(number(o.show, 1), "2027-01-15"), null, 2));
      const total = number(first, 50), tty = process.stderr.isTTY, r = q.random(total, number(o.seed, 1), tty ? (i) => process.stderr.write(`\r${i} / ${total}`) : undefined);
      if (tty) process.stderr.write("\r\x1b[K");
      say(r.text); return r.ok ? 0 : 2;
    }
    case "admin": {
      if (!first || o.help) return say(adminHelp(lang));
      if (first === "import_household") return say(show(await importHousehold(need(second, "The household name", "el nombre del hogar"), need(o["granted-by"], "--granted-by"), lang)));
      const op = OPERATIONS[first];
      if (op?.method === "DELETE" && !o.yes) throw new TextError(T(`${op.about.en}. If that is what you want, repeat the command with --yes.`, `${op.about.es}. Si es lo que quieres, repite la orden con --yes.`));
      const { household, person, week, id, q: text, food, store, meal, limit, period, date, month, account } = o;
      const r = await runOperation(first, { household, person, week, id: id ?? second, q: text, food, store, meal, limit, period, date, month, account }, lang, o.data === undefined ? undefined : data());
      return say(o.json ? JSON.stringify(r, null, 2) : first === "create_plan" && r?.plan ? q.describePlan((await runOperation("plan", { household }, "all")).plan) : show(r));
    }
    default: throw new TextError(T(`I do not know the command "${command}". See ./assistant help.`, `No conozco la orden "${command}". Mira ./assistant help.`));
  }
}
main().then((c) => { process.exitCode = c; }, (e) => { console.error(e instanceof TextError ? e.text[lang] : (e as Error).message); process.exitCode = 1; });
