/** What has been done, by day, week, month and year. */
import { useEffect, useState } from "preact/hooks";
import type { Bucket, Period, Progress } from "../engine/progress.ts";
import { QUESTIONS } from "../engine/reflections.ts";
import { T } from "../engine/i18n.ts";
import { KeptPrivate, OnlyLooking } from "./account.tsx";
import { canEdit, call, day, failed, me, n, read, reload, state, t, toast, x, type HistoryData, type Member } from "./state.ts";
import { Button, Count, Face, Icon, moodName, Tabs } from "./ui.tsx";
import { mealName, People } from "./today.tsx";
import { RewardStrip } from "./rewards.tsx";
import { ShareSheet } from "./share.tsx";
import { WeighSheet } from "./feel.tsx";
import { limits, Locked } from "./plans.tsx";

const label = (b: Bucket, p: Period, short = false) => (b.meal ? mealName(b.meal) : p === "year" ? day(b.from, short ? { month: "narrow" } : { month: "long", year: "numeric" }) : day(b.from, short ? (p === "week" ? { weekday: "narrow" } : { day: "numeric" }) : { weekday: "long", day: "numeric", month: "long" }));
function Bars({ p }: { p: Progress }) {
  const [at, setAt] = useState<number | null>(null), b = at === null ? null : p.buckets[at];
  useEffect(() => setAt(null), [p]);
  return <figure class="chart"><figcaption>{b ? <><b>{label(b, p.period)}</b><span>{p.period === "day" ? (b.done ? t("done", "hecha") : t("not yet", "todavía no")) : b.planned ? t(`${b.done} of ${b.planned} meals`, `${b.done} de ${b.planned} comidas`) : t("no menu", "sin menú")}{b.mood && p.period !== "day" ? `, ${moodName(b.mood).toLowerCase()}` : ""}</span></> : <><b>{t("Meals of the menu", "Comidas del menú")}</b><span>{t("Tap a bar", "Toca una barra")}</span></>}</figcaption>
    <div class={`bars ${p.period}`}>{p.buckets.map((q, i) => <button type="button" key={q.from + (q.meal ?? "")} class={at === i ? "on" : ""} onClick={() => setAt(at === i ? null : i)} onMouseEnter={() => setAt(i)} onMouseLeave={() => setAt(null)} onFocus={() => setAt(i)} aria-label={`${label(q, p.period)}: ${q.done} / ${q.planned}`}><span class={q.planned ? "" : "none"}><i style={{ height: q.planned ? `${Math.min(100, (q.done / q.planned) * 100)}%` : 0, "--i": i } as any} /></span><small>{p.period === "month" && i % 5 !== 4 ? "" : p.period === "day" ? mealName(q.meal!) : label(q, p.period, true)}</small></button>)}</div></figure>;
}
function Weight({ w, target }: { w: NonNullable<Progress["weight"]>; target: number | null }) {
  const [at, setAt] = useState<number | null>(null), ps = w.points, ys = [...ps.map((q) => q.kg), ...(target && Math.abs(target - w.last) < 6 ? [target] : [])], lo = Math.floor(Math.min(...ys) - 0.5), hi = Math.ceil(Math.max(...ys) + 0.5), t0 = Date.parse(ps[0].date), t1 = Date.parse(ps.at(-1)!.date) || t0 + 1;
  const X = (d: string) => 34 + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * 270, Y = (k: number) => 12 + ((hi - k) / (hi - lo)) * 110, path = ps.map((q, i) => `${i ? "L" : "M"}${X(q.date).toFixed(1)} ${Y(q.kg).toFixed(1)}`).join(""), s = ps[at ?? ps.length - 1];
  const near = (e: { clientX: number; currentTarget: SVGSVGElement }) => { const r = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * 320; setAt(ps.reduce((a, q, i) => (Math.abs(X(q.date) - px) < Math.abs(X(ps[a].date) - px) ? i : a), 0)); };
  return <figure class="chart"><figcaption><b>{t("Weight", "Peso")}</b><span>{n(s.kg, 1)} kg, {day(s.date, { day: "numeric", month: "long" })}</span></figcaption>
    <svg viewBox="0 0 320 146" class="line" role="img" aria-label={t(`Weight from ${n(w.first, 1)} to ${n(w.last, 1)} kg`, `Peso de ${n(w.first, 1)} a ${n(w.last, 1)} kg`)} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setAt(null)}>
      {[lo, (lo + hi) / 2, hi].map((k) => <g><line x1="34" x2="308" y1={Y(k)} y2={Y(k)} class="grid" /><text x="28" y={Y(k) + 3.5} text-anchor="end">{n(k, 1)}</text></g>)}
      {target && ys.includes(target) && target !== w.last && <g><line x1="34" x2="308" y1={Y(target)} y2={Y(target)} class="target" /><text x="308" y={Y(target) - 5} text-anchor="end">{t("first target", "primera meta")}</text></g>}
      <path d={path} pathLength={1} class="trace" key={path} />{ps.map((q, i) => <circle cx={X(q.date)} cy={Y(q.kg)} r={i === (at ?? ps.length - 1) ? 5.5 : ps.length > 20 ? 0 : 3.5} class={i === (at ?? ps.length - 1) ? "on" : ""} />)}
      <text x="34" y="142">{day(ps[0].date, { day: "numeric", month: "short" })}</text>{ps.length > 1 && <text x="308" y="142" text-anchor="end">{day(ps.at(-1)!.date, { day: "numeric", month: "short" })}</text>}</svg></figure>;
}
const KINDS = (): Record<string, string> => ({ hunger: t("Hunger", "Hambre"), headache: t("Headache", "Dolor de cabeza"), fatigue: t("Tiredness", "Cansancio"), dizziness: t("Dizziness", "Mareo"), nausea: t("Nausea", "Náuseas"), other_discomfort: t("Discomfort", "Molestia"), off_plan: t("Ate something else", "Comió otra cosa") });

export function ProgressScreen() {
  const m = me()!;
  if (m.hidden) return <><header class="top"><div class="top-in"><div><small>{t("Their own pace", "A su ritmo")}</small><h1>{t("Progress", "Progreso")}</h1></div></div><People /></header><KeptPrivate name={m.profile.name} /></>;
  return <Own key={m.id} m={m} />;
}
function Own({ m }: { m: Member }) {
  const own = canEdit(m), [period, setPeriod] = useState<Period>("week"), [p, setP] = useState<Progress | null>(null), [h, setH] = useState<HistoryData | null>(null), [share, setShare] = useState(false), [weigh, setWeigh] = useState(false), [again, setAgain] = useState(0);
  const locked = limits()?.longProgress === false && (period === "month" || period === "year");
  useEffect(() => { if (locked) return; let on = true; Promise.all([read<Progress>(`/people/${m.id}/progress?period=${period}`), read<HistoryData>(`/people/${m.id}/history`)]).then(([a, b]) => { if (on) { setP(a); setH(b); } }, (e) => on && failed(e)); return () => { on = false; }; }, [m.id, period, again, state.plan?.mealsDone.length, locked]);
  const remove = async (path: string) => { try { await call("DELETE", `/people/${m.id}${path}`); await reload(); setAgain(again + 1); toast(T("Deleted.", "Borrado.")); } catch (e) { failed(e); } };
  const noWeight = m.profile.age < 18 || !!m.profile.conditions?.includes("eating_disorder");
  const diary = [...(h?.reflections ?? []).map((r) => ({ date: r.date, r, l: null })), ...(h?.logs ?? []).map((l) => ({ date: l.date, r: null, l }))].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 20);
  return <><header class="top"><div class="top-in"><div><small>{t("Your own pace", "A tu ritmo")}</small><h1>{t("Progress", "Progreso")}</h1></div>{own && p && p.activeDays > 0 && <Button kind="lime" icon="share" onClick={() => setShare(true)}>{t("Share", "Compartir")}</Button>}</div><People /></header>
    <RewardStrip />
    <div class="pad stack"><OnlyLooking name={m.profile.name} /><Tabs label={t("Period", "Período")} value={period} onChange={setPeriod} options={[{ value: "day", label: t("Day", "Día") }, { value: "week", label: t("Week", "Semana") }, { value: "month", label: t("Month", "Mes") }, { value: "year", label: t("Year", "Año") }]} />
      {locked ? <Locked title={t("Month and year are in the Family plan", "El mes y el año están en el plan Familia")}>{t("What you log is kept, and you will see it all if you change plans.", "Lo que registras se guarda, y lo verás completo si cambias de plan.")}</Locked> : !p ? <div class="skeleton"><i /><i /><i /></div> : <div class="stack enter" key={period + m.id}><p class="message">{x(p.message)}</p>
        <div class="facts"><div><strong><Count to={p.mealsDone} show={(v) => n(Math.round(v))} /></strong>{p.mealsPlanned > p.mealsDone ? t(`of ${n(p.mealsPlanned)} meals`, `de ${n(p.mealsPlanned)} comidas`) : t("meals done", "comidas hechas")}</div><div><strong><Count to={p.streak} show={(v) => n(Math.round(v))} /></strong>{p.streak === 1 ? t("day in a row", "día seguido") : t("days in a row", "días seguidos")}</div>{p.averageMood !== null && <div><strong><Face mood={Math.round(p.averageMood)} /></strong>{moodName(p.averageMood).toLowerCase()}</div>}</div>
        <Bars p={p} />{p.weight && p.weight.points.length > 1 && <Weight w={p.weight} target={m.goals.firstTargetKg} />}</div>}
      {!noWeight && own && <Button wide kind="soft" icon="scale" onClick={() => setWeigh(true)}>{t("Write down my weight", "Anotar mi peso")}</Button>}
      {diary.length > 0 && <section><h2>{t("Diary", "Diario")}</h2><ul class="diary">{diary.map(({ date, r, l }) => <li key={r ? date : l!.id}>{r ? <Face mood={r.mood} /> : <span class="bubble"><Icon name={l!.kind === "off_plan" ? "pen" : "heart"} size={18} /></span>}<div><small>{day(date, { weekday: "short", day: "numeric", month: "long" })}</small>{r ? <>{r.note ? <><i>{x(QUESTIONS.find((q) => q.id === r.question)?.text ?? T("", ""))}</i><p>{r.note}</p></> : <p>{moodName(r.mood)}</p>}</> : <p>{KINDS()[l!.kind]}{l!.approxKcal ? t(`, about ${n(l!.approxKcal)} kcal`, `, cerca de ${n(l!.approxKcal)} kcal`) : ""}</p>}</div>{own && <button type="button" class="round" aria-label={t("Delete", "Borrar")} onClick={() => remove(r ? `/reflections/${date}` : `/logs/${l!.id}`)}><Icon name="trash" size={18} /></button>}</li>)}</ul></section>}</div>
    {share && p && <ShareSheet progress={p} onClose={() => setShare(false)} />}{weigh && <WeighSheet onClose={() => { setWeigh(false); setAgain(again + 1); }} />}</>;
}
