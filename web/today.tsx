/** Today and the menu of the month. */
import { useEffect, useRef, useState } from "preact/hooks";
import { addDays } from "../engine/progress.ts";
import { MEALS, type Meal } from "../engine/types.ts";
import type { Dish, ToCook } from "../engine/plan.ts";
import { phraseFor } from "../engine/reflections.ts";
import { canEdit, clp, day, isDone, list, markMeal, mealsOf, me, n, rewardsHidden, set, state, t, x } from "./state.ts";
import { Avatar, Button, celebrate, Check, Icon, NotReviewed, Note, Ring, Sheet, Tabs } from "./ui.tsx";
import { SpentSheet } from "./budget.tsx";
import { RewardStrip } from "./rewards.tsx";
import { RuloCard } from "./reminders.tsx";
import { FoodIcon, Plate } from "./plate.tsx";
import { dayLocked, Locked } from "./plans.tsx";

export const mealName = (m: Meal) => ({ breakfast: t("Breakfast", "Desayuno"), lunch: t("Lunch", "Almuerzo"), dinner: t("Dinner", "Cena"), snack: t("Snack", "Colación") })[m];
const TIMES: [Meal, number][] = [["breakfast", 11], ["lunch", 15.5], ["snack", 18.5], ["dinner", 24]];
/** Eating order. The engine lists the snack last, but people have it in the afternoon. */
const ORDER = TIMES.map(([m]) => m);
type Entry = ReturnType<typeof mealsOf>[number];
const inOrder = (xs: Entry[]) => ORDER.flatMap((m) => xs.filter((y) => y.meal === m));
const kindOf = (d: Dish) => (d.kind === "order" ? t(`Order from ${d.restaurant}`, `Pedir en ${d.restaurant}`) : d.kind === "bought" ? t("Bought ready", "Se compra listo") : d.kind === "out" ? t("Eating out", "Comemos afuera") : d.kind === "delivery" ? t("We order in", "Pedimos a domicilio") : "");
const isFamilyMeal = (d: Dish) => d.kind === "out" || d.kind === "delivery";

export function People() {
  const ps = state.household!.people, p = me()!;
  if (ps.length < 2) return null;
  return <div class="who" role="radiogroup" aria-label={t("Person", "Persona")}>{ps.map((y) => <button type="button" role="radio" aria-checked={y.id === p.id} onClick={() => set({ person: y.id })}><Avatar id={y.id} name={y.profile.name} size={44} /><span>{y.profile.name}</span></button>)}</div>;
}
export function DishSheet({ entry, dayNumber, date, onClose }: { entry: Entry; dayNumber: number; date: string; onClose: () => void }) {
  const p = me()!, { dish: d, meal } = entry, cook: ToCook | undefined = entry.cook.find((c) => c.recipe === d.recipe), together = !!cook && cook.forPeople.length > 1, [all, setAll] = useState(together), [spent, setSpent] = useState(false), done = isDone(p.id, date, meal), can = date <= state.household!.today && canEdit(p);
  const items = (all && cook ? cook.ingredients : d.ingredients).filter((i) => i.grams > 0).sort((a, b) => b.grams - a.grams), steps = cook ? x(cook.steps).split(/(?<=\.)\s+/).filter(Boolean) : [];
  return <Sheet title={x(d.name)} onClose={onClose} foot={can ? <Button wide kind={done ? "soft" : "main"} icon="check" onClick={() => { void markMeal(p.id, date, meal, !done); onClose(); }}>{done ? t("I did not eat it", "No lo comí") : t("I ate it", "Ya lo comí")}</Button> : undefined}>
    <div class="dish-top"><Plate id={d.recipe} name={d.name.en} foods={d.ingredients} kind={d.kind} /></div>
    <div class="facts small"><div><strong>{n(d.kcal)}</strong>kcal</div><div><strong>{n(d.carbsG)} g</strong>{t("carbs", "carbohidratos")}</div>{!!cook?.minutes && <div><strong>{cook.minutes}</strong>{t("minutes", "minutos")}</div>}{d.kind === "order" && <div><strong>{clp(d.price!)}</strong>{t("price", "precio")}</div>}{isFamilyMeal(d) && <div><strong>{clp(d.price!)}</strong>{t("for the family", "para la familia")}</div>}</div>
    {kindOf(d) && <Note>{kindOf(d)}{d.estimated ? t(". Nutrition is estimated.", ". Los nutrientes son estimados.") : "."}</Note>}
    {items.length > 0 && <>{together && <Tabs label={t("Amounts", "Cantidades")} value={all ? "all" : "me"} onChange={(v) => setAll(v === "all")} options={[{ value: "all", label: t(`To cook for ${cook!.forPeople.length}`, `Para cocinar, ${cook!.forPeople.length} personas`) }, { value: "me", label: t(`${p.profile.name}'s plate`, `Plato de ${p.profile.name}`) }]} />}
      <ul class="ingredients">{items.map((i) => <li><FoodIcon food={i.food} /><span>{x(i.name)}</span><b>{n(i.grams < 10 ? i.grams : Math.round(i.grams / 5) * 5, i.grams < 10 ? 1 : 0)} g</b></li>)}</ul>
      {together && all && <p class="fine">{t(`For ${list(cook!.forPeople)}. Serve each person their own portion.`, `Para ${list(cook!.forPeople)}. Sirve a cada persona su porción.`)}</p>}</>}
    {steps.length > 0 && <><h3>{t("How to make it", "Cómo se hace")}</h3><ol class="steps">{steps.map((s) => <li>{s}</li>)}</ol></>}
    {together && <><h3>{t("Portions", "Porciones")}</h3><ul class="portions">{entry.perPerson.filter((y) => y.dish.recipe === d.recipe).map((y) => { const q = state.household!.people.find((z) => z.profile.name === y.name); return <li><Avatar id={q?.id ?? ""} name={y.name} size={30} /><span>{y.name}</span><i style={{ width: `${Math.min(100, (y.dish.kcal / Math.max(...entry.perPerson.map((z) => z.dish.kcal))) * 100)}%` }} /><b>{n(y.dish.kcal)} kcal</b></li>; })}</ul></>}
    {isFamilyMeal(d) && <><p>{t("Choose what each one feels like. If you can, start with a salad and share the dessert.", "Que cada uno elija lo que quiera. Si se puede, partan con una ensalada y compartan el postre.")}</p>{date <= state.household!.today && <Button wide kind="soft" icon="pen" onClick={() => setSpent(true)}>{t("Write down what we spent", "Anotar lo que gastamos")}</Button>}{spent && <SpentSheet kind={d.kind as "out" | "delivery"} cost={d.price} date={date} onClose={() => setSpent(false)} />}</>}
    <p class="fine">{isFamilyMeal(d) ? t(`Day ${dayNumber} of the menu.`, `Día ${dayNumber} del menú.`) : t(`Day ${dayNumber} of the menu. Weights are raw and without peel or bones.`, `Día ${dayNumber} del menú. Los pesos son en crudo y sin cáscara ni huesos.`)}</p></Sheet>;
}

/** Marks a meal and celebrates the fourth. */
const tick = (personId: string, date: string, meal: Meal, on: boolean) => { const others = MEALS.filter((m) => m !== meal && isDone(personId, date, m)).length; void markMeal(personId, date, meal, on); if (on && others === 3) celebrate(); };

function Row({ entry, date, onOpen, i }: { entry: Entry; date: string; onOpen: () => void; i: number }) {
  const p = me()!, { dish: d, meal } = entry, done = isDone(p.id, date, meal);
  return <li class={done ? "meal done" : "meal"} style={{ "--i": i } as any}><button type="button" class="open" onClick={onOpen}><Plate still id={d.recipe} name={d.name.en} foods={d.ingredients} kind={d.kind} /><span><small>{mealName(meal)}{kindOf(d) && `. ${kindOf(d)}`}</small><b>{x(d.name)}</b><small>{n(d.kcal)} kcal</small></span></button>
    {date <= state.household!.today && canEdit(p) && <Check on={done} label={t(`I ate ${mealName(meal).toLowerCase()}`, `Hice ${mealName(meal).toLowerCase()}`)} onChange={(v) => tick(p.id, date, meal, v)} />}</li>;
}
export function NoMenu({ onRebuild }: { onRebuild: () => void }) {
  const p = me()!, days = state.plan?.plan.days.length ?? 0, over = days > 0 && state.plan!.day > days, waiting = p.goals.hasMenu;
  return <section class="empty">{over || waiting ? <><h2>{over ? t("The 28 days are over", "Se terminaron los 28 días") : t(`${p.profile.name} is not in this menu yet`, `${p.profile.name} todavía no está en este menú`)}</h2><p>{t("Build a new one. It starts from what is left at home.", "Arma uno nuevo. Parte con lo que quedó en casa.")}</p><Button wide icon="spark" onClick={onRebuild}>{t("Build the menu", "Armar el menú")}</Button></>
    : <><h2>{t(`There is no menu for ${p.profile.name}`, `No hay menú para ${p.profile.name}`)}</h2>{p.goals.notices.map((q) => <Note kind="warn">{x(q)}</Note>)}</>}</section>;
}
export function Notices({ onClose }: { onClose: () => void }) {
  return <Sheet title={t("Health and menu notices", "Avisos de salud y del menú")} onClose={onClose}><div class="stack">{(state.plan?.plan.notices ?? []).map((q) => <Note kind="warn">{x(q)}</Note>)}<NotReviewed /></div></Sheet>;
}

export function Today({ onFeel, onOff, onPause, onRebuild }: { onFeel: () => void; onOff: () => void; onPause: () => void; onRebuild: () => void }) {
  const p = me()!, h = state.household!, v = state.plan!, meals = inOrder(mealsOf(p.profile.name, v.day)), [open, setOpen] = useState<Entry | null>(null), [notices, setNotices] = useState(false);
  const hour = new Date().getHours() + new Date().getMinutes() / 60, done = meals.filter((m) => isDone(p.id, h.today, m.meal)).length, from = TIMES.findIndex(([, end]) => hour < end);
  const next = [...meals.slice(from), ...meals.slice(0, from)].find((m) => !isDone(p.id, h.today, m.meal));
  const greeting = hour < 5 || hour >= 20 ? t("Good evening", "Buenas noches") : hour < 12 ? t("Good morning", "Buenos días") : t("Good afternoon", "Buenas tardes");
  const own = canEdit(p), mine = v.plan.notices.filter((q) => q.en.startsWith(`${p.profile.name}:`)).length;
  return <><header class="top"><div class="top-in"><div><small>{day(h.today)}</small><h1>{own ? `${greeting}, ${p.profile.name}` : t(`${p.profile.name}'s menu`, `El menú de ${p.profile.name}`)}</h1></div>{meals.length > 0 && !p.hidden && <Ring value={done} of={meals.length}><b>{done}</b><small>{t(`of ${meals.length}`, `de ${meals.length}`)}</small></Ring>}</div><People /></header>
    {!rewardsHidden() && own && <RewardStrip />}
    {own && meals.length > 0 && <RuloCard key={p.id} next={next?.meal} />}
    {!meals.length ? <NoMenu onRebuild={onRebuild} /> : <div key={p.id} class="enter">
      {next ? <section class="now"><button type="button" class="hero" onClick={() => setOpen(next)} aria-label={t(`See ${x(next.dish.name)}`, `Ver ${x(next.dish.name)}`)}><Plate key={next.dish.recipe} id={next.dish.recipe} name={next.dish.name.en} foods={next.dish.ingredients} kind={next.dish.kind} /></button><small class="eyebrow">{mealName(next.meal)}{kindOf(next.dish) && `. ${kindOf(next.dish)}`}</small><h2>{x(next.dish.name)}</h2><p>{n(next.dish.kcal)} kcal{(() => { const c = next.cook.find((y) => y.recipe === next.dish.recipe); return c?.minutes ? `, ${c.minutes} min` : ""; })()}</p><div class={own ? "pair" : ""}><Button kind="soft" wide={!own} onClick={() => setOpen(next)}>{isFamilyMeal(next.dish) ? t("See details", "Ver detalle") : t("See recipe", "Ver receta")}</Button>{own && <Button icon="check" onClick={() => tick(p.id, h.today, next.meal, true)}>{t("I ate it", "Ya lo comí")}</Button>}</div></section>
        : <section class="now all"><div class="medal"><Icon name="check" size={54} /></div><h2>{t("Four out of four", "Cuatro de cuatro")}</h2><p>{t("That is it for today. Rest.", "Por hoy, listo. Descansa.")}</p></section>}
      <ul class="meals">{meals.filter((m) => m !== next).map((m, i) => <Row key={m.meal} i={i} entry={m} date={h.today} onOpen={() => setOpen(m)} />)}</ul></div>}
    {own && <><section class="pair tiles"><button type="button" onClick={onFeel}><Icon name="heart" /><b>{t("I do not feel well", "No me siento bien")}</b></button><button type="button" onClick={onOff}><Icon name="pen" /><b>{t("I ate something else", "Comí otra cosa")}</b></button></section>
    <button type="button" class="moment" onClick={onPause}><span class="sun"><i /><i /></span><span><b>{x(phraseFor(h.today))}</b><small>{t("Take a one-minute pause", "Haz una pausa de un minuto")}</small></span><Icon name="next" /></button></>}
    {v.plan.notices.length > 0 && <button type="button" class="notices" onClick={() => setNotices(true)}><Icon name="alert" /><span><b>{t(`${v.plan.notices.length} notices about this menu`, `${v.plan.notices.length} avisos sobre este menú`)}</b><small>{mine ? t(`${mine} are about ${p.profile.name}`, `${mine} son sobre ${p.profile.name}`) : t("For the household", "Para la casa")}</small></span><Icon name="next" /></button>}
    <NotReviewed />
    {open && <DishSheet entry={open} dayNumber={v.day} date={h.today} onClose={() => setOpen(null)} />}{notices && <Notices onClose={() => setNotices(false)} />}</>;
}

export function Menu({ onRebuild }: { onRebuild: () => void }) {
  const p = me()!, v = state.plan!, last = v.plan.days.length, [at, setAt] = useState(Math.min(v.day, last || 1)), [open, setOpen] = useState<Entry | null>(null), [dir, setDir] = useState(1), start = useRef<{ x: number; y: number } | null>(null), strip = useRef<HTMLDivElement>(null);
  const go = (d: number) => { if (d < 1 || d > last || d === at) return; setDir(d > at ? 1 : -1); setAt(d); }, date = addDays(v.startsOn, at - 1), week = Math.ceil(at / 7), meals = inOrder(mealsOf(p.profile.name, at));
  useEffect(() => { strip.current?.querySelector<HTMLElement>("[aria-checked=true]")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [at]);
  const s = v.plan.summary.find((y) => y.name === p.profile.name);
  return <><header class="top"><div class="top-in"><div><small>{t(`${day(v.startsOn, { day: "numeric", month: "long" })} to ${day(addDays(v.startsOn, 27), { day: "numeric", month: "long" })}`, `${day(v.startsOn, { day: "numeric", month: "long" })} al ${day(addDays(v.startsOn, 27), { day: "numeric", month: "long" })}`)}</small><h1>{t("The menu", "El menú")}</h1></div></div><People /></header>
    {!meals.length && !dayLocked(at) ? <NoMenu onRebuild={onRebuild} /> : <>
      <div class="pad"><Tabs label={t("Week", "Semana")} value={week} onChange={(w) => go((w - 1) * 7 + 1)} options={[1, 2, 3, 4].map((w) => ({ value: w, label: t(`Week ${w}`, `Sem. ${w}`) }))} /></div>
      <div class="days" ref={strip} role="radiogroup" aria-label={t("Day", "Día")}>{Array.from({ length: 7 }, (_, i) => { const d = (week - 1) * 7 + 1 + i, iso = addDays(v.startsOn, d - 1), k = MEALS.filter((m) => isDone(p.id, iso, m)).length; return <button type="button" role="radio" aria-checked={d === at} class={d === v.day ? "is-today" : ""} aria-label={day(iso)} onClick={() => go(d)}><small>{day(iso, { weekday: "short" }).replace(".", "")}</small><b>{+iso.slice(8)}</b><i class={k ? "on" : ""} /></button>; })}</div>
      <section class="pad" onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; }} onPointerUp={(e) => { const a = start.current; start.current = null; if (a && Math.abs(e.clientX - a.x) > 60 && Math.abs(e.clientX - a.x) > 2 * Math.abs(e.clientY - a.y)) go(at + (e.clientX < a.x ? 1 : -1)); }}>
        <h2 class="date">{day(date)}{at === v.day && <em>{t("today", "hoy")}</em>}</h2>
        {dayLocked(at) ? <Locked title={t("This day is in the Family plan", "Este día está en el plan Familia")}>{t("The free plan shows today and the next two days.", "El plan gratis muestra hoy y los dos días siguientes.")}</Locked> : <ul class="board" key={`${at}-${p.id}`} style={{ "--dir": dir } as any}>{meals.map((m, i) => <li style={{ "--i": i } as any}><button type="button" onClick={() => setOpen(m)}><Plate still id={m.dish.recipe} name={m.dish.name.en} foods={m.dish.ingredients} kind={m.dish.kind} /><small>{mealName(m.meal)}</small><b>{x(m.dish.name)}</b><small>{n(m.dish.kcal)} kcal</small>{isDone(p.id, date, m.meal) && <span class="ok"><Icon name="check" size={16} /></span>}</button></li>)}</ul>}</section>
      {s && !p.goals.regular && <section class="pad"><h3>{t("On an average day of this menu", "En un día promedio de este menú")}</h3><Average name={p.profile.name} /></section>}</>}
    {open && <DishSheet entry={open} dayNumber={at} date={date} onClose={() => setOpen(null)} />}</>;
}
/** Each goal with what the menu brings. "At least" and "at most" are written, not left to the color. */
function Average({ name }: { name: string }) {
  const s = state.plan!.plan.summary.find((y) => y.name === name)!, g = state.plan!.plan.goals.find((y) => y.name === name)!, a = s.average;
  const rows: [string, number, number, string, boolean, string][] = [[t("Protein", "Proteínas"), a.protein, g.proteinMinG, "g", true, "protein"], [t("Fiber", "Fibra"), a.fiber, g.fiberMinG, "g", true, "fiber"], [t("Fruit and vegetables", "Frutas y verduras"), a.produce, g.produceMinG, "g", true, "produce"], [t("Sodium", "Sodio"), a.sodium, g.sodiumMaxMg, "mg", false, "sodium"]];
  return <ul class="goals">{rows.map(([l, v, goal, u, least, key]) => <li class={s.meets[key] === false ? "miss" : ""}><span>{l}</span><b>{n(v)} {u}</b><small>{least ? t(`at least ${n(goal)}`, `mínimo ${n(goal)}`) : t(`at most ${n(goal)}`, `máximo ${n(goal)}`)}{s.meets[key] === false ? t(", not met", ", no cumple") : ""}</small></li>)}</ul>;
}
