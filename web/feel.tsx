/** How someone feels, a meal off plan, a weigh-in and the pause. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { RedFlag, Symptom } from "../engine/followup.ts";
import { T, type Text } from "../engine/i18n.ts";
import { phraseFor, questionFor } from "../engine/reflections.ts";
import { call, failed, loadRewards, me, reload, state, t, toast, x } from "./state.ts";
import { Button, calm, celebrate, Chips, Face, Field, Icon, moodName, Note, NumberField, Sheet } from "./ui.tsx";

interface Answer { urgent: boolean; messages: Text[]; shouldRebuild: boolean }
function Result({ r, onClose, onRebuild }: { r: Answer; onClose: () => void; onRebuild: () => void }) {
  return <div class="stack enter">{r.urgent && <a class="btn danger wide" href="tel:131">{t("Call 131, SAMU", "Llamar al 131, SAMU")}</a>}{r.messages.map((m) => <Note kind={r.urgent ? "urgent" : "info"}>{x(m)}</Note>)}{!r.messages.length && <p>{t("Saved.", "Guardado.")}</p>}
    {r.shouldRebuild && <><p>{t("With this, the menu changes. It uses what you already have at home.", "Con esto, el menú cambia. Aprovecha lo que ya tienes en casa.")}</p><Button wide onClick={onRebuild}>{t("Rebuild the menu", "Rehacer el menú")}</Button></>}<Button wide kind="soft" onClick={onClose}>{t("Close", "Cerrar")}</Button></div>;
}
export function FeelSheet({ onClose, onRebuild }: { onClose: () => void; onRebuild: () => void }) {
  const p = me()!, [kinds, setKinds] = useState<Symptom[]>([]), [flags, setFlags] = useState<RedFlag[]>([]), [r, setR] = useState<Answer | null>(null);
  const save = async () => { try {
    let last: Answer | null = null; // the serious signs go first, in case the rest fails
    for (const [i, kind] of (kinds.length ? kinds : (["other_discomfort"] as Symptom[])).entries()) last = await call<Answer>("POST", `/people/${p.id}/logs`, { kind, ...(i === 0 && flags.length && { redFlags: flags }) });
    await reload(); setR(last);
  } catch (e) { failed(e); } };
  return <Sheet title={t(`How does ${p.profile.name} feel?`, `¿Cómo se siente ${p.profile.name}?`)} onClose={onClose} foot={r ? undefined : <Button wide kind={flags.length ? "danger" : "main"} disabled={!kinds.length && !flags.length} onClick={save}>{t("Save", "Guardar")}</Button>}>
    {r ? <Result r={r} onClose={onClose} onRebuild={onRebuild} /> : <div class="stack">
      <Chips label={t("Feelings", "Molestias")} value={kinds} onChange={setKinds} options={[{ value: "hunger", label: t("Hungry", "Con hambre") }, { value: "headache", label: t("Headache", "Dolor de cabeza") }, { value: "fatigue", label: t("Tired", "Con cansancio") }, { value: "dizziness", label: t("Dizzy", "Con mareo") }, { value: "nausea", label: t("Nauseous", "Con náuseas") }, { value: "other_discomfort", label: t("Something else", "Otra molestia") }]} />
      <h3>{t("Any of this right now?", "¿Algo de esto ahora mismo?")}</h3>
      <Chips label={t("Serious signs", "Señales graves")} value={flags} onChange={setFlags} options={[{ value: "fainting", label: t("Fainted", "Desmayo") }, { value: "confusion", label: t("Confusion", "Confusión") }, { value: "chest_pain", label: t("Chest pain", "Dolor en el pecho") }, { value: "one_sided_weakness", label: t("Weakness on one side", "Debilidad en un lado") }, { value: "sudden_headache", label: t("Sudden, very strong headache", "Dolor de cabeza súbito y muy fuerte") }, { value: "persistent_vomiting", label: t("Vomiting that does not stop", "Vómitos que no paran") }, { value: "seizure", label: t("Seizure", "Convulsión") }]} />
      {flags.length > 0 && <><Note kind="urgent">{t("This can be serious. Get emergency care now. Do not wait for the app.", "Esto puede ser grave. Busca atención de urgencia ahora. No esperes a la app.")}</Note><a class="btn danger wide" href="tel:131">{t("Call 131, SAMU", "Llamar al 131, SAMU")}</a></>}
      <p class="fine">{t("Being hungry or feeling unwell never makes the menu smaller.", "Tener hambre o sentirse mal nunca achica el menú.")}</p></div>}
  </Sheet>;
}
export function OffPlanSheet({ onClose, onRebuild }: { onClose: () => void; onRebuild: () => void }) {
  const p = me()!, [kcal, setKcal] = useState<number | undefined>(), [r, setR] = useState<Answer | null>(null);
  const save = async () => { try { const a = await call<Answer>("POST", `/people/${p.id}/logs`, { kind: "off_plan", ...(kcal !== undefined && { approxKcal: kcal }) }); await reload(); setR(a); } catch (e) { failed(e); } };
  const sizes: [string, number][] = [[t("A treat", "Un gustito"), 250], [t("A meal", "Una comida"), 700], [t("A feast", "Un banquete"), 1300]];
  return <Sheet title={t("I ate something else", "Comí otra cosa")} onClose={onClose} foot={r ? undefined : <Button wide onClick={save}>{t("Save", "Guardar")}</Button>}>{r ? <Result r={r} onClose={onClose} onRebuild={onRebuild} /> : <div class="stack">
    <p>{t("It happens to everyone, and nothing has to be made up for. Knowing it helps the menu fit you better.", "Nos pasa a todos, y no hay nada que compensar. Saberlo ayuda a que el menú te acomode mejor.")}</p>
    <div class="sizes">{sizes.map(([l, k]) => <button type="button" aria-pressed={kcal === k} onClick={() => setKcal(kcal === k ? undefined : k)}><b>{l}</b><small>{t(`about ${k} kcal`, `cerca de ${k} kcal`)}</small></button>)}</div>
    <p class="fine">{t("The amount is optional.", "La cantidad es opcional.")}</p></div>}</Sheet>;
}
export function WeighSheet({ onClose }: { onClose: () => void }) {
  const p = me()!, today = state.household!.today, [kg, setKg] = useState<number | undefined>(p.weightKg), [date, setDate] = useState(today);
  const save = async () => { if (kg! < 8 || kg! > 300) return toast(T("Check the weight. It goes in kilos.", "Revisa el peso. Va en kilos."), true); try { await call("POST", `/people/${p.id}/weigh-ins`, { kg, date }); await reload(); toast(T("Weight saved.", "Peso guardado.")); onClose(); } catch (e) { failed(e); } };
  return <Sheet title={t(`${p.profile.name}'s weight`, `Peso de ${p.profile.name}`)} onClose={onClose} foot={<Button wide disabled={!kg || !date || date > today} onClick={save}>{t("Save", "Guardar")}</Button>}><div class="stack"><NumberField label={t("Weight", "Peso")} unit="kg" decimals value={kg} onChange={setKg} /><Field label={t("Day", "Día")}><input type="date" max={today} value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field><p class="fine">{t("It moves up and down by a kilo or two within a week. With 5 weigh-ins over 14 days, the menu starts using the trend, not a single number.", "Sube y baja uno o dos kilos en la semana. Con 5 pesajes en 14 días, el menú usa la tendencia, no un número suelto.")}</p></div></Sheet>;
}

const BREATHS = 3, HALF = 4000;
/** Three breaths, one question. It can be skipped at any point. */
export function Pause({ onClose }: { onClose: () => void }) {
  const p = me()!, today = state.household!.today, q = questionFor(today), ref = useRef<HTMLDialogElement>(null), [half, setHalf] = useState(0), [mood, setMood] = useState(0), [note, setNote] = useState(""), breathing = half < BREATHS * 2;
  useEffect(() => { ref.current!.showModal(); }, []);
  useEffect(() => { if (!breathing) return; const k = setTimeout(() => setHalf(half + 1), HALF); return () => clearTimeout(k); }, [half]);
  const save = async () => { try { await call("POST", `/people/${p.id}/reflections`, { mood, question: q.id, ...(note.trim() && { note: note.trim() }) }); void loadRewards(true); if (mood >= 4) celebrate(); toast(T("Saved in your diary.", "Guardado en tu diario.")); onClose(); } catch (e) { failed(e); } };
  return <dialog ref={ref} class="pause" aria-label={t("A pause", "Una pausa")} onCancel={(e) => { e.preventDefault(); onClose(); }}><button type="button" class="round" aria-label={t("Close", "Cerrar")} onClick={onClose}><Icon name="close" /></button>
    {breathing ? <div class="breath" key="b"><div class={calm() ? "lung" : half % 2 ? "lung out" : "lung in"}><i /><i /><i /></div><p aria-live="polite">{half % 2 ? t("Breathe out", "Bota el aire") : t("Breathe in", "Toma aire")}</p><div class="pips">{Array.from({ length: BREATHS }, (_, i) => <i class={i <= half / 2 ? "on" : ""} />)}</div><button type="button" class="link" onClick={() => setHalf(BREATHS * 2)}>{t("Skip to the question", "Ir a la pregunta")}</button></div>
      : <div class="ask enter" key="a"><p class="phrase">{x(phraseFor(today))}</p><h2>{x(q.text)}</h2><textarea rows={3} maxLength={500} value={note} aria-label={x(q.text)} placeholder={t("Only if you feel like writing", "Solo si quieres escribir")} onInput={(e) => setNote(e.currentTarget.value)} />
        <h3>{t("And how was your day?", "¿Y cómo estuvo tu día?")}</h3><div class="moods" role="radiogroup" aria-label={t("Mood", "Ánimo")}>{[1, 2, 3, 4, 5].map((m) => <button type="button" role="radio" aria-checked={mood === m} aria-label={moodName(m)} onClick={() => setMood(m)}><Face mood={m} /></button>)}</div><p class="mood-name">{mood ? moodName(mood) : "\u00a0"}</p><Button wide kind="lime" disabled={!mood} onClick={save}>{t("Save in my diary", "Guardar en mi diario")}</Button><p class="fine">{!state.accounts ? t("The people in your household who use this key can read it.", "Lo pueden leer las personas de tu casa que usan esta llave.") : p.id !== state.me?.person ? t("Whoever manages the family can read it.", "Lo puede leer quien administra la familia.") : state.me.sharing === "household" ? t("Your family can read it, because you share your data.", "Tu familia lo puede leer, porque compartes tus datos.") : t("Only you can read it in the app.", "En la app, solo tú lo puedes leer.")}</p></div>}</dialog>;
}
