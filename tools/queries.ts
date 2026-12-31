/** Text answers about a household, in both languages. The CLI and the MCP server use the same ones. */
import { LANGS, money, num, T, TextError, localize, type Lang, type Text } from "../engine/i18n.ts";
import { ALLERGEN_NAMES, CONDITIONS } from "../engine/conditions.ts";
import { computeGoals, validate, type Person } from "../engine/goals.ts";
import { findFavorite } from "../engine/favorites.ts";
import { interpret } from "../engine/labs.ts";
import { GOAL_NAMES, type Household, type Plan } from "../engine/plan.ts";
import { MEAL_NAMES, MEALS, type Meal } from "../engine/types.ts";
import { audit } from "./audit.ts";
import { randomTest } from "./random.ts";
import type { HouseholdJson } from "./schema.ts";
import { applyChanges, catalog, noSuchPerson, planFor, today, type Changes } from "./households.ts";

export const STORE_NAMES: Record<string, string> = { jumbo: "Jumbo", santaisabel: "Santa Isabel", lider: "Lider" };
export const table = (rows: string[][]) => { const w = rows[0].map((_, i) => Math.max(...rows.map((f) => (f[i] ?? "").length))); return rows.map((f) => f.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join("  ").trimEnd()).join("\n"); };

/** Writes the same answer once per language. `t` picks the text, `n` and `clp` format numbers. */
interface Writer { lang: Lang; t: (en: string, es: string) => string; x: (text: Text) => string; n: (x: number, digits?: number) => string; clp: (x: number) => string; meal: (m: Meal) => string }
export function write(f: (w: Writer) => string): Text {
  const [en, es] = LANGS.map((lang) => f({ lang, t: (a, b) => (lang === "en" ? a : b), x: (y) => y[lang], n: (y, d = 0) => num(y, lang, d), clp: (y) => money(y, lang), meal: (m) => { const s = MEAL_NAMES[m][lang]; return s[0].toUpperCase() + s.slice(1); } }));
  return T(en, es);
}
const allergen = (w: Writer, x: string) => (ALLERGEN_NAMES[x] ? w.x(ALLERGEN_NAMES[x]) : x);

const findPerson = (h: { people: { name: string }[] }, x: string) => { const p = h.people.find((y) => y.name.toLowerCase() === x.toLowerCase()); if (!p) throw noSuchPerson(x, h.people); return p.name; };
const bullets = (xs: Text[], lang: Lang) => xs.map((a) => `- ${a[lang]}`).join("\n");
const requireMenu = (p: Plan) => { if (!p.days.length) throw new TextError(T(`Nobody in this household has a menu:\n${bullets(p.notices, "en")}`, `No hay menú para nadie en este hogar:\n${bullets(p.notices, "es")}`)); };
const checkWeek = (x: number) => { if (!Number.isInteger(x) || x < 1 || x > 4) throw new TextError(T("The week goes from 1 to 4.", "La semana va de 1 a 4.")); };

export function goals(h: HouseholdJson): Text {
  const day = h.today ?? today(), e = h.people.flatMap((p) => validate(p as Person));
  if (e.length) throw new TextError(T(e.map((x) => x.en).join("\n"), e.map((x) => x.es).join("\n")));
  return write((w) => h.people.map((p) => {
    const { t, x, n } = w, m = computeGoals(p as Person, day), l = [`${m.name}${m.bmi ? ` (${t("BMI", "IMC")} ${n(m.bmi, 1)})` : ""}`];
    if (!m.hasMenu) l.push(t("  No menu of their own.", "  Sin menú propio."));
    else {
      const how = m.origin === "professional" ? t("set by a professional", "indicada por un profesional")
        : t(`estimated expenditure ${n(m.expenditureKcal)}, at rest ${n(m.restingKcal)}`, `gasto estimado ${n(m.expenditureKcal)}, reposo ${n(m.restingKcal)}`) + (m.adjustedByProgress ? t(", corrected with their weigh-ins", ", corregido con sus pesajes") : "");
      l.push(t(`  Energy: ${n(m.kcal)} kcal a day (${how})`, `  Energía: ${n(m.kcal)} kcal al día (${how})`));
      if (m.regular) l.push(t("  Regular diet: no nutrition goals.", "  Come común: sin metas de nutrición."));
      else l.push(t(`  Protein ${m.proteinMinG} g or more, fiber ${m.fiberMinG} g or more, fruit and vegetables ${m.produceMinG} g or more`, `  Proteínas ${m.proteinMinG} g o más, fibra ${m.fiberMinG} g o más, frutas y verduras ${m.produceMinG} g o más`),
        t(`  Sodium up to ${n(m.sodiumMaxMg)} mg`, `  Sodio hasta ${n(m.sodiumMaxMg)} mg`) + (m.sodiumIdealMg ? t(`, ideally ${n(m.sodiumIdealMg)}`, `, ideal ${n(m.sodiumIdealMg)}`) : "") + t(`; saturated fat up to ${Math.round(m.saturatedMax * 100)}%`, `; saturadas hasta ${Math.round(m.saturatedMax * 100)} %`) + (m.carbsMax ? t(`; carbohydrates up to ${m.carbsMax * 100}%`, `; carbohidratos hasta ${m.carbsMax * 100} %`) : ""));
      if (m.firstTargetKg) l.push(t(`  First weight target: ${n(m.firstTargetKg, 1)} kg`, `  Primera meta de peso: ${n(m.firstTargetKg, 1)} kg`));
    }
    if (m.guidelines.length) l.push(t("  Active guidelines: ", "  Pautas activas: ") + m.guidelines.map((c) => x(CONDITIONS[c].name)).join(", "));
    if (m.avoidAllergens.length) l.push(t("  Without: ", "  Sin: ") + m.avoidAllergens.map((a) => allergen(w, a)).join(", "));
    if (p.favorites?.length) l.push(t("  Likes: ", "  Le gusta: ") + p.favorites.map((f) => (findFavorite(catalog, f).recipes.size ? f : `${f} ${t("(no recipes yet)", "(sin recetas todavía)")}`)).join(", "));
    return [...l, ...m.notices.map((a) => `  ! ${x(a)}`), ...m.toReview.map((a) => `  ? ${t("Check with a professional", "Validar con un profesional")}: ${x(a)}`), ...m.pending.map((a) => `  ? ${t("To confirm", "Por confirmar")}: ${a}`)].join("\n");
  }).join("\n\n"));
}

export const summary = (h: HouseholdJson): Text => describePlan(planFor(h).plan);
export function describePlan(p: Plan): Text {
  return write(({ t, x, n, clp }) => {
    const l: string[] = [];
    if (p.days.length) {
      l.push(t(`Estimated cost: ${clp(p.monthlyCost)} a month. Budget: ${clp(p.monthlyBudget)}. `, `Costo estimado: ${clp(p.monthlyCost)} al mes. Presupuesto: ${clp(p.monthlyBudget)}. `) + (p.affordable ? t("It is enough.", "Alcanza.") : t(`It is not enough, ${clp(p.monthlyShortfall)} short.`, `No alcanza, faltan ${clp(p.monthlyShortfall)}.`)));
      if (p.monthlyOrdersCost) l.push(t(`Includes ${clp(p.monthlyOrdersCost)} in restaurant orders.`, `Incluye ${clp(p.monthlyOrdersCost)} en pedidos a locales.`));
      if (p.familyMeals.length) l.push(t(`Includes ${clp(p.monthlyFamilyMealsCost)} for eating out or ordering with the family, ${p.familyMeals.length} times in these 4 weeks. Each time could cost up to about ${clp(p.roomPerFamilyMeal!)}.`, `Incluye ${clp(p.monthlyFamilyMealsCost)} para salir a comer o pedir en familia, ${p.familyMeals.length} ${p.familyMeals.length === 1 ? "vez" : "veces"} en estas 4 semanas. Cada vez podría costar hasta cerca de ${clp(p.roomPerFamilyMeal!)}.`));
      const head = t("|kcal|goal|prot g|fiber g|sodium mg|satur %|carb %|fru+veg g|not met", "|kcal|meta|prot g|fibra g|sodio mg|satur %|carb %|fru+ver g|no cumple").split("|");
      l.push("", t("Daily average per person:", "Promedio diario por persona:"), table([head, ...p.summary.map((r) => {
        const a = r.average, m = p.goals.find((y) => y.name === r.name)!;
        return [r.name + (m.regular ? t(" (regular)", " (común)") : ""), n(a.kcal), n(m.kcal), n(a.protein), n(a.fiber), n(a.sodium), n((a.saturated * 900) / a.kcal, 1), n((a.carbs * 400) / a.kcal), n(a.produce), Object.entries(r.meets).filter(([, v]) => !v).map(([k]) => x(GOAL_NAMES[k])).join(", ") || "-"];
      })]));
      const fav = p.summary.filter((r) => r.favorites.length);
      if (fav.length) l.push("", t("Favorites, in days per week:", "Favoritos, en días por semana:"), ...fav.map((r) => `  ${r.name}: ` + r.favorites.map((f) => `${f.name} ${n(f.daysPerWeek, 2)}`).join(", ")));
      l.push("", t("Purchases per week: ", "Compras por semana: ") + p.purchases.map((c) => clp(c.total)).join(", "),
        ...p.byStore.map((s) => t(`Everything at ${STORE_NAMES[s.store] ?? s.store}: ${clp(s.monthlyCost)} a month`, `Todo en ${STORE_NAMES[s.store] ?? s.store}: ${clp(s.monthlyCost)} al mes`) + (s.unavailable.length ? t(", without ", ", sin ") + s.unavailable.map(x).join(", ") : "")));
    }
    if (p.notices.length) l.push("", t("Notices:", "Avisos:"), ...p.notices.map((a) => `- ${x(a)}`));
    return l.join("\n").trim();
  });
}

export function day(h: HouseholdJson, number: number, person?: string, recipes = false): Text {
  const { plan: p } = planFor(h); requireMenu(p);
  if (!Number.isInteger(number) || number < 1 || number > p.days.length) throw new TextError(T(`The day goes from 1 to ${p.days.length}.`, `El día va de 1 a ${p.days.length}.`));
  const who = person && findPerson(h, person);
  if (who && !p.goals.find((m) => m.name === who)!.hasMenu) { const why = p.notices.filter((a) => a.en.startsWith(who + ":")); throw new TextError(T(`${who} has no menu:\n${bullets(why, "en")}`, `${who} no tiene menú:\n${bullets(why, "es")}`)); }
  return write(({ t, x, n, clp, meal }) => [t(`Day ${number}`, `Día ${number}`), ...p.days[number - 1].meals.map((c) => {
    const l = [meal(c.meal)];
    for (const { name, dish: d } of c.perPerson) if (!who || name === who) {
      const extra = d.kind === "order" ? t(`. Order from ${d.restaurant}, ${clp(d.price!)}`, `. Pedir en ${d.restaurant}, ${clp(d.price!)}`) + (d.estimated ? t(", estimated nutrition", ", nutrientes estimados") : "") : d.kind === "bought" ? t(". Bought ready", ". Comprado listo") : d.kind !== "cook" ? t(`. ${clp(d.price!)} for the whole family, estimated nutrition`, `. ${clp(d.price!)} para toda la familia, nutrientes estimados`) : "";
      l.push(`  ${name}: ${x(d.name)} [${d.recipe}], ${n(d.kcal)} kcal, ${d.carbsG} g ${t("of carbohydrates", "de carbohidratos")}${extra}`);
      if (recipes && d.ingredients.length) l.push("    " + d.ingredients.map((i) => `${x(i.name)} ${n(i.grams)} g`).join(", "));
    }
    if (recipes) for (const r of c.cook) if (!who || r.forPeople.includes(who)) l.push(`  ${t("Prepare", "Preparar")} ${x(r.name)} (${r.minutes} min): ${x(r.steps)}`);
    return l.join("\n");
  })].join("\n"));
}

export function week(h: HouseholdJson, number: number, person?: string): Text {
  const { plan: p } = planFor(h); requireMenu(p); checkWeek(number);
  const who = person && findPerson(h, person), people = p.goals.filter((m) => m.hasMenu && (!who || m.name === who));
  if (!people.length) throw new TextError(T(`${who} has no menu.`, `${who} no tiene menú.`));
  return write(({ t, x, lang }) => `${t("Week", "Semana")} ${number} (${MEALS.map((m) => MEAL_NAMES[m][lang]).join(" | ")})\n\n` + people.map((m) => `${m.name}\n` + p.days.slice(number * 7 - 7, number * 7).map((d, i) =>
    `  ${t("Day", "Día")} ${number * 7 - 6 + i}: ` + d.meals.map((c) => x(c.perPerson.find((y) => y.name === m.name)!.dish.name)).join(" | ")).join("\n")).join("\n\n"));
}

export function purchases(h: HouseholdJson, number: number): Text {
  const { plan: p } = planFor(h); requireMenu(p); checkWeek(number);
  const c = p.purchases[number - 1];
  return write(({ t, x, clp }) => `${t("Purchases for week", "Compras de la semana")} ${number}: ${clp(c.total)}\n` + [...new Set(c.lines.map((l) => l.store))].map((s) => { const ls = c.lines.filter((l) => l.store === s); return `\n${STORE_NAMES[s] ?? s}: ${clp(ls.reduce((a, l) => a + l.cost, 0))}\n` + ls.map((l) => `  ${l.packages} x ${l.product} (${x(l.name)}): ${clp(l.cost)}`).join("\n"); }).join("\n"));
}

/** Which dishes the engine finds for a taste written in everyday words. */
export function search(text: string): Text {
  const f = findFavorite(catalog, text), rs = catalog.recipes.filter((r) => f.recipes.has(r.id) && !r.lactoseFree);
  if (!rs.length) return T(`The engine has no dishes for "${text}". You can save it anyway: the plan will say it could not include it.`, `El motor no tiene platos para "${text}". Se puede guardar igual: el plan avisará que no pudo incluirlo.`);
  return write(({ t, x, lang }) => t(`"${text}": ${rs.length} dishes. As a favorite, the engine aims for ${f.timesPerWeek === 1 ? "once" : `${f.timesPerWeek} days`} a week.\n`, `"${text}": ${rs.length} platos. Como favorito, el motor busca ponerlo ${f.timesPerWeek === 1 ? "1 vez" : `${f.timesPerWeek} días`} por semana.\n`)
    + rs.slice(0, 25).map((r) => `  ${x(r.name)} [${r.id}], ${MEAL_NAMES[r.meal][lang]}`).join("\n") + (rs.length > 25 ? t(`\n  And ${rs.length - 25} more.`, `\n  Y ${rs.length - 25} más.`) : ""));
}

/** Why a person can or cannot eat a recipe. */
export function explain(h: HouseholdJson, person: string, text: string): Text {
  const who = findPerson(h, person), p = h.people.find((x) => x.name === who)! as Person, m = computeGoals(p, h.today ?? today());
  const clean = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), q = clean(text);
  const rs = catalog.recipes.filter((r) => r.id === text || clean(r.name.en).includes(q) || clean(r.name.es).includes(q) || q in r.ingredients);
  if (!rs.length) throw new TextError(T(`No recipes match "${text}". Try an ingredient, such as lentils.`, `No hay recetas que calcen con "${text}". Prueba con un ingrediente, como lentejas.`));
  const priced = new Set(catalog.products.filter((x) => !h.stores || (h.stores as string[]).includes(x.store)).map((x) => x.food));
  return write((w) => {
    const { t, x, n, lang } = w, l = rs.slice(0, 15).map((r) => {
      const no: string[] = [];
      if (!m.hasMenu) no.push(t("this person has no menu of their own", "esta persona no tiene menú propio"));
      for (const id of Object.keys(r.ingredients)) {
        const a = catalog.foods[id], name = x(a.name);
        for (const y of a.allergens) if (m.avoidAllergens.includes(y)) no.push(t(`${name} contains ${allergen(w, y)}`, `${name} lleva ${allergen(w, y)}`));
        if (m.avoid.includes(id)) no.push(t(`asked to avoid ${name}`, `pidió evitar ${name}`));
        if ((p.diet === "vegetarian" && ["meat", "fish"].includes(a.origin)) || (p.diet === "vegan" && a.origin !== "plant")) no.push(t(`${name} does not fit a ${p.diet} diet`, `${name} no calza con su dieta ${p.diet === "vegan" ? "vegana" : "vegetariana"}`));
        if (a.group === "ready" && m.guidelines.includes("celiac")) no.push(t("the data has no gluten-free seal", "no hay sello libre de gluten en los datos"));
        if (!priced.has(id)) no.push(t(`there is no price for ${name}`, `no hay precio de ${name}`));
      }
      if (r.ready && !h.readyMealsPerWeek) no.push(t("the household did not ask for ready meals", "el hogar no pidió comida comprada lista"));
      const s = { kcal: 0, carbs: 0, protein: 0, sodium: 0 };
      for (const [i, g] of Object.entries(r.ingredients)) for (const k of Object.keys(s) as (keyof typeof s)[]) s[k] += (catalog.foods[i].per100[k] * g) / 100;
      return `${x(r.name)} [${r.id}], ${MEAL_NAMES[r.meal][lang]}, ${t("base portion", "porción base")} ${n(s.kcal)} kcal, ${n(s.carbs)} g carb., ${n(s.protein)} g prot., ${n(s.sodium)} mg ${t("sodium", "sodio")}\n  ${no.length ? t("Cannot: ", "No puede: ") + [...new Set(no)].join("; ") : t("Can show up in their menu", "Puede salir en su menú")}`;
    });
    if (rs.length > 15) l.push(t(`And ${rs.length - 15} more. Type something more specific.`, `Y ${rs.length - 15} más. Escribe algo más específico.`));
    return l.join("\n");
  });
}

export function compare(h: HouseholdJson, c: Changes): Text {
  const before = planFor(h).plan, after = planFor(applyChanges(h, c)).plan;
  return write(({ t, x, n, clp }) => {
    const rows = [["", t("before", "antes"), t("after", "después"), t("change", "cambio")]], row = (name: string, a: number, b: number, f: (y: number) => string = n) => rows.push([name, f(a), f(b), (b > a ? "+" : "") + f(b - a)]);
    row(t("Monthly cost", "Costo al mes"), before.monthlyCost, after.monthlyCost, clp);
    const there = (y: unknown) => (y ? t("yes", "está") : t("no", "no está")), menu = (y: boolean) => (y ? t("has menu", "con menú") : t("no menu", "sin menú"));
    for (const name of new Set([...before.goals, ...after.goals].map((m) => m.name))) {
      const ma = before.goals.find((m) => m.name === name), mb = after.goals.find((m) => m.name === name);
      if (!ma || !mb) { rows.push([name, there(ma), there(mb), ""]); continue; }
      if (ma.hasMenu !== mb.hasMenu) { rows.push([name, menu(ma.hasMenu), menu(mb.hasMenu), ""]); continue; }
      if (!ma.hasMenu) continue;
      row(`${name}: ${t("kcal goal", "meta kcal")}`, ma.kcal, mb.kcal);
      const a = before.summary.find((r) => r.name === name)!.average, b = after.summary.find((r) => r.name === name)!.average;
      row(`${name}: ${t("protein", "proteínas")} g`, a.protein, b.protein); row(`${name}: ${t("carbohydrates", "carbohidratos")} g`, a.carbs, b.carbs); row(`${name}: ${t("sodium", "sodio")} mg`, a.sodium, b.sodium); row(`${name}: ${t("fruit and vegetables", "frutas y verduras")} g`, a.produce, b.produce);
      const ids = (p: Plan) => p.days.flatMap((d) => d.meals.map((y) => y.perPerson.find((z) => z.name === name)!.dish.recipe)), p = ids(before), q = ids(after), changed = p.filter((r, i) => r !== q[i]).length;
      rows.push([`${name}: ${t("different meals", "comidas distintas")}`, "", t(`${changed} of ${p.length}`, `${changed} de ${p.length}`), ""]);
    }
    const missing = (xs: Text[], ys: Text[]) => xs.filter((a) => !ys.some((b) => b.en === a.en)).map((a) => `- ${x(a)}`), added = missing(after.notices, before.notices), gone = missing(before.notices, after.notices);
    return [table(rows), ...(added.length ? ["", t("New notices:", "Avisos nuevos:"), ...added] : []), ...(gone.length ? ["", t("Notices no longer there:", "Avisos que ya no están:"), ...gone] : [])].join("\n");
  });
}

export function labs(h: HouseholdJson, person: string): Text {
  const who = findPerson(h, person), p = h.people.find((x) => x.name === who)! as Person, r = interpret(p.labs ?? [], p, h.today ?? today());
  if (!r.readings.length && !r.notices.length) return T(`${who} has no test results.`, `${who} no tiene exámenes ingresados.`);
  return write(({ t, x, n }) => [
    ...r.readings.map((y) => `${x(y.name)}: ${n(y.value, 2)} ${x(y.unit)} (${y.date})\n  ${x(y.text)}`),
    ...(r.guidelines.length ? [t("Meal guidelines it switches on: ", "Pautas de comida que activa: ") + r.guidelines.map((c) => x(CONDITIONS[c].name)).join(", ")] : []),
    ...r.notices.map((a) => `! ${x(a)}`), t("This guides meals. It is not a diagnosis.", "Esto orienta la comida. No es un diagnóstico."),
  ].join("\n"));
}

export function check(h: HouseholdJson): { text: Text; ok: boolean } {
  const { household, plan } = planFor(h), f = audit(catalog, household as Household, plan);
  if (!f.length) return { ok: true, text: T("No failures: allergies, diets, conditions, calories, purchases and costs match when computed again separately.", "Sin fallas: alergias, dietas, condiciones, calorías, compras y costos calzan al recalcularlos aparte.") };
  return { ok: false, text: T(`${f.length} engine failures in this plan:\n${bullets(f.slice(0, 40), "en")}`, `${f.length} fallas del motor en este plan:\n${bullets(f.slice(0, 40), "es")}`) };
}

export function random(count: number, seed: number, progress?: (i: number) => void): { text: Text; ok: boolean } {
  if (!Number.isInteger(count) || count < 1 || count > 2000) throw new TextError(T("The count goes from 1 to 2,000.", "La cantidad va de 1 a 2.000."));
  const r = randomTest(catalog, count, seed, "2027-01-15", progress);
  return { ok: !r.findings.length, text: write(({ t, x, n }) => [
    t(`${r.households} made-up households in ${n(r.seconds, 1)} s: ${r.hasMenu} with a menu, ${r.withoutMenu} without one, ${r.notAffordable} where the budget is not enough.`, `${r.households} hogares inventados en ${n(r.seconds, 1)} s: ${r.hasMenu} con menú, ${r.withoutMenu} sin menú propio, ${r.notAffordable} donde el presupuesto no alcanza.`),
    ...(r.noRecipes.length ? [t(`${r.noRecipes.length} without recipes for their restrictions:`, `${r.noRecipes.length} sin recetas para sus restricciones:`), ...r.noRecipes.slice(0, 10).map((y) => `- ${t("seed", "semilla")} ${y.seed}: ${x(y.detail)}`)] : []),
    r.findings.length ? t(`Failures in ${r.findings.length} households:`, `Fallas en ${r.findings.length} hogares:`) : t("No engine failures.", "Sin fallas del motor."),
    ...r.findings.slice(0, 20).map((y) => `- ${t("seed", "semilla")} ${y.seed}: ${y.detail.slice(0, 4).map(x).join("; ")}`)].join("\n")) };
}

export const planJson = (h: HouseholdJson, lang: Lang) => localize(planFor(h).plan, lang);

/** Adds an entry for today and shows how that person's goals change. */
export function feel(h: HouseholdJson, person: string, kind: string, date: string, approxKcal?: number, redFlags?: string[]): { household: HouseholdJson; text: Text } {
  const who = findPerson(h, person), p = h.people.find((x) => x.name === who)!;
  const next = applyChanges(h, { people: { [who]: { logs: [...(p.logs ?? []), { date, kind, ...(approxKcal !== undefined && { approxKcal }), ...(redFlags?.length && { redFlags }) }] } } });
  const a = computeGoals(p as Person, date), b = computeGoals(next.people.find((x) => x.name === who)! as Person, date);
  return { household: next, text: write(({ t, x, n }) => [`${who}: ${a.kcal === b.kcal ? t(`the goal stays at ${n(b.kcal)} kcal a day.`, `la meta sigue en ${n(b.kcal)} kcal al día.`) : t(`the goal goes from ${n(a.kcal)} to ${n(b.kcal)} kcal a day.`, `la meta pasa de ${n(a.kcal)} a ${n(b.kcal)} kcal al día.`)}`, ...b.adjustment.messages.map(x)].join("\n")) };
}
