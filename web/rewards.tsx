/** Streak, goals of the day, level and stickers. They celebrate what someone logged; nothing here ever scolds or compares people. */
import { useEffect, useRef, useState } from "preact/hooks";
import { T } from "../engine/i18n.ts";
import { MAX_SAVERS, SAVER_EVERY, type Rewards, type Sticker } from "../engine/rewards.ts";
import { day, me, n, rewardsHidden, set, setRewardsHidden, state, t, toast, x, type Won } from "./state.ts";
import { Button, calm, celebrate, Count, Icon, Sheet, Tabs } from "./ui.tsx";
import { FoodIcon } from "./plate.tsx";

/** A fruit label, like the ones at the market. */
export const Label = ({ s, big }: { s: Sticker; big?: boolean }) => <span class={`label${s.earnedOn ? "" : " locked"}${big ? " big" : ""}`}><FoodIcon food={s.food} /></span>;
export const Flame = ({ on, size = 34 }: { on: boolean; size?: number }) => <svg class={on ? "flame on" : "flame"} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><path class="out" d="M16.500 2c1 5.200 9.500 8.800 9.500 17a10 10 0 0 1-20 0c0-4.300 2.300-7 4.300-9 .3 2.400 1.200 3.800 2.700 4.500C12.600 9.800 13.300 5.300 16.500 2Z" /><path class="in" d="M16.300 15.500c.6 2.800 4.200 4 4.200 7.700a4.500 4.500 0 0 1-9 0c0-3.300 3.300-4.600 4.800-7.700Z" /></svg>;
const inRow = (k: number) => (k === 1 ? t("day in a row", "día seguido") : t("days in a row", "días seguidos"));
function Week({ r }: { r: Rewards }) {
  const says = { active: t("logged", "con registro"), saved: t("covered by a saver", "cubierto por un comodín"), missed: t("nothing logged", "sin registro"), open: t("today", "hoy") };
  return <span class="week" role="img" aria-label={r.week.map((d) => `${day(d.date, { weekday: "long" })}: ${says[d.state]}`).join(", ")}>{r.week.map((d, i) => <i class={d.state} style={{ "--i": i } as any}><b>{day(d.date, { weekday: "narrow" })}</b><em>{d.state === "active" ? <Icon name="check" size={13} /> : d.state === "saved" ? <Icon name="heart" size={12} /> : null}</em></i>)}</span>;
}

/** The strip on Today and Progress. */
export function RewardStrip() {
  const [open, setOpen] = useState(false), p = me()!, r = state.rewards?.person === p.id ? state.rewards.data : null;
  if (!r?.available) return null;
  const done = r.goals.filter((g) => g.have >= g.need).length;
  return <>{rewardsHidden() ? <button type="button" class="link show-rewards" onClick={() => { setRewardsHidden(false); set({}); }}>{t("Show streak and stickers", "Mostrar racha y pegatinas")}</button>
    : <button type="button" class="strip" onClick={() => setOpen(true)} aria-label={t(`Streak of ${r.streak}. ${done} of ${r.goals.length} goals today. See your rewards`, `Racha de ${r.streak}. ${done} de ${r.goals.length} metas de hoy. Ver tus recompensas`)}><span class="streak"><Flame on={r.streak > 0} /><strong key={r.streak} class="pop">{n(r.streak)}</strong></span><Week r={r} /><Icon name="next" size={18} /></button>}
    {open && <RewardSheet r={r} onClose={() => setOpen(false)} />}</>;
}

function RewardSheet({ r, onClose }: { r: Rewards; onClose: () => void }) {
  const [tab, setTab] = useState<"today" | "stickers">("today"), [picked, setPicked] = useState(""), l = r.level, share = l.to ? (r.points - l.from) / (l.to - l.from) : 1, got = r.stickers.filter((s) => s.earnedOn).length, [w, setW] = useState(0);
  useEffect(() => { const f = requestAnimationFrame(() => setW(share)); return () => cancelAnimationFrame(f); }, [share, tab]);
  return <Sheet title={t("Your rewards", "Tus recompensas")} onClose={onClose}><div class="stack rewards">
    <Tabs label={t("Section", "Sección")} value={tab} onChange={setTab} options={[{ value: "today", label: t("Streak", "Racha") }, { value: "stickers", label: t(`Stickers ${got}/${r.stickers.length}`, `Pegatinas ${got}/${r.stickers.length}`) }]} />
    {tab === "today" ? <div class="stack enter" key="t">
      <div class="flames"><Flame on={r.streak > 0} size={92} /><strong><Count to={r.streak} show={(v) => n(Math.round(v))} /></strong><p>{r.streak ? inRow(r.streak) : r.bestStreak ? t("Good to see you. Everything you earned is still here.", "Qué bueno verte. Todo lo que ganaste sigue aquí.") : t("Log a meal and your streak begins.", "Registra una comida y parte tu racha.")}</p></div><Week r={r} />
      <div class="saver"><span class="hearts">{Array.from({ length: MAX_SAVERS }, (_, i) => <i class={i < r.savers ? "on" : ""}><Icon name="heart" size={18} /></i>)}</span><p><b>{r.savers === 1 ? t("1 saver", "1 comodín") : t(`${r.savers} savers`, `${r.savers} comodines`)}</b>{r.savers < MAX_SAVERS ? t(` Each one covers a day you miss. ${r.saverIn === 1 ? "One more day" : `${r.saverIn} more days`} with something logged earns another.`, ` Cada uno cubre un día sin registrar. Con ${r.saverIn === 1 ? "un día más" : `${r.saverIn} días más`} de registros ganas otro.`) : t(" Each one covers a day you miss.", " Cada uno cubre un día sin registrar.")}</p></div>
      <section><h3>{t("Goals for today", "Metas de hoy")}</h3>{r.resting ? <p class="rest">{t("Today is for resting. There are no goals, and your streak is safe.", "Hoy toca descansar. No hay metas, y tu racha está a salvo.")}</p> : <ul class="quests">{r.goals.map((g) => <li class={g.have >= g.need ? "done" : ""}><span class="q"><Icon name={g.have >= g.need ? "check" : "spark"} size={18} /></span><div><b>{x(g.text)}</b><span class="bar"><i style={{ width: `${(g.have / g.need) * 100}%` }} /></span></div><small>{g.have}/{g.need}</small></li>)}</ul>}</section>
      <section class="level"><div><b>{t(`Level ${l.number}: ${x(l.name)}`, `Nivel ${l.number}: ${x(l.name)}`)}</b><small>{t(`${n(r.points)} points`, `${n(r.points)} puntos`)}</small></div><span class="bar"><i style={{ width: `${Math.max(3, w * 100)}%` }} /></span><small>{l.to ? t(`${n(l.to - r.points)} points to the next level`, `Faltan ${n(l.to - r.points)} puntos para el nivel siguiente`) : t("That is the last level.", "Ese es el último nivel.")}</small></section>
      <p class="fine">{t("A meal gives 10 points, a pause 10 and each goal 5. A meal off plan counts the same. Eating less, weighing in or losing weight gives nothing.", "Una comida da 10 puntos, una pausa 10 y cada meta 5. Una comida fuera del plan vale lo mismo. Comer menos, pesarte o bajar de peso no da nada.")}</p>
      <Button wide kind="plain" onClick={() => { setRewardsHidden(true); set({}); onClose(); toast(T("Hidden on this device. You can bring them back in Progress.", "Ocultas en este equipo. Puedes volver a mostrarlas en Progreso.")); }}>{t("Hide rewards on this device", "Ocultar las recompensas en este equipo")}</Button>
    </div> : <ul class="stickers enter" key="s">{r.stickers.map((s, i) => <li style={{ "--i": i } as any}><button type="button" aria-expanded={picked === s.id} onClick={() => setPicked(picked === s.id ? "" : s.id)}><Label s={s} /><b>{x(s.name)}</b><small>{picked === s.id ? x(s.how) : s.earnedOn ? day(s.earnedOn, { day: "numeric", month: "short" }) : s.need > 1 ? `${n(s.have)}/${n(s.need)}` : t("Not yet", "Todavía no")}</small></button></li>)}</ul>}
  </div></Sheet>;
}

/** Full-screen moment for a new sticker or level, one at a time. */
export function Unlocked() {
  const w = state.won[0], ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!w || !d) return; if (!d.open) d.showModal(); celebrate(); }, [w]);
  if (!w) return null;
  const close = () => set({ won: state.won.slice(1) });
  return <dialog ref={ref} class="pause unlocked" aria-label={t("New reward", "Recompensa nueva")} onCancel={(e) => { e.preventDefault(); close(); }}><div class="won" key={w.kind === "sticker" ? w.sticker.id : `level${w.level.number}`}>
    {w.kind === "sticker" ? <><Label s={w.sticker} big /><p>{t("New sticker", "Pegatina nueva")}</p><h2>{x(w.sticker.name)}</h2></> : <><span class="label big number"><b>{w.level.number}</b></span><p>{t("New level", "Nivel nuevo")}</p><h2>{x(w.level.name)}</h2></>}
    <Button wide kind="lime" onClick={close}>{t("Continue", "Seguir")}</Button></div></dialog>;
}
/** "+15" that rises and fades. */
export function floatPoints(points: number) {
  const e = document.createElement("div"); e.className = "gain"; e.setAttribute("role", "status"); e.textContent = t(`+${points} points`, `+${points} puntos`);
  e.popover = "manual"; document.body.append(e); e.showPopover(); setTimeout(() => e.remove(), calm() ? 1800 : 1500);
}
export type { Won };
