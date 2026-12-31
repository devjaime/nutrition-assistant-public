/** What the backend does, without HTTP. Every query starts from the household that opened the session. */
import crypto from "node:crypto";
import { Worker } from "node:worker_threads";
import { z } from "zod";
import { budgetFor, budgetOfMonth, changeBudget } from "../engine/budget.ts";
import { type CatalogChange, type StorePrice, withChanges, withStorePrices } from "../engine/catalog.ts";
import { joinTexts, same, T, TextError, type Lang, type Text } from "../engine/i18n.ts";
import { catalog as builtIn } from "../tools/households.ts";
import { BudgetChange, FamilyMeal, LabResult, Household as HouseholdSchema, Month, MealId, Person as PersonSchema, LogEntry } from "../tools/schema.ts";
import { leftovers } from "../engine/pantry.ts";
import { computeGoals, validate, type Goals, type Person } from "../engine/goals.ts";
import { interpret } from "../engine/labs.ts";
import type { Household, Plan } from "../engine/plan.ts";
import { addDays, PERIODS, progress, type History } from "../engine/progress.ts";
import { rewards, type RewardHistory } from "../engine/rewards.ts";
import { QUESTIONS } from "../engine/reflections.ts";
import type { Meal } from "../engine/types.ts";
import type { Db, Query } from "./db.ts";
import { sealPlan } from "./upgrade.ts";
import type { Box } from "./vault.ts";

export class ApiError extends TextError { status: number; constructor(status: number, m: Text) { super(m); this.status = status; } }
export const notFound = (m: Text) => new ApiError(404, m);

const Settings = HouseholdSchema.omit({ people: true, today: true, pantry: true, ownPrices: true });
const Profile = PersonSchema.omit({ labs: true, logs: true, weighIns: true, eatenKcal: true });
const Consent = z.strictObject({ grantedBy: z.string().trim().min(1), isGuardian: z.boolean().default(false) });
const date = z.iso.date();
export const Inputs = {
  household: z.strictObject({ name: z.string().trim().min(1).max(80), lang: z.enum(["en", "es"]).default("es"), settings: Settings }),
  settings: z.strictObject({ name: z.string().trim().min(1).max(80).optional(), lang: z.enum(["en", "es"]).optional(), settings: Settings.partial().optional(), pantry: HouseholdSchema.shape.pantry.unwrap().nullable().optional() }),
  person: z.strictObject({ profile: Profile, consent: Consent }),
  profile: Profile.partial().extend({ targetWeightKg: z.number().nullable(), usesHypoglycemics: z.boolean().nullable(), professionalGoals: PersonSchema.shape.professionalGoals.unwrap().nullable(), objective: PersonSchema.shape.objective.unwrap().nullable() }).partial(),
  labs: z.array(LabResult).min(1).max(20),
  entry: LogEntry.partial({ date: true }),
  weighIn: z.strictObject({ kg: z.number().min(8).max(300), date: date.optional() }),
  mealDone: z.strictObject({ done: z.boolean() }),
  reflection: z.strictObject({ mood: z.number().int().min(1).max(5), note: z.string().trim().max(500).optional(), question: z.enum(QUESTIONS.map((x) => x.id) as [string, ...string[]]).optional(), date: date.optional() }),
  budget: BudgetChange.omit({ month: true }),
  eatingOut: z.strictObject({ kind: FamilyMeal.shape.kind, cost: FamilyMeal.shape.cost, date: date.optional(), place: z.string().trim().min(1).max(80).optional() }),
  purchase: z.strictObject({ done: z.boolean(), actualPrice: z.number().int().min(0).max(10_000_000).optional() }),
  price: z.strictObject({ food: z.string(), store: z.enum(["jumbo", "santaisabel", "lider"]), name: z.string().trim().min(1).max(200), grams: z.number().positive().max(50_000), price: z.number().int().positive().max(1_000_000), date: date.optional() }),
};

const DAY_MS = 864e5, json = JSON.stringify;
export const hash = (x: string) => crypto.createHash("sha256").update(x).digest("hex");
const isUuid = (x: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const withoutNulls = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

interface House { box: Box; lang: Lang; createdAt: string; name: string; settings: any; pantry: Household["pantry"] | null }
export interface Member { id: string; name: string; sharing: "private" | "household"; profile: any; consent: any }
/** Where each sealed value lives, see vault.ts. */
const PLACES = {
  labs: (x: any) => `labs:${x.person_id}:${x.date}:${x.tag}`, logs: (x: any) => `logs:${x.id}`,
  weigh_ins: (x: any) => `weigh_ins:${x.person_id}:${x.date}`, reflections: (x: any) => `reflections:${x.person_id}:${x.date}`,
};

export interface Options { today?: () => string; steps?: number; threads?: number; /** Menus a household can build in 24 hours. */ dailyPlans?: number; /** Where the worker is, when the code is bundled. */ worker?: URL }

export function createService(db: Db, o: Options = {}) {
  const today = o.today ?? (() => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date()));
  const building = new Set<string>(), queue: (() => void)[] = [];
  let busy = 0;

  /** The tables that come with the app plus what the administration changed. */
  const changes = async (q: Query) => (await q("select kind, id, data from catalog_changes order by updated_at")) as CatalogChange[];
  const storePrices = async (q: Query) => (await q("select product_id, price, available, checked_at from store_prices")).map((x): StorePrice => ({ id: x.product_id, price: x.price, available: x.available, checkedAt: new Date(x.checked_at).toISOString() }));
  /** With the prices of the daily check, unless `synced` is false. */
  const catalogNow = async (q: Query, synced = true) => { const c = withChanges(builtIn, await changes(q)); return synced ? withStorePrices(c, await storePrices(q)) : c; };

  async function build(household: Household): Promise<Plan> {
    if (busy >= (o.threads ?? 2)) await new Promise<void>((ok) => queue.push(ok)); else busy++;
    try {
      const catalogChanges = await changes(db.q), prices = await storePrices(db.q);
      return await new Promise<Plan>((ok, bad) => {
        const w = new Worker(o.worker ?? new URL("./worker.ts", import.meta.url), { workerData: { household, steps: o.steps, changes: catalogChanges, prices } });
        w.once("message", (m) => (m.error ? bad(new ApiError(422, m.error)) : ok(m.plan)));
        w.once("error", bad); w.once("exit", (c) => bad(new Error(`The engine closed on its own (${c}).`)));
      });
    } finally { const s = queue.shift(); if (s) s(); else busy--; }
  }

  const notFuture = (f: string) => { if (f > today()) throw new ApiError(400, T("The date cannot be in the future.", "La fecha no puede ser futura.")); return f; };
  function checkPerson(p: object, c: z.infer<typeof Consent>) {
    const x = p as Person, e = validate(x);
    if (e.length) throw new ApiError(400, joinTexts(e, " "));
    if (x.age < 16 && !c.isGuardian) throw new ApiError(400, T("For children under 16, a parent or guardian has to authorize the use of their data.", "Para menores de 16 años, su madre, padre o tutor debe autorizar el uso de sus datos."));
  }
  /** The household with what it wrote, opened. `lock` holds the row until the transaction ends. */
  async function houseOf(q: Query, id: string, lock = false): Promise<House> {
    const [f] = isUuid(id) ? await q(`select id, lang, data_key, data, created_at::text as created from households where id = $1${lock ? " for update" : ""}`, [id]) : [];
    if (!f) throw notFound(T("That household does not exist.", "Esa familia no existe."));
    const box = db.vault.box(f.id, f.data_key);
    return { box, lang: f.lang, createdAt: f.created, ...box.open(f.data, `households:${f.id}`) };
  }
  const saveHouse = (q: Query, id: string, { box, name, settings, pantry }: House) => q("update households set data = $2 where id = $1", [id, box.seal({ name, settings, pantry: pantry ?? null }, `households:${id}`)]);
  const openPerson = (box: Box, p: any): Member => { const x = box.open(p.data, `people:${p.id}`); return { id: p.id, name: x.profile.name, sharing: p.sharing, ...x }; };
  const peopleOf = async (q: Query, id: string, box: Box) => (await q("select id, data, sharing from people where household_id = $1 order by created_at, id", [id])).map((p) => openPerson(box, p));
  /** What the people of a household logged in a table, by date. */
  const logged = async (q: Query, table: keyof typeof PLACES, box: Box, where: string, values: unknown[], order = "x.date") =>
    (await q(`select x.*, x.date::text as date from ${table} x join people p on p.id = x.person_id where ${where} order by ${order}`, values)).map((x) => ({ id: x.id, person: x.person_id as string, date: x.date as string, ...box.open(x.data, PLACES[table](x)) }));
  const putWeight = (q: Query, box: Box, person: string, day: string, kg: number) => q("insert into weigh_ins (person_id, date, data) values ($1, $2, $3) on conflict (person_id, date) do update set data = excluded.data", [person, day, box.seal({ kg }, PLACES.weigh_ins({ person_id: person, date: day }))]);

  async function personOf(q: Query, householdId: string, id: string) {
    const { box } = await houseOf(q, householdId), [p] = isUuid(id) ? await q("select id, data, sharing from people where id = $1 and household_id = $2", [id, householdId]) : [];
    if (!p) throw notFound(T("That person does not exist.", "No existe esa persona."));
    return { ...openPerson(box, p), box };
  }
  const current = async (q: Query, householdId: string) => {
    const [v] = await q("select id, starts_on::text, data from plans where household_id = $1 and ends_on is null", [householdId]);
    return v && { id: v.id as string, starts_on: v.starts_on as string, ...((await houseOf(q, householdId)).box.open(v.data, `plans:${v.id}`) as { input: Household; plan: Plan }) };
  };
  const daysSince = (startsOn: string) => Math.max(0, Math.round((Date.parse(today()) - Date.parse(startsOn)) / DAY_MS));
  const doneItems = (q: Query, plan: string) => q("select week, food, actual_price, date::text from purchases where plan_id = $1", [plan]);

  /** What is at home today: what the household declared or, if nothing, what was bought from the plan minus what was eaten. */
  async function atHome(q: Query, householdId: string) {
    const f = await houseOf(q, householdId);
    if (f.pantry) return f.pantry as Household["pantry"];
    const v = await current(q, householdId);
    if (!v) return undefined;
    const si = new Set((await doneItems(q, v.id)).map((c) => `${c.week}:${c.food}`));
    return leftovers(await catalogNow(q), v.input, v.plan, daysSince(v.starts_on), (s, a) => si.has(`${s}:${a}`));
  }

  /** Whether what the family entered since then would give a different menu. */
  function outdated(now: Household, goals: Goals[], v: { input: Household; plan: Plan }): boolean {
    const sorted = (x: any): any => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
    if (budgetFor(now, v.input.today!) !== v.plan.monthlyBudget) return true;
    const key = ({ people, today: _, pantry: __, ownPrices: ___, monthlyBudget: ____, budgetChanges: _____, ...settings }: Household) => json(sorted([settings, people.map(({ name, diet, tastes, favorites, allergies, avoid, conditions, noDiet, professionalGoals }) => ({ name, diet, tastes, favorites, allergies, avoid, conditions, noDiet, professionalGoals }))]));
    if (key(now) !== key(v.input)) return true;
    return goals.some((g) => { const w = v.plan.goals.find((x) => x.name === g.name); return !w || w.hasMenu !== g.hasMenu || Math.abs(w.kcal - g.kcal) >= 50 || json([...w.guidelines].sort()) !== json([...g.guidelines].sort()); });
  }

  /** Puts everything saved into the shape the engine expects. */
  async function householdOf(q: Query, householdId: string, withPantry = true): Promise<Household> {
    const f = await houseOf(q, householdId), ps = await peopleOf(q, householdId, f.box);
    const of = (t: keyof typeof PLACES) => logged(q, t, f.box, "p.household_id = $1", [householdId]);
    const labs = await of("labs"), logs = await of("logs"), weighIns = await of("weigh_ins");
    const prices = await q("select food, store, name, grams, price, date::text from prices where household_id = $1", [householdId]);
    // The scale corrects the expenditure, only for the period in which they ate with these menus (up to 6 weeks).
    const plans = (await q("select id, starts_on::text, coalesce(ends_on, $2::date)::text as end, summary from plans where household_id = $1 and coalesce(ends_on, $2::date) >= $2::date - 42 order by starts_on", [householdId, today()])).map((v) => ({ starts_on: v.starts_on as string, end: v.end as string, summary: f.box.open(v.summary, `plans.summary:${v.id}`).summary }));
    const ateFrom = (name: string) => {
      let days = 0, kcal = 0, since = "";
      for (const v of plans) {
        const r = v.summary.find((x: any) => x.name === name), d = Math.min(28, (Date.parse(v.end) - Date.parse(v.starts_on)) / DAY_MS);
        if (r && d > 0) { days += d; kcal += d * r.average.kcal; since ||= v.starts_on; }
      }
      return days ? { kcal: kcal / days, since } : null;
    };
    const people = ps.map((p) => {
      const mine = (xs: any[]) => xs.filter((x) => x.person === p.id), c = ateFrom(p.profile.name);
      const kg = mine(weighIns), since = kg.filter((x) => c && x.date >= c.since).map((x) => ({ date: x.date, kg: x.kg }));
      return {
        ...p.profile, ...(kg.length && { weightKg: kg.at(-1).kg }),
        labs: mine(labs).map((x) => ({ test: x.test, value: x.value, date: x.date, confirmed: true })),
        logs: mine(logs).map((x) => withoutNulls({ kind: x.kind, date: x.date, redFlags: x.redFlags, approxKcal: x.approxKcal })),
        ...(c && since.length > 1 && { weighIns: since, eatenKcal: c.kcal }),
      } as Person;
    });
    const pantry = withPantry ? await atHome(q, householdId) : undefined;
    return { ...f.settings, people, today: today(), ...(pantry && { pantry }), ownPrices: prices.map(({ date, ...x }) => ({ ...x, url: "", capturedAt: date })) } as Household;
  }

  async function goalsOf(q: Query, householdId: string, name: string) {
    const h = await householdOf(q, householdId, false);
    return computeGoals(h.people.find((p) => p.name === name)!, today());
  }

  /** Days on which the person had a menu to follow. */
  async function menuDatesOf(householdId: string, name: string): Promise<Set<string>> {
    const { box } = await houseOf(db.q, householdId), rows = await db.q("select id, starts_on::text as since, coalesce(ends_on, $2::date)::text as until, ends_on is null as current, summary from plans where household_id = $1", [householdId, today()]), dates = new Set<string>();
    const plans = rows.map((v) => { const x = box.open(v.summary, `plans.summary:${v.id}`); return { ...v, mine: x.days > 0 && x.summary.some((y: any) => y.name === name) } as any; });
    for (const v of plans) if (v.mine) for (let d = v.since, n = 0; n < 28 && (d < v.until || (v.current && d <= v.until)); d = addDays(d, 1), n++) dates.add(d);
    return dates;
  }

  const outingsOf = async (householdId: string, box: Box, since = "1900-01-01") => (await db.q("select id, date::text, kind, data from eating_out where household_id = $1 and date >= $2::date order by eating_out.date desc, created_at desc", [householdId, since]))
    .map(({ data, ...x }) => ({ ...x, ...box.open(data, `eating_out:${x.id}`) }) as { id: string; date: string; kind: "out" | "delivery"; cost: number; place: string | null });

  const s = {
    houseOf, peopleOf, personOf,
    db, today, catalogNow,
    async createHousehold(x: z.input<typeof Inputs.household>, q: Query = db.q) {
      const key = crypto.randomBytes(24).toString("base64url");
      const id = crypto.randomUUID(), dataKey = db.vault.newKey(id);
      await q("insert into households (id, key_hash, data_key, data, lang) values ($1, $2, $3, $4, $5)", [id, hash(key), dataKey, db.vault.box(id, dataKey).seal({ name: x.name, settings: x.settings, pantry: null }, `households:${id}`), x.lang ?? "es"]);
      return { id, key };
    },
    async authenticate(key: string): Promise<{ id: string; lang: Lang }> {
      const [f] = key ? await db.q("select id, lang from households where key_hash = $1", [hash(key)]) : [];
      if (!f) throw new ApiError(401, T("Your household key is missing or not valid.", "Falta la llave de tu familia o no es válida."));
      return { id: f.id, lang: f.lang };
    },
    /** Gives the household a new key and cancels the old one. */
    async newKey(id: string) {
      const key = crypto.randomBytes(24).toString("base64url");
      await db.q("update households set key_hash = $2 where id = $1", [id, hash(key)]);
      await db.q("delete from push_devices where household_id = $1 and session_hash is null", [id]); // whoever had the old key stops getting notifications
      return { id, key };
    },
    async household(id: string) {
      const f = await houseOf(db.q, id), people = await peopleOf(db.q, id, f.box);
      const now = await householdOf(db.q, id, false), goals = now.people.map((p) => computeGoals(p, today())), v = await current(db.q, id);
      return {
        id, name: f.name, lang: f.lang, settings: f.settings, createdAt: f.createdAt, today: today(), budget: { month: today().slice(0, 7), amount: budgetOfMonth(f.settings, today().slice(0, 7)) }, atHome: (await atHome(db.q, id)) ?? {}, menuOutdated: !!v && outdated(now, goals, v),
        people: people.map(({ id, profile, consent, sharing }, i) => ({ id, profile, consent, sharing, weightKg: now.people[i].weightKg, goals: goals[i] })),
      };
    },
    updateHousehold: (id: string, x: z.infer<typeof Inputs.settings>) => db.tx(async (q) => {
      const { foods } = await catalogNow(q), badItems = Object.keys(x.pantry ?? {}).filter((a) => !foods[a]);
      if (badItems.length) throw new ApiError(400, T(`I do not know these foods: ${badItems.join(", ")}.`, `No conozco estos alimentos: ${badItems.join(", ")}.`));
      const f = await houseOf(q, id, true);
      const changed = { ...f.settings, ...x.settings }, month = today().slice(0, 7);
      // With a budget that changes over time, "the budget is X" means from this month on, and what was said for the past stays.
      if (x.settings?.monthlyBudget !== undefined && !x.settings.budgetChanges && f.settings.budgetChanges?.length) { changed.monthlyBudget = f.settings.monthlyBudget; changed.budgetChanges = changeBudget(f.settings.budgetChanges, { month, amount: x.settings.monthlyBudget }); }
      await saveHouse(q, id, { ...f, name: x.name ?? f.name, settings: changed, pantry: x.pantry === undefined ? f.pantry : x.pantry });
      if (x.lang) await q("update households set lang = $2 where id = $1", [id, x.lang]);
      return { ok: true };
    }),
    async deleteHousehold(id: string) { await db.q("delete from households where id = $1", [id]); return { ok: true }; },
    async exportData(id: string) {
      const { box, name, lang, settings, createdAt } = await houseOf(db.q, id), people = await peopleOf(db.q, id, box), names = new Map(people.map((p) => [p.id, p.name]));
      const consents = people.map((p) => ({ name: p.name, consent: p.consent })), named = ({ person, id: _, ...x }: any) => ({ name: names.get(person), ...x });
      const plans = (await db.q(`select id, starts_on::text as "startsOn", ends_on::text as "endsOn", data from plans where household_id = $1 order by created_at`, [id])).map(({ data, ...v }) => ({ ...v, ...(box.open(data, `plans:${v.id}`) as { input: Household; plan: Plan }) }));
      const purchases = await db.q(`select c.plan_id as "planId", c.week, c.food, c.date::text, c.actual_price as "actualPrice" from purchases c join plans p on p.id = c.plan_id where p.household_id = $1`, [id]);
      const weighIns = (await logged(db.q, "weigh_ins", box, "p.household_id = $1", [id])).map(named), reflections = (await logged(db.q, "reflections", box, "p.household_id = $1", [id])).map(named);
      const mealsDone = (await db.q("select x.person_id as person, x.date::text, x.meal from meals_done x join people p on p.id = x.person_id where p.household_id = $1 order by x.date", [id])).map(named);
      const reminders = (await db.q("select person_id as person, lang, choices from push_devices where household_id = $1 order by created_at", [id])).map(named);
      const eatingOut = (await outingsOf(id, box)).map(({ id: _, ...x }) => x).reverse();
      return { settings: { name, lang, settings, created_at: createdAt }, consents, reminders, eatingOut, household: await householdOf(db.q, id), weighIns, mealsDone, reflections, plans, purchases };
    },

    createPerson: (householdId: string, x: z.infer<typeof Inputs.person>) => db.tx(async (q) => {
      checkPerson(x.profile, x.consent);
      const { box } = await houseOf(q, householdId, true), others = await peopleOf(q, householdId, box);
      if (others.length >= 10) throw new ApiError(409, T("A household can have up to 10 people.", "Una familia puede tener hasta 10 personas."));
      if (others.some((p) => p.name === x.profile.name)) throw new ApiError(409, T("There is already someone with that name.", "Ya hay alguien con ese nombre."));
      const id = crypto.randomUUID();
      await q("insert into people (id, household_id, data) values ($1, $2, $3)", [id, householdId, box.seal({ profile: x.profile, consent: { ...x.consent, date: today() } }, `people:${id}`)]);
      await putWeight(q, box, id, today(), x.profile.weightKg);
      return { id, goals: await goalsOf(q, householdId, x.profile.name) };
    }),
    updatePerson: (householdId: string, id: string, x: z.infer<typeof Inputs.profile>) => db.tx(async (q) => {
      await houseOf(q, householdId, true); // one change at a time, so two people never end up with the same name
      const p = await personOf(q, householdId, id), profile = withoutNulls({ ...p.profile, ...x }) as any;
      checkPerson(profile, p.consent);
      if (profile.name !== p.name && (await peopleOf(q, householdId, p.box)).some((y) => y.name === profile.name)) throw new ApiError(409, T("There is already someone with that name.", "Ya hay alguien con ese nombre."));
      await q("update people set data = $2 where id = $1", [id, p.box.seal({ profile, consent: p.consent }, `people:${id}`)]);
      if (x.weightKg !== undefined) await putWeight(q, p.box, id, today(), x.weightKg);
      return { goals: await goalsOf(q, householdId, profile.name) };
    }),
    /** Plans keep a copy of the person's data, so they are deleted too. What is at home is kept. */
    async removePerson(q: Query, householdId: string, id: string) {
      const f = await houseOf(q, householdId, true); await personOf(q, householdId, id);
      await saveHouse(q, householdId, { ...f, pantry: await atHome(q, householdId) });
      await q("delete from plans where household_id = $1", [householdId]);
      await q("delete from people where id = $1", [id]);
    },
    deletePerson: (householdId: string, id: string) => db.tx(async (q) => {
      await s.removePerson(q, householdId, id);
      return { ok: true, notice: T("The menus were deleted too, because they contained their data. Create a new one.", "Se borraron también los menús, porque contenían sus datos. Crea uno nuevo.") };
    }),

    saveLabs: (householdId: string, id: string, xs: z.infer<typeof Inputs.labs>) => db.tx(async (q) => {
      const p = await personOf(q, householdId, id);
      if (xs.some((x) => !x.confirmed)) throw new ApiError(400, T("Confirm each value against the report before saving it.", "Confirma cada valor contra el informe antes de guardarlo."));
      for (const x of xs) { // an impossible value is not saved
        const r = interpret([x], { age: 30 }, x.date);
        if (!r.readings.length) throw new ApiError(400, r.notices[0] ?? T("Check that value.", "Revisa ese valor."));
        const tag = p.box.tag(x.test), day = notFuture(x.date);
        await q("insert into labs (person_id, tag, date, data) values ($1, $2, $3, $4) on conflict (person_id, tag, date) do update set data = excluded.data", [id, tag, day, p.box.seal({ test: x.test, value: x.value }, PLACES.labs({ person_id: id, date: day, tag }))]);
      }
      return { goals: await goalsOf(q, householdId, p.name) };
    }),
    log: (householdId: string, id: string, x: z.infer<typeof Inputs.entry>) => db.tx(async (q) => {
      const p = await personOf(q, householdId, id), before = await goalsOf(q, householdId, p.name);
      const log = crypto.randomUUID();
      await q("insert into logs (id, person_id, date, data) values ($1, $2, $3, $4)", [log, id, notFuture(x.date ?? today()), p.box.seal({ kind: x.kind, redFlags: x.redFlags?.length ? x.redFlags : null, approxKcal: x.approxKcal ?? null }, PLACES.logs({ id: log }))]);
      const goals = await goalsOf(q, householdId, p.name), v = await current(q, householdId);
      const inPlan = v?.plan.goals.find((m: any) => m.name === p.name)?.kcal ?? before.kcal;
      return { urgent: goals.adjustment.urgent, messages: goals.adjustment.messages, kcal: goals.kcal, shouldRebuild: !goals.adjustment.urgent && Math.abs(goals.kcal - inPlan) >= 50 };
    }),
    weigh: (householdId: string, id: string, x: z.infer<typeof Inputs.weighIn>) => db.tx(async (q) => {
      const p = await personOf(q, householdId, id);
      await putWeight(q, p.box, id, notFuture(x.date ?? today()), x.kg);
      return { goals: await goalsOf(q, householdId, p.name) };
    }),

    async removeLog(householdId: string, id: string, log: string) {
      await personOf(db.q, householdId, id);
      const gone = isUuid(log) ? await db.q("delete from logs where id = $1 and person_id = $2 returning id", [log, id]) : [];
      if (!gone.length) throw notFound(T("That log does not exist.", "Ese registro no existe."));
      return { ok: true };
    },
    async markMeal(householdId: string, id: string, day: string, meal: string, x: z.infer<typeof Inputs.mealDone>) {
      await personOf(db.q, householdId, id);
      if (!date.safeParse(day).success || !MealId.safeParse(meal).success) throw new ApiError(400, T("Use a date such as 2027-01-15 and breakfast, lunch, dinner or snack.", "Usa una fecha como 2027-01-15 y breakfast, lunch, dinner o snack."));
      if (x.done) await db.q("insert into meals_done (person_id, date, meal) values ($1, $2, $3) on conflict do nothing", [id, notFuture(day), meal]);
      else await db.q("delete from meals_done where person_id = $1 and date = $2 and meal = $3", [id, day, meal]);
      return { ok: true };
    },
    /** One a day: writing again replaces it. */
    async reflect(householdId: string, id: string, x: z.infer<typeof Inputs.reflection>) {
      const { box } = await personOf(db.q, householdId, id), day = notFuture(x.date ?? today());
      await db.q("insert into reflections (person_id, date, data) values ($1, $2, $3) on conflict (person_id, date) do update set data = excluded.data", [id, day, box.seal({ mood: x.mood, question: x.question ?? null, note: x.note || null }, PLACES.reflections({ person_id: id, date: day }))]);
      return { ok: true };
    },
    async removeReflection(householdId: string, id: string, day: string) {
      await personOf(db.q, householdId, id);
      const gone = date.safeParse(day).success ? await db.q("delete from reflections where person_id = $1 and date = $2 returning date", [id, day]) : [];
      if (!gone.length) throw notFound(T("There is no reflection on that day.", "No hay una reflexión ese día."));
      return { ok: true };
    },
    /** Everything the person logged in the last 12 months or so. */
    async history(householdId: string, id: string) {
      const { box } = await personOf(db.q, householdId, id), since = addDays(today(), -400), get = async (t: keyof typeof PLACES, order = "x.date desc") => (await logged(db.q, t, box, "x.person_id = $1 and x.date >= $2", [id, since], order)).map(({ person: _, id: log, ...x }) => (t === "logs" ? { id: log, ...x } : x));
      return {
        weighIns: await get("weigh_ins"), labs: await get("labs"), meals: await db.q("select date::text, meal from meals_done where person_id = $1 and date >= $2 order by meals_done.date desc", [id, since]),
        logs: await get("logs", "x.date desc, x.created_at desc"), reflections: await get("reflections"),
      };
    },
    async progress(householdId: string, id: string, asked = "week") {
      const period = PERIODS.find((x) => x === asked), p = await personOf(db.q, householdId, id);
      if (!period) throw new ApiError(400, T("The period is day, week, month or year.", "El período es day, week, month o year."));
      const dates = await menuDatesOf(householdId, p.name);
      return progress((await s.history(householdId, id)) as unknown as History, period, today(), dates, { hideWeight: p.profile.age < 18 || !!p.profile.conditions?.includes("eating_disorder") });
    },
    /** Streak, points, goals of the day and stickers, from everything ever logged. */
    async rewards(householdId: string, id: string) {
      const p = await personOf(db.q, householdId, id), get = (t: keyof typeof PLACES) => logged(db.q, t, p.box, "x.person_id = $1", [id]);
      const h = { weighIns: await get("weigh_ins"), meals: await db.q("select date::text, meal from meals_done where person_id = $1", [id]), logs: await get("logs"), reflections: await get("reflections") };
      return rewards(h as unknown as RewardHistory, today(), await menuDatesOf(householdId, p.name), { off: !!p.profile.conditions?.includes("eating_disorder") });
    },

    /** Creates the menu, or rebuilds it from today counting what is already at home. */
    async createPlan(householdId: string) {
      if (building.has(householdId)) throw new ApiError(409, T("We are already building a menu for your household. Wait a few seconds.", "Ya estamos armando un menú para tu familia. Espera unos segundos."));
      building.add(householdId);
      try {
        if (o.dailyPlans && (await db.q("select count(*)::int as n from plans where household_id = $1 and created_at > now() - interval '24 hours'", [householdId]))[0].n >= o.dailyPlans) throw new ApiError(429, T("You already built many menus today. Try again tomorrow.", "Ya armaste muchos menús hoy. Prueba de nuevo mañana."));
        const household = await householdOf(db.q, householdId);
        if (!household.people.length) throw new ApiError(409, T("Add at least one person.", "Agrega al menos una persona."));
        const plan = await build(household);
        return await db.tx(async (q) => {
          // If someone left the household while it was being built, this plan no longer works.
          const f = await houseOf(q, householdId, true), now = (await peopleOf(q, householdId, f.box)).map((p) => p.name).sort().join("|");
          if (now !== household.people.map((p) => p.name).sort().join("|")) throw new ApiError(409, T("The household changed while we were building the menu. Create it again.", "La familia cambió mientras armábamos el menú. Créalo de nuevo."));
          await q("update plans set ends_on = $2 where household_id = $1 and ends_on is null", [householdId, today()]);
          const id = crypto.randomUUID(), { data, summary_data } = sealPlan(f.box, id, household, plan);
          await q("insert into plans (id, household_id, starts_on, data, summary) values ($1, $2, $3, $4, $5)", [id, householdId, today(), data, summary_data]);
          await saveHouse(q, householdId, { ...f, pantry: null });
          return { id, startsOn: today(), usedFromHome: Object.keys(household.pantry ?? {}).length, plan };
        });
      } finally { building.delete(householdId); }
    },
    async plan(householdId: string) {
      const v = await current(db.q, householdId);
      if (!v) throw notFound(T("There is no menu yet.", "Todavía no hay un menú."));
      const mealsDone = await db.q(`select x.person_id as "personId", x.date::text, x.meal from meals_done x join people p on p.id = x.person_id where p.household_id = $1 and x.date >= $2 order by x.date`, [householdId, v.starts_on]);
      return { id: v.id, startsOn: v.starts_on as string, day: daysSince(v.starts_on) + 1, mealsDone: mealsDone as { personId: string; date: string; meal: Meal }[], plan: v.plan as Plan };
    },
    async todayMeals(householdId: string) {
      const v = await s.plan(householdId);
      if (v.day > v.plan.days.length) throw notFound(v.plan.days.length ? T("The menu is over. Create a new one.", "El menú ya terminó. Crea uno nuevo.") : T("The menu has no dishes. Check the notices.", "El menú no tiene platos. Revisa los avisos."));
      return { date: today(), day: v.day, meals: v.plan.days[v.day - 1].meals, notices: v.plan.notices };
    },
    async purchases(householdId: string, week: number) {
      const v = await s.plan(householdId), c = v.plan.purchases[week - 1];
      if (!c) throw notFound(T("That week has no purchases.", "Esa semana no tiene compras."));
      const h = new Map((await doneItems(db.q, v.id)).filter((x) => x.week === week).map((x) => [x.food, x]));
      const now = new Map((await catalogNow(db.q)).products.filter((p) => p.url).map((p) => [p.url, p]));
      return { week, total: c.total, lines: c.lines.map((l) => {
        const p = l.url ? now.get(l.url) : undefined; // `currentCost`: what the same packages cost at the last check
        return { ...l, currentCost: p ? p.price * l.packages : l.cost, priceDate: p?.capturedAt.slice(0, 10) ?? null, done: h.has(l.food), actualPrice: h.get(l.food)?.actual_price ?? null };
      }) };
    },
    async markPurchase(householdId: string, week: number, food: string, x: z.infer<typeof Inputs.purchase>) {
      const v = await s.plan(householdId);
      if (!v.plan.purchases[week - 1]?.lines.some((l) => l.food === food)) throw notFound(T("That is not in the list for that week.", "Eso no está en la lista de esa semana."));
      if (x.done) await db.q("insert into purchases (plan_id, week, food, date, actual_price) values ($1, $2, $3, $4, $5) on conflict (plan_id, week, food) do update set actual_price = excluded.actual_price", [v.id, week, food, today(), x.actualPrice ?? null]);
      else await db.q("delete from purchases where plan_id = $1 and week = $2 and food = $3", [v.id, week, food]);
      return { ok: true };
    },
    /** Actual spending against the estimate, for what was ticked as bought in the current menu. */
    async spending(householdId: string) {
      const v = await s.plan(householdId), rows = await doneItems(db.q, v.id);
      let estimated = 0, real = 0, priced = 0;
      for (const c of rows) {
        const l = v.plan.purchases[c.week - 1].lines.find((x) => x.food === c.food)!;
        estimated += l.cost; real += c.actual_price ?? l.cost; priced += +(c.actual_price !== null);
      }
      return { products: rows.length, withActualPrice: priced, estimated, real, difference: real - estimated };
    },
    async savePrice(householdId: string, x: z.infer<typeof Inputs.price>) {
      const { foods } = await catalogNow(db.q);
      if (!foods[x.food] || foods[x.food].group === "ready") throw new ApiError(400, T(`I do not know the food "${x.food}".`, `No conozco el alimento "${x.food}".`));
      await db.q(`insert into prices (household_id, food, store, name, grams, price, date) values ($1, $2, $3, $4, $5, $6, $7)
        on conflict (household_id, store, name) do update set food = excluded.food, grams = excluded.grams, price = excluded.price, date = excluded.date`, [householdId, x.food, x.store, x.name, x.grams, x.price, notFuture(x.date ?? today())]);
      return { ok: true };
    },
    foods: async () => Object.values((await catalogNow(db.q)).foods).filter((a) => a.group !== "ready").map(({ id, name, group, allergens }) => ({ id, name, group, allergens })),

    /** The budget month by month, with what was actually spent and what the current menu needs. */
    async budget(householdId: string) {
      const f = await houseOf(db.q, householdId), month = today().slice(0, 7), at = (n: number) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
      const months = Array.from({ length: 10 }, (_, i) => at(i - 3)), since = `${months[0]}-01`, spent = new Map(months.map((m) => [m, { groceries: 0, eatingOut: 0 }]));
      const plans = await db.q("select id, data from plans where household_id = $1 and coalesce(ends_on, $2::date) >= $2::date and exists (select 1 from purchases c where c.plan_id = plans.id and c.actual_price is null)", [householdId, since]), weeks = new Map(plans.map((p) => [p.id, f.box.open(p.data, `plans:${p.id}`).plan.purchases]));
      for (const c of await db.q("select c.plan_id, c.week, c.food, c.date::text, c.actual_price from purchases c join plans p on p.id = c.plan_id where p.household_id = $1 and c.date >= $2::date", [householdId, since])) {
        const m = spent.get(c.date.slice(0, 7)); if (m) m.groceries += c.actual_price ?? weeks.get(c.plan_id)?.[c.week - 1]?.lines.find((l: any) => l.food === c.food)?.cost ?? 0;
      }
      const outings = await outingsOf(householdId, f.box, since);
      for (const x of outings) { const m = spent.get(x.date.slice(0, 7)); if (m) m.eatingOut += x.cost; }
      const v = await current(db.q, householdId), p = v?.plan as Plan | undefined;
      return {
        month, amount: budgetOfMonth(f.settings, month), changes: f.settings.budgetChanges ?? [],
        months: months.map((m) => { const x = spent.get(m)!, amount = budgetOfMonth(f.settings, m), total = x.groceries + x.eatingOut; return { month: m, amount, once: !!f.settings.budgetChanges?.some((y: any) => y.once && y.month === m), spent: m > month ? null : { ...x, total, left: amount - total } }; }),
        familyMeals: f.settings.familyMeals ?? [], eatingOut: outings,
        plan: p?.days.length ? { monthlyCost: p.monthlyCost, monthlyBudget: p.monthlyBudget, affordable: p.affordable, groceries: p.monthlyCost - p.monthlyOrdersCost - (p.monthlyFamilyMealsCost ?? 0), orders: p.monthlyOrdersCost, familyMealsCost: p.monthlyFamilyMealsCost ?? 0, roomPerFamilyMeal: p.roomPerFamilyMeal ?? null,
          familyMeals: (p.familyMeals ?? []).map((x) => ({ ...x, date: addDays(v!.starts_on, x.day - 1) })) } : null,
      };
    },
    setBudget: (householdId: string, month: string, x: z.infer<typeof Inputs.budget>) => db.tx(async (q) => {
      if (!Month.safeParse(month).success) throw new ApiError(400, T("Write the month as 2027-03.", "Escribe el mes como 2027-03."));
      if (month < today().slice(0, 7)) throw new ApiError(400, T("Months that already went by do not change.", "Los meses que ya pasaron no se cambian."));
      const f = await houseOf(q, householdId, true), budgetChanges = changeBudget(f.settings.budgetChanges, { month, ...x });
      if (budgetChanges.length > 60) throw new ApiError(409, T("There are too many budget changes. Remove some.", "Hay demasiados cambios de presupuesto. Quita algunos."));
      await saveHouse(q, householdId, { ...f, settings: { ...f.settings, budgetChanges } });
      return { month, amount: budgetOfMonth({ ...f.settings, budgetChanges }, month), changes: budgetChanges };
    }),
    /** The month goes back to what came before it. */
    removeBudget: (householdId: string, month: string) => db.tx(async (q) => {
      const f = await houseOf(q, householdId, true), before = (f.settings.budgetChanges ?? []) as z.infer<typeof BudgetChange>[], budgetChanges = before.filter((x) => x.month !== month);
      if (budgetChanges.length === before.length) throw notFound(T("That month has no change of its own.", "Ese mes no tiene un cambio propio."));
      if (month < today().slice(0, 7)) throw new ApiError(400, T("Months that already went by do not change.", "Los meses que ya pasaron no se cambian."));
      await saveHouse(q, householdId, { ...f, settings: { ...f.settings, budgetChanges } });
      return { month, amount: budgetOfMonth({ ...f.settings, budgetChanges }, month), changes: budgetChanges };
    }),
    async addEatingOut(householdId: string, x: z.infer<typeof Inputs.eatingOut>) {
      const { box } = await houseOf(db.q, householdId), id = crypto.randomUUID();
      await db.q("insert into eating_out (id, household_id, date, kind, data) values ($1, $2, $3, $4, $5)", [id, householdId, notFuture(x.date ?? today()), x.kind, box.seal({ cost: x.cost, place: x.place ?? null }, `eating_out:${id}`)]);
      return { id };
    },
    async removeEatingOut(householdId: string, id: string) {
      const gone = isUuid(id) ? await db.q("delete from eating_out where id = $1 and household_id = $2 returning id", [id, householdId]) : [];
      if (!gone.length) throw notFound(T("That expense does not exist.", "Ese gasto no existe."));
      return { ok: true };
    },
  };
  return s;
}
export type Service = ReturnType<typeof createService>;
