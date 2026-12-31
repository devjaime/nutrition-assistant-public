/** Blood tests: read from a PDF or a photo, or typed. Nothing is saved until each value is checked against the paper. */
import { useState } from "preact/hooks";
import { readLabReport } from "../engine/lab-report.ts";
import { LAB_TESTS, type LabTest, type Reading } from "../engine/labs.ts";
import { T } from "../engine/i18n.ts";
import { call, day, failed, me, n, reload, state, t, toast, x } from "./state.ts";
import { Button, Field, Icon, NotReviewed, Note, NumberField, Sheet } from "./ui.tsx";

interface Row { value: number | undefined; line?: string; ok: boolean }
const LEVELS = { clear: () => t("In range", "En rango"), follow_up: () => t("Mention it at a check-up", "Coméntalo en un control"), see_doctor: () => t("Book an appointment", "Pide hora"), see_doctor_soon: () => t("Contact a doctor now", "Contacta pronto a un médico") };
export const Readings = ({ readings }: { readings: Reading[] }) => <ul class="readings">{readings.map((r) => <li class={r.level}><div><b>{x(r.name)}</b><span class="tag">{LEVELS[r.level]()}</span></div><strong>{n(r.value, 1)} <small>{x(r.unit)}</small></strong><p>{x(r.text)}</p><small>{day(r.date, { day: "numeric", month: "long", year: "numeric" })}</small></li>)}</ul>;

export function LabsSheet({ onClose }: { onClose: () => void }) {
  const p = me()!, today = state.household!.today, [step, setStep] = useState<"choose" | "reading" | "review" | "done">("choose"), [progress, setProgress] = useState(0), [fromFile, setFromFile] = useState(false);
  const [rows, setRows] = useState<Partial<Record<LabTest, Row>>>({}), [date, setDate] = useState(""), [other, setOther] = useState<string[]>([]), [readings, setReadings] = useState<Reading[]>([]);
  const open = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 30e6) return toast(T("That file is over 30 MB. Try a photo of the page.", "Ese archivo pesa más de 30 MB. Prueba con una foto de la hoja."), true);
    setStep("reading"); setProgress(0);
    try {
      const { readFile } = await import("./read-file.ts"), r = readLabReport(await readFile(file, setProgress));
      setRows(Object.fromEntries(r.found.map((f) => [f.test, { value: f.value, line: f.line, ok: false }]))); setDate(r.date && r.date <= today ? r.date : ""); setOther(r.otherUnits); setFromFile(true); setStep("review");
    } catch (e) { console.error(e); setStep("choose"); toast(T("We could not read that file. Try a sharper photo, or type the values.", "No pudimos leer ese archivo. Prueba con una foto más nítida, o escribe los valores."), true); }
  };
  const tests = Object.keys(LAB_TESTS) as LabTest[], found = tests.filter((k) => rows[k]?.line), ready = tests.filter((k) => rows[k]?.value !== undefined && rows[k]!.ok), waiting = tests.filter((k) => rows[k]?.value !== undefined && !rows[k]!.ok).length;
  const put = (k: LabTest, r: Partial<Row>) => setRows({ ...rows, [k]: { value: undefined, ok: false, ...rows[k], ...r } });
  const save = async () => { try { const r = await call("POST", `/people/${p.id}/labs`, ready.map((test) => ({ test, value: rows[test]!.value, date, confirmed: true }))); setReadings(r.goals.labs.filter((y: Reading) => ready.includes(y.test))); await reload(); setStep("done"); } catch (e) { failed(e); } };
  const row = (k: LabTest) => { const r = rows[k], d = LAB_TESTS[k]; return <div class={r?.ok ? "lab ok" : "lab"} key={k}>
    <NumberField key={fromFile ? "f" : "h"} label={x(d.name)} unit={x(d.unit)} decimals value={r?.value} onChange={(value) => put(k, { value, ok: !fromFile && value !== undefined })} />
    {r?.line && <p class="line"><Icon name="file" size={16} />{r.line}</p>}
    {fromFile && r?.value !== undefined && <label class="agree"><input type="checkbox" checked={r.ok} onChange={(e) => put(k, { ok: e.currentTarget.checked })} /><span>{t("Matches my report", "Coincide con mi informe")}</span></label>}</div>; };

  return <Sheet title={t(`${p.profile.name}'s blood tests`, `Exámenes de ${p.profile.name}`)} onClose={onClose} foot={step === "review" ? <Button wide disabled={!ready.length || !date || date > today} onClick={save}>{ready.length ? t(`Save ${ready.length} confirmed`, `Guardar ${ready.length} confirmados`) : t("Confirm at least one value", "Confirma al menos un valor")}</Button> : step === "done" ? <Button wide onClick={onClose}>{t("Done", "Listo")}</Button> : undefined}>
    {step === "choose" && <div class="stack enter">
      <label class="pick"><input type="file" accept="application/pdf,image/*" onChange={(e) => open(e.currentTarget.files?.[0])} /><Icon name="file" size={30} /><b>{t("Upload the PDF or a photo", "Subir el PDF o una foto")}</b><small>{t("It is read here, on this device. The file is not sent or saved.", "Se lee aquí, en este equipo. El archivo no se envía ni se guarda.")}</small></label>
      <label class="pick"><input type="file" accept="image/*" capture="environment" onChange={(e) => open(e.currentTarget.files?.[0])} /><Icon name="camera" size={30} /><b>{t("Take a photo", "Tomar una foto")}</b><small>{t("With good light, the whole page and no shadows.", "Con buena luz, la hoja completa y sin sombras.")}</small></label>
      <button type="button" class="pick" onClick={() => { setFromFile(false); setRows({}); setStep("review"); }}><Icon name="pen" size={30} /><b>{t("Type the values", "Escribir los valores")}</b></button></div>}
    {step === "reading" && <div class="scan enter"><div class="page"><i /><i /><i /><i /><i /><i /><span /></div><b>{t("Reading the report", "Leyendo el informe")}</b><div class="bar"><i style={{ width: `${Math.max(6, progress * 100)}%` }} /></div><small>{t("A photo can take up to a minute.", "Una foto puede tardar hasta un minuto.")}</small></div>}
    {step === "review" && <div class="stack enter">
      {fromFile && (found.length ? <Note>{t(`We found ${found.length} values. Compare each one with your report: reading a photo can go wrong.`, `Encontramos ${found.length} valores. Compara cada uno con tu informe: al leer una foto puede haber errores.`)}</Note> : <Note kind="warn">{t("We did not find values we know. You can type them.", "No encontramos valores conocidos. Puedes escribirlos.")}</Note>)}
      {other.length > 0 && <Note kind="warn">{t("These are in other units and were left out: ", "Estos vienen en otras unidades y quedaron fuera: ")}{other.join("; ")}</Note>}
      <Field label={t("Date of the test", "Fecha del examen")}><input type="date" max={today} value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
      {found.map(row)}{found.length > 0 && <h3>{t("Not in the report", "No están en el informe")}</h3>}{tests.filter((k) => !found.includes(k)).map(row)}
      {fromFile && waiting > 0 && <p class="fine">{t(`${waiting} still to confirm. Unconfirmed values are not saved.`, `Faltan ${waiting} por confirmar. Lo que no confirmes no se guarda.`)}</p>}</div>}
    {step === "done" && <div class="stack enter"><p>{t("Saved. This is how the menu reads them:", "Guardado. Así los lee el menú:")}</p><Readings readings={readings} />{me()!.goals.notices.length > 0 && !me()!.goals.hasMenu && me()!.goals.notices.map((q) => <Note kind="warn">{x(q)}</Note>)}<Note>{t("This guides meals. It is not a diagnosis.", "Esto orienta la comida. No es un diagnóstico.")}</Note><NotReviewed /></div>}
  </Sheet>;
}
