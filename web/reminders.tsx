/** Rulo in the app: the card on Today, and the sheet to choose the reminders. */
import { useRef, useState } from "preact/hooks";
import { T, type Text } from "../engine/i18n.ts";
import { DEFAULTS, isMeal, mealLine, REMINDERS, TIMES, type Choices, type Reminder } from "../engine/reminders.ts";
import type { Meal } from "../engine/types.ts";
import { canEdit, failed, me, set, state, t, toast, x } from "./state.ts";
import { Button, calm, Choice, Icon, Note, Sheet } from "./ui.tsx";
import { Rulo, type Pose } from "./mascot.tsx";
import { pushState, saved, test, turnOff, turnOn } from "./push.ts";

const NAMES: Record<Reminder, () => string> = {
  breakfast: () => t("Breakfast", "Desayuno"), lunch: () => t("Lunch", "Almuerzo"), snack: () => t("Snack", "Colación"), dinner: () => t("Dinner", "Cena"),
  shopping: () => t("Go shopping", "Ir a comprar"), menu: () => t("The menu is ending", "Se acaba el menú"), pause: () => t("One-minute pause", "Pausa de un minuto"),
};
const DAYS = () => Array.from({ length: 7 }, (_, i) => ({ value: (i + 1) % 7, label: new Intl.DateTimeFormat(state.lang === "en" ? "en-US" : "es-CL", { weekday: "long", timeZone: "UTC" }).format(Date.UTC(2027, 0, 4 + i)) }));
const Switch = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => <button type="button" class="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>;
export const reminderStatus = () => { const s = saved(), p = state.household?.people.find((y) => y.id === s?.person); return pushState() === "on" && p ? t(`On, for ${p.profile.name}`, `Activados, para ${p.profile.name}`) : t("Off on this phone", "Apagados en este teléfono"); };

export function RemindersSheet({ onClose }: { onClose: () => void }) {
  const before = saved(), people = state.household!.people.filter(canEdit), [person, setPerson] = useState(people.find((p) => p.id === before?.person)?.id ?? people.find((p) => p.id === me()!.id)?.id ?? people[0]?.id ?? ""), [c, setC] = useState<Choices>(before?.choices ?? DEFAULTS), [at, setAt] = useState(pushState());
  const hasMenu = !!people.find((p) => p.id === person)?.goals.hasMenu, shown = REMINDERS.filter((k) => hasMenu || k === "shopping" || k === "pause"), on = at === "on", usable = on || at === "off";
  const save = async () => {
    try {
      if (!(await turnOn({ person, choices: { ...c, on: c.on.filter((k) => shown.includes(k)) } }))) { setAt(pushState()); return toast(T("Your phone did not allow notifications.", "Tu teléfono no permitió los avisos."), true); }
      set({}); toast(on ? T("Saved.", "Guardado.") : T("Done. Rulo will let you know.", "Listo. Rulo te avisa.")); setAt("on"); if (on) onClose();
    } catch (e) { failed(e); }
  };
  const off = async () => { try { await turnOff(); set({}); toast(T("Notifications are off on this phone.", "Avisos apagados en este teléfono.")); onClose(); } catch (e) { failed(e); } };
  const tryIt = async () => { try { await test(); toast(T("Sent. It takes a few seconds.", "Enviado. Tarda unos segundos.")); } catch (e) { failed(e); } };
  return <Sheet title={t("Rulo's reminders", "Avisos de Rulo")} onClose={onClose} foot={usable ? <Button wide disabled={!person || !c.on.some((k) => shown.includes(k))} icon="bell" onClick={save}>{on ? t("Save changes", "Guardar cambios") : t("Turn on on this phone", "Activar en este teléfono")}</Button> : undefined}><div class="stack">
    <div class="rulo-says"><Rulo pose={on ? "proud" : "hi"} size={104} /><p class="says">{on ? t("I am on it. Change whatever you like.", "Yo me encargo. Cambia lo que quieras.") : t("Hi, I am Rulo. I can let you know when it is time to eat or go shopping.", "Hola, soy Rulo. Puedo avisarte cuando toque comer o ir a comprar.")}</p></div>
    {at === "install" && <Note><b>{t("On iPhone, install the app first", "En iPhone, primero instala la app")}</b><ol class="how">{!state.accounts && <li>{t("Copy your family's key, in Family, “Use it on another phone”.", "Copia la llave de tu familia, en Familia, “Usarla en otro teléfono”.")}</li>}<li>{t("In Safari, tap Share and then “Add to Home Screen”.", "En Safari, toca Compartir y luego “Agregar a inicio”.")}</li><li>{state.accounts ? t("Open it from the new icon, sign in and come back here.", "Ábrela desde el ícono nuevo, entra con tu cuenta y vuelve aquí.") : t("Open it from the new icon, enter with the key and come back here.", "Ábrela desde el ícono nuevo, entra con la llave y vuelve aquí.")}</li></ol></Note>}
    {at === "denied" && <Note kind="warn">{t("Notifications are blocked for this app. Allow them in the phone's or browser's settings and come back.", "Los avisos están bloqueados para esta app. Permítelos en los ajustes del teléfono o del navegador y vuelve.")}</Note>}
    {(at === "unsupported" || at === "insecure") && <Note kind="warn">{at === "insecure" ? t("Notifications need the app's secure address, the one that starts with https.", "Los avisos necesitan la dirección segura de la app, la que empieza con https.") : t("This browser cannot show notifications. Try Chrome on Android, or Safari on iPhone.", "Este navegador no puede mostrar avisos. Prueba Chrome en Android o Safari en iPhone.")}</Note>}
    {usable && <>
      {people.length > 1 && <div class="field"><span>{t("This phone is used by", "Este teléfono lo usa")}</span><Choice stacked={people.length > 3} label={t("Person", "Persona")} value={person} onChange={setPerson} options={people.map((p) => ({ value: p.id, label: p.profile.name }))} /></div>}
      <ul class="reminders">{shown.map((k) => { const yes = c.on.includes(k); return <li class={yes ? "on" : ""}><Switch on={yes} label={NAMES[k]()} onChange={(v) => setC({ ...c, on: v ? [...c.on, k] : c.on.filter((o) => o !== k) })} /><b>{NAMES[k]()}</b>
        <span>{k === "shopping" && <select aria-label={t("Shopping day", "Día de compras")} disabled={!yes} value={c.shoppingDay} onChange={(e) => setC({ ...c, shoppingDay: +e.currentTarget.value })}>{DAYS().map((d) => <option value={d.value}>{d.label}</option>)}</select>}<select aria-label={t(`Time: ${NAMES[k]()}`, `Hora: ${NAMES[k]()}`)} disabled={!yes} value={c.times[k]} onChange={(e) => setC({ ...c, times: { ...c.times, [k]: e.currentTarget.value } })}>{TIMES.map((h) => <option value={h}>{h}</option>)}</select></span></li>; })}</ul>
      {shown.some(isMeal) && <label class="agree"><input type="checkbox" checked={c.showDish} onChange={(e) => setC({ ...c, showDish: e.currentTarget.checked })} /><span>{t("Write the name of the dish in the notification", "Escribir el nombre del plato en el aviso")}</span></label>}
      <p class="fine">{t("They can arrive up to 15 minutes late, so do not use them for medication. A meal you already ticked is not announced. They never show names, health data or weight. Hours are those of mainland Chile.", "Pueden llegar hasta 15 minutos tarde, así que no los uses para remedios. No se avisa una comida que ya marcaste. Nunca muestran nombres, datos de salud ni peso. Las horas son las de Chile continental.")}</p>
      {on && <div class="pair"><Button kind="soft" onClick={tryIt}>{t("Send a test", "Enviar una prueba")}</Button><Button kind="plain" onClick={off}>{t("Turn off", "Apagar")}</Button></div>}</>}
  </div></Sheet>;
}

const TAPS: Text[] = [T("That tickles.", "Me haces cosquillas."), T("My tail has a bit of night sky in it.", "En la cola llevo un pedacito de noche."), T("If you have the lemon, I have the lettuce.", "Si tú pones el limón, yo pongo la lechuga."), T("I only look like a raccoon. I am a cat.", "Solo parezco mapache. Soy gato.")];
/** `next` is the meal to come, if any is left today. */
export function RuloCard({ next }: { next?: Meal }) {
  const [open, setOpen] = useState(false), [taps, setTaps] = useState(0), box = useRef<HTMLSpanElement>(null), p = me()!, resting = state.rewards?.person === p.id && state.rewards.data.resting;
  const [pose, line]: [Pose, Text] = resting ? ["rest", T("Slowly today. I will stay here with you.", "Hoy vamos lento. Me quedo aquí contigo.")] : next ? ["eat", mealLine(next, state.household!.today)] : ["proud", T("All done for today. Time to curl up.", "Listo por hoy. A enroscarse un rato.")];
  const hop = () => { setTaps(taps + 1); const e = box.current; if (e && !calm()) { e.classList.remove("rulo-hop"); void e.offsetWidth; e.classList.add("rulo-hop"); } };
  const ask = ["off", "install"].includes(pushState());
  return <section class="rulo-says card" aria-label="Rulo"><button type="button" class="pet" aria-label={t("Pet Rulo", "Hacerle cariño a Rulo")} onClick={hop}><span ref={box}><Rulo pose={taps && !resting ? "hi" : pose} size={92} /></span></button>
    <div class="says"><p key={taps} aria-live="polite">{x(taps ? TAPS[(taps - 1) % TAPS.length] : line)}</p>{ask && <button type="button" class="mini" onClick={() => setOpen(true)}><Icon name={"bell"} size={18} />{t("Remind me", "Avísame")}</button>}</div>{open && <RemindersSheet onClose={() => setOpen(false)} />}</section>;
}
