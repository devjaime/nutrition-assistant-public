/** Databases made before the encryption: seals what was in the clear and drops the old columns. One transaction: all or nothing. */
import type { Query } from "./db.ts";
import type { Box, Vault } from "./vault.ts";

export async function upgrade(q: Query, vault: Vault): Promise<boolean> {
  const cols = new Set((await q("select table_name || '.' || column_name as c from information_schema.columns where table_schema = current_schema()")).map((x) => x.c));
  if (!cols.has("people.profile")) return false;
  const boxes = new Map<string, Box>();
  const change = async (table: string, add: string[], drop: string[], rows: { id: string; set: Record<string, string>; where: string; at: unknown[] }[]) => {
    for (const c of add) await q(`alter table ${table} add column ${c} text`);
    for (const r of rows) { const k = Object.keys(r.set); await q(`update ${table} set ${k.map((c, i) => `${c} = $${i + 1}`).join(", ")} where ${r.where.replace(/\$(\d)/g, (_, n) => `$${+n + k.length}`)}`, [...Object.values(r.set), ...r.at]); }
    for (const c of drop) await q(`alter table ${table} drop column ${c} cascade`);
  };
  const byId = (id: string, set: Record<string, string>) => ({ id, set, where: "id = $1", at: [id] });

  const houses = await q("select id, name, settings, pantry from households");
  await change("households", ["data_key", "data"], ["name", "settings", "pantry"], houses.map((h) => {
    const data_key = vault.newKey(h.id), b = vault.box(h.id, data_key); boxes.set(h.id, b);
    return byId(h.id, { data_key, data: b.seal({ name: h.name, settings: h.settings, pantry: h.pantry }, `households:${h.id}`) });
  }));
  await q("alter table households alter column data_key set not null, alter column data set not null");

  const people = await q("select id, household_id, profile, consent from people"), of = new Map(people.map((p) => [p.id, boxes.get(p.household_id)!]));
  await change("people", ["data"], ["name", "profile", "consent"], people.map((p) => byId(p.id, { data: of.get(p.id)!.seal({ profile: p.profile, consent: p.consent }, `people:${p.id}`) })));
  await q("alter table people alter column data set not null");

  const labs = await q("select id, person_id, date::text, test, value from labs");
  await change("labs", ["tag", "data"], ["test", "value"], labs.map((x) => byId(x.id, { tag: of.get(x.person_id)!.tag(x.test), data: of.get(x.person_id)!.seal({ test: x.test, value: x.value }, `labs:${x.person_id}:${x.date}:${of.get(x.person_id)!.tag(x.test)}`) })));
  await q("alter table labs alter column tag set not null, alter column data set not null, add unique (person_id, tag, date)");

  const logs = await q("select id, person_id, kind, red_flags, approx_kcal from logs");
  await change("logs", ["data"], ["kind", "red_flags", "approx_kcal"], logs.map((x) => byId(x.id, { data: of.get(x.person_id)!.seal({ kind: x.kind, redFlags: x.red_flags, approxKcal: x.approx_kcal }, `logs:${x.id}`) })));
  await q("alter table logs alter column data set not null");

  for (const [table, columns, value] of [["weigh_ins", ["kg"], (x: any) => ({ kg: x.kg })], ["reflections", ["mood", "question", "note"], (x: any) => ({ mood: x.mood, question: x.question, note: x.note })]] as const) {
    const rows = await q(`select person_id, date::text, ${columns.join(", ")} from ${table}`);
    await change(table, ["data"], [...columns], rows.map((x) => ({ id: "", set: { data: of.get(x.person_id)!.seal(value(x), `${table}:${x.person_id}:${x.date}`) }, where: "person_id = $1 and date = $2::date", at: [x.person_id, x.date] })));
    await q(`alter table ${table} alter column data set not null`);
  }

  if (cols.has("eating_out.cost")) {
    const rows = await q("select id, household_id, cost, place from eating_out");
    await change("eating_out", ["data"], ["cost", "place"], rows.map((x) => byId(x.id, { data: boxes.get(x.household_id)!.seal({ cost: x.cost, place: x.place }, `eating_out:${x.id}`) })));
    await q("alter table eating_out alter column data set not null");
  }

  const plans = await q("select id, household_id, input, plan from plans");
  await change("plans", ["data", "summary_data"], ["input", "plan"], plans.map((p) => byId(p.id, sealPlan(boxes.get(p.household_id)!, p.id, p.input, p.plan))));
  await q("alter table plans rename column summary_data to summary");
  await q("alter table plans alter column data set not null, alter column summary set not null");
  return true;
}
/** `summary` holds the little that lists need, so they do not open whole menus. */
export function sealPlan(b: Box, id: string, input: unknown, plan: any): { data: string; summary_data: string } {
  const { summary, monthlyCost, monthlyBudget, affordable, days, notices } = plan;
  return { data: b.seal({ input, plan }, `plans:${id}`), summary_data: b.seal({ summary, monthlyCost, monthlyBudget, affordable, days: days.length, notices: notices.length }, `plans.summary:${id}`) };
}
