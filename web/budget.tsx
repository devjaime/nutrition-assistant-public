/** The budget over time, and the meals the family eats out or orders. */
import { useEffect, useState } from "preact/hooks";
import type { BudgetChange, FamilyMeal, Weekday } from "../engine/budget.ts";
import { WEEKDAYS } from "../engine/budget.ts";
import { T } from "../engine/i18n.ts";
import type { Meal } from "../engine/types.ts";
import { call, clp, day, failed, n, read, reload, state, t, toast } from "./state.ts";
import { Locked } from "./plans.tsx";
import { Button, Choice, Count, Field, Icon, MoneyField, Note, Sheet, Stepper } from "./ui.tsx";

export interface BudgetData {
  month: string; amount: number; changes: BudgetChange[];
  months: { month: string; amount: number; once: boolean; spent: { groceries: number; eatingOut: number; total: number; left: number } | null }[];
  familyMeals: FamilyMeal[]; eatingOut: { id: string; date: string; kind: FamilyMeal["kind"]; cost: number; place: string | null }[];
  plan: { monthlyCost: number; affordable: boolean; groceries: number; orders: number; familyMealsCost: number; roomPerFamilyMeal: number | null; familyMeals: { date: string; meal: Meal; kind: FamilyMeal["kind"]; cost: number }[] } | null;
}
const monthName = (m: string, long = true) => day(`${m}-15`, { month: long ? "long" : "short", year: "numeric" }).replace(" de ", " ");
/** Monday 5 January 1970 plus as many days. */
export const weekdayName = (d: Weekday) => day(new Date((4 + WEEKDAYS.indexOf(d)) * 864e5).toISOString().slice(0, 10), { weekday: "long" });
const what = (kind: FamilyMeal["kind"], meal: Meal) => (kind === "out" ? (meal === "lunch" ? t("Lunch out", "Almuerzo afuera") : t("Dinner out", "Cena afuera")) : meal === "lunch" ? t("Lunch delivered", "Almuerzo a domicilio") : t("Dinner delivered", "Cena a domicilio"));
function useBudget() {
  const [data, setData] = useState<BudgetData | null>(null), load = () => read<BudgetData>("/budget").then(setData, failed);
  useEffect(() => { void load(); }, []);
  return [data, load] as const;
}
const Waiting = () => <div class="skeleton"><i /><i /><i /></div>;

function MonthSheet({ data, month, onClose, onSaved }: { data: BudgetData; month: string; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const now = data.months.find((m) => m.month === month)!, own = data.changes.some((c) => c.month === month), [amount, setAmount] = useState<number | undefined>(now.amount), [once, setOnce] = useState(now.once), name = monthName(month);
  const go = async (f: () => Promise<unknown>) => { try { await f(); await Promise.all([onSaved(), reload()]); toast(T("Budget saved.", "Presupuesto guardado.")); onClose(); } catch (e) { failed(e); } };
  return <Sheet title={name} onClose={onClose} foot={<Button wide disabled={!amount || amount < 20000} onClick={() => go(() => call("PUT", `/budget/${month}`, { amount, ...(once && { once }) }))}>{t("Save", "Guardar")}</Button>}><div class="stack">
    <MoneyField label={t("Food budget", "Presupuesto de comida")} value={amount} onChange={setAmount} hint={t("Supermarket, meals out and delivery.", "Supermercado, salidas a comer y pedidos.")} />
    <Choice stacked label={t("How long", "Por cuánto tiempo")} value={once} onChange={setOnce} options={[{ value: false, label: t(`From ${name} on`, `Desde ${name.toLowerCase()} en adelante`) }, { value: true, label: t(`Only ${name}`, `Solo ${name.toLowerCase()}`), hint: t("Then it goes back to the usual", "Después vuelve a lo habitual") }]} />
    {own && <Button wide kind="plain" onClick={() => go(() => call("DELETE", `/budget/${month}`))}>{t("Undo this month's change", "Deshacer el cambio de este mes")}</Button>}</div></Sheet>;
}
export function BudgetSheet({ onClose }: { onClose: () => void }) {
  const [data, load] = useBudget(), [open, setOpen] = useState("");
  const now = data?.months.find((m) => m.month === data.month), s = now?.spent, part = (v: number) => `${Math.min(100, (v / now!.amount) * 100)}%`, past = data?.months.filter((m) => m.month < data.month && (m.spent?.total ?? 0) > 0) ?? [];
  return <Sheet title={t("Budget", "Presupuesto")} onClose={onClose}>{!data || !now ? <Waiting /> : <div class="stack">
    {!s ? <Locked title={t("Follow what you spend with the Family plan", "Sigan el gasto con el plan Familia")}>{t("The menu keeps to your budget in both plans.", "El menú respeta su presupuesto en los dos planes.")}</Locked> : <><div class={s.left < 0 ? "cost over" : "cost"}><small>{s.left < 0 ? t(`Over in ${monthName(now.month)}`, `De más en ${monthName(now.month).toLowerCase()}`) : t(`Left in ${monthName(now.month)}`, `Queda en ${monthName(now.month).toLowerCase()}`)}</small><strong><Count to={Math.abs(s.left)} show={(v) => clp(v)} /></strong><small>{t(`of ${clp(now.amount)}`, `de ${clp(now.amount)}`)}</small></div>
    <div class="split" aria-hidden="true"><i style={{ width: part(s.groceries) }} /><i class="out" style={{ width: part(s.eatingOut) }} /></div>
    <ul class="split-key"><li><i />{t("Supermarket", "Supermercado")}<b>{clp(s.groceries)}</b></li><li><i class="out" />{t("Meals out and delivery", "Salidas y pedidos")}<b>{clp(s.eatingOut)}</b></li></ul>
    <p class="fine">{t("It counts what you ticked in Shopping and the meals out you wrote down.", "Cuenta lo que marcaste en Compras y las salidas que anotaste.")}</p></>}
    <h3>{t("Coming months", "Próximos meses")}</h3>
    <ul class="lines">{data.months.filter((m) => m.month >= data.month).map((m) => <li><button type="button" class="line-item" onClick={() => setOpen(m.month)}><span><b>{monthName(m.month)}</b>{m.once ? <small>{t("Only this month", "Solo este mes")}</small> : data.changes.some((c) => c.month === m.month) && <small>{t("From here on", "Desde aquí en adelante")}</small>}</span><b class="amount">{clp(m.amount)}</b><Icon name="pen" size={18} /></button></li>)}</ul>
    {past.length > 0 && <><h3>{t("Months that went by", "Meses anteriores")}</h3><ul class="lines">{past.map((m) => <li class="saved"><span><b>{monthName(m.month)}</b><small>{m.spent!.left < 0 ? t(`${clp(-m.spent!.left)} over`, `${clp(-m.spent!.left)} de más`) : t(`${clp(m.spent!.left)} left over`, `Sobraron ${clp(m.spent!.left)}`)}</small></span><b class="amount">{clp(m.spent!.total)}</b></li>)}</ul></>}</div>}
    {open && data && <MonthSheet data={data} month={open} onClose={() => setOpen("")} onSaved={load} />}</Sheet>;
}

/** Writes down what was actually paid for a meal out or an order. */
export function SpentSheet({ kind: first = "out", cost: planned, date: when, onClose, onSaved }: { kind?: FamilyMeal["kind"]; cost?: number; date?: string; onClose: () => void; onSaved?: () => unknown }) {
  const today = state.household!.today, [kind, setKind] = useState(first), [cost, setCost] = useState(planned), [place, setPlace] = useState(""), [date, setDate] = useState(when && when <= today ? when : today);
  const save = async () => { try { await call("POST", "/eating-out", { kind, cost, date, ...(place.trim() && { place: place.trim() }) }); toast(T("Saved in this month's spending.", "Guardado en el gasto del mes.")); await onSaved?.(); onClose(); } catch (e) { failed(e); } };
  return <Sheet title={t("What did you spend?", "¿Cuánto gastaron?")} onClose={onClose} foot={<Button wide disabled={!cost || !date} onClick={save}>{t("Save", "Guardar")}</Button>}><div class="stack"><Choice label={t("Kind", "Tipo")} value={kind} onChange={setKind} options={[{ value: "out", label: t("We ate out", "Salimos") }, { value: "delivery", label: t("We ordered", "Pedimos") }]} /><MoneyField label={t("Total for the family", "Total de la familia")} value={cost} onChange={setCost} /><Field label={t("Place", "Lugar")} hint={t("Optional", "Opcional")}><input value={place} maxLength={80} onInput={(e) => setPlace(e.currentTarget.value)} /></Field><Field label={t("Date", "Fecha")}><input type="date" max={today} value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field></div></Sheet>;
}
function AddMealSheet({ meals, onClose, onSaved }: { meals: FamilyMeal[]; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [m, setM] = useState<Partial<FamilyMeal> & { times: number }>({ kind: "out", day: "sunday", meal: "lunch", times: 4 });
  const save = async () => { try { await call("PATCH", "/household", { settings: { familyMeals: [...meals, m] } }); await Promise.all([onSaved(), reload()]); toast(T("Saved. Rebuild the menu to make room for it.", "Guardado. Rehaz el menú para hacerle espacio.")); onClose(); } catch (e) { failed(e); } };
  return <Sheet title={t("A family meal", "Una comida en familia")} onClose={onClose} foot={<Button wide disabled={!m.cost || !m.times} onClick={save}>{t("Save", "Guardar")}</Button>}><div class="stack">
    <Choice label={t("Kind", "Tipo")} value={m.kind} onChange={(kind) => setM({ ...m, kind })} options={[{ value: "out", label: t("Eat out", "Salir a comer") }, { value: "delivery", label: t("Order in", "Pedir a domicilio") }]} />
    <Choice label={t("Meal", "Comida")} value={m.meal} onChange={(meal) => setM({ ...m, meal })} options={[{ value: "lunch", label: t("Lunch", "Almuerzo") }, { value: "dinner", label: t("Dinner", "Cena") }]} />
    <div class="field"><span>{t("Day", "Día")}</span><div class="chips" role="radiogroup" aria-label={t("Day", "Día")}>{[...WEEKDAYS.slice(4), ...WEEKDAYS.slice(0, 4)].map((d) => <button type="button" class={m.day === d ? "chip on" : "chip"} role="radio" aria-checked={m.day === d} onClick={() => setM({ ...m, day: d })}>{weekdayName(d)}</button>)}</div></div>
    <Stepper label={t("Times a month", "Veces al mes")} value={m.times} max={4} onChange={(times) => setM({ ...m, times })} />
    <MoneyField label={t("For the whole family, each time", "Para toda la familia, cada vez")} value={m.cost} onChange={(cost) => setM({ ...m, cost })} hint={m.cost ? t(`${clp(m.cost * m.times)} a month`, `${clp(m.cost * m.times)} al mes`) : t("With the tip or the delivery fee", "Con propina o envío")} /></div></Sheet>;
}
export function FamilyMealsSheet({ onClose }: { onClose: () => void }) {
  const [data, load] = useBudget(), [open, setOpen] = useState<"" | "add" | "spent">(""), today = state.household!.today, p = data?.plan, next = p?.familyMeals.filter((x) => x.date >= today) ?? [];
  const change = async (f: () => Promise<unknown>) => { try { await f(); await Promise.all([load(), reload()]); } catch (e) { failed(e); } };
  return <Sheet title={t("Eating out and ordering in", "Salir a comer o pedir")} onClose={onClose} foot={<Button wide icon="plus" onClick={() => setOpen("add")}>{t("Plan a family meal", "Planificar una comida en familia")}</Button>}>{!data ? <Waiting /> : <div class="stack">
    <p>{t("Set part of the budget aside for the weekend. The menu does not cook that meal and makes room for it with cheaper dishes at home.", "Reserva una parte del presupuesto para el fin de semana. El menú no cocina esa comida y le hace espacio con platos más económicos en casa.")}</p>
    {data.familyMeals.length > 0 && <ul class="lines">{data.familyMeals.map((m, i) => <li class="saved"><span><b>{what(m.kind, m.meal)}</b><small>{weekdayName(m.day)}, {m.times === 1 ? t("once a month", "1 vez al mes") : t(`${m.times} times a month`, `${m.times} veces al mes`)}. {t(`${clp(m.cost)} each`, `${clp(m.cost)} cada vez`)}</small></span><button type="button" class="round" aria-label={t(`Remove ${what(m.kind, m.meal)}`, `Quitar ${what(m.kind, m.meal)}`)} onClick={() => change(() => call("PATCH", "/household", { settings: { familyMeals: data.familyMeals.filter((_, k) => k !== i) } }))}><Icon name="trash" size={18} /></button></li>)}</ul>}
    {p && p.familyMeals.length > 0 && p.roomPerFamilyMeal !== null && (p.affordable ? <Note>{t(`With the current menu, they can cost up to about ${clp(p.roomPerFamilyMeal)} each on average.`, `Con el menú actual pueden costar hasta cerca de ${clp(p.roomPerFamilyMeal)} cada una en promedio.`)}</Note> : <Note kind="warn">{p.roomPerFamilyMeal ? t(`The budget does not cover it all. It fits if they cost up to about ${clp(p.roomPerFamilyMeal)} each on average.`, `El presupuesto no alcanza para todo. Alcanza si cuestan hasta cerca de ${clp(p.roomPerFamilyMeal)} cada una en promedio.`) : t("The food at home already takes the whole budget. Try fewer times, or raise it.", "La comida de la casa ya ocupa todo el presupuesto. Prueba con menos veces, o súbelo.")}</Note>)}
    {next.length > 0 && <><h3>{t("Coming up", "Lo que viene")}</h3><ul class="lines">{next.map((x) => <li class="saved"><span><b>{day(x.date)}</b><small>{what(x.kind, x.meal)}</small></span><b class="amount">{clp(x.cost)}</b></li>)}</ul></>}
    <Button wide kind="soft" icon="pen" onClick={() => setOpen("spent")}>{t("Write down what we spent", "Anotar lo que gastamos")}</Button>
    {data.eatingOut.length > 0 && <ul class="lines">{data.eatingOut.slice(0, 12).map((e) => <li class="saved"><span><b>{e.place ?? (e.kind === "out" ? t("Meal out", "Salida a comer") : t("Delivery", "Pedido a domicilio"))}</b><small>{day(e.date, { day: "numeric", month: "long" })}</small></span><b class="amount">{clp(e.cost)}</b><button type="button" class="round" aria-label={t("Delete this expense", "Borrar este gasto")} onClick={() => change(() => call("DELETE", `/eating-out/${e.id}`))}><Icon name="trash" size={18} /></button></li>)}</ul>}
    <p class="fine">{t("The nutrition of these meals is an estimate: 40% of each person's energy for the day, as a typical restaurant dish.", "Los nutrientes de estas comidas son una estimación: 40 % de la energía del día de cada persona, como un plato de restaurante típico.")}</p></div>}
    {open === "add" && data && <AddMealSheet meals={data.familyMeals} onClose={() => setOpen("")} onSaved={load} />}{open === "spent" && <SpentSheet onClose={() => setOpen("")} onSaved={load} />}</Sheet>;
}
export const familyMealsLine = (ms: FamilyMeal[] = []) => (ms.length ? ms.map((m) => `${what(m.kind, m.meal)}, ${n(m.times)} ${t("a month", "al mes")}`).join("; ") : t("Set money aside for the weekend", "Reserva para el fin de semana"));
