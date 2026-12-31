/** The free plan and the Family plan: what each one has, the trial, and what is shown in place of something the free plan does not have. */
import { useState } from "preact/hooks";
import { T } from "../engine/i18n.ts";
import { call, clp, day, failed, manages, reload, state, t, toast } from "./state.ts";
import { Button, Icon, Note, Sheet } from "./ui.tsx";

/** Undefined where there are no plans, such as on your own computer: everything is included. */
export const subscription = () => state.household?.subscription;
export const limits = () => subscription()?.limits;
export const maxPeople = () => limits()?.people ?? 10;
/** Whether a day of the menu, counted from 1, is outside what the plan shows. */
export const dayLocked = (d: number) => { const l = limits(); return !!l?.menuDays && d > state.plan!.day + l.menuDays - 1; };
/** The list of a week is shown as soon as one of the days in view needs it. */
export const weekLocked = (w: number) => dayLocked((w - 1) * 7 + 1);
export const planName = () => { const s = subscription(); return !s ? "" : s.plan === "free" ? t("Free", "Gratis") : s.kind === "trial" ? t(`Family, trial until ${until(s.until!)}`, `Familia, de prueba hasta el ${until(s.until!)}`) : s.until ? t(`Family, until ${until(s.until)}`, `Familia, hasta el ${until(s.until)}`) : t("Family", "Familia"); };
const until = (d: string) => day(d, { day: "numeric", month: "long" });

export function PlansSheet({ onClose }: { onClose: () => void }) {
  const s = subscription()!, free = s.plan === "free", yes = <Icon name="check" size={18} />, no = <span aria-label={t("No", "No")}>–</span>;
  const rows: [string, any, any][] = [
    [t("People", "Personas"), t("Up to 2", "Hasta 2"), t("Up to 10", "Hasta 10")], [t("Menu in view", "Menú a la vista"), t("3 days", "3 días"), t("28 days", "28 días")],
    [t("New menu", "Menú nuevo"), t("Every 7 days", "Cada 7 días"), t("Any time", "Cuando quieras")], [t("Shopping list", "Lista de compras"), t("This week, one store", "Esta semana, un local"), t("Whole month, best price among stores", "Todo el mes, al mejor precio entre locales")],
    [t("What you have spent", "Lo que llevan gastado"), no, yes], [t("Progress by month and year", "Progreso por mes y año"), no, yes],
  ];
  const trial = async () => { try { await call("POST", "/subscription/trial"); await reload(); toast(T("Your trial has started.", "Partió tu prueba.")); onClose(); } catch (e) { failed(e); } };
  return <Sheet title={t("Plans", "Planes")} onClose={onClose} foot={s.trialAvailable && manages() ? <Button wide icon="spark" onClick={trial}>{t(`Try the Family plan for ${s.trialDays} days`, `Probar el plan Familia por ${s.trialDays} días`)}</Button> : undefined}><div class="stack">
    <p>{t("You have the plan: ", "Tienen el plan: ")}<b>{planName()}</b></p>
    <table class="plans"><thead><tr><td /><th scope="col" class={free ? "on" : ""}>{t("Free", "Gratis")}</th><th scope="col" class={free ? "" : "on"}>{t("Family", "Familia")}</th></tr></thead><tbody>{rows.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
    <p>{t(`The Family plan costs ${clp(s.prices.month)} a month or ${clp(s.prices.year)} a year, for the whole family and with VAT.`, `El plan Familia cuesta ${clp(s.prices.month)} al mes o ${clp(s.prices.year)} al año, para toda la familia y con IVA.`)}{!s.forSale && ` ${t("It cannot be bought yet.", "Todavía no se puede contratar.")}`}</p>
    <Note>{t("Always free: allergies, health notices, blood tests, goals, diary, and downloading or deleting your data.", "Siempre gratis: alergias, avisos de salud, exámenes, metas, diario, y descargar o borrar sus datos.")}</Note>
    {s.trialAvailable && <p class="fine">{manages() ? t("No card needed. The trial ends by itself, nothing is charged and no data is deleted.", "Sin tarjeta. La prueba termina sola, no se cobra nada y no se borran datos.") : t("Whoever manages the family can start the trial.", "Quien administra la familia puede partir la prueba.")}</p>}</div></Sheet>;
}
/** In place of something the free plan does not have. */
export function Locked({ title, children }: { title: string; children: string }) {
  const [open, setOpen] = useState(false);
  return <section class="empty locked"><Icon name="spark" size={34} /><h2>{title}</h2><p>{children}</p><Button wide kind="soft" onClick={() => setOpen(true)}>{t("See the plans", "Ver los planes")}</Button>{open && <PlansSheet onClose={() => setOpen(false)} />}</section>;
}
