/** The questions about one person. The same steps are used to add someone and to change one thing later. */
import { useEffect, useMemo, useState } from "preact/hooks";
import { ALLERGEN_NAMES, CONDITIONS, type Condition } from "../engine/conditions.ts";
import type { Activity, Diet, Taste } from "../engine/goals.ts";
import { canLowerSugar } from "../engine/medications.ts";
import { PrivacyPoints } from "./account.tsx";
import { call, failed, me, state, t, x, type FoodName, type Profile } from "./state.ts";
import { Button, Chips, Choice, Field, Icon, Note, NumberField, Sheet } from "./ui.tsx";

export type Draft = Partial<Profile>;
interface StepProps { value: Draft; onChange: (v: Draft) => void }
const set = ({ value, onChange }: StepProps) => (v: Draft) => onChange({ ...value, ...v });
const adult = (d: Draft) => (d.age ?? 30) >= 18;

/** Words the person types one by one: favorites, medications. */
function Words({ label, hint, value, onChange, examples, min }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void; examples: string[]; min: number }) {
  const [text, setText] = useState(""), add = (w: string) => { const s = w.trim(); if (s.length >= min && !value.some((v) => v.toLowerCase() === s.toLowerCase())) onChange([...value, s]); setText(""); };
  return <div class="field"><span>{label}</span>
    {value.length > 0 && <div class="chips">{value.map((w) => <button type="button" class="chip on" onClick={() => onChange(value.filter((v) => v !== w))} aria-label={t(`Remove ${w}`, `Quitar ${w}`)}>{w}<Icon name="close" size={14} /></button>)}</div>}
    <form class="add" onSubmit={(e) => { e.preventDefault(); add(text); }}><input value={text} maxLength={40} aria-label={label} onInput={(e) => setText(e.currentTarget.value)} onBlur={() => text && add(text)} placeholder={examples[0]} /><button class="round" aria-label={t("Add", "Agregar")}><Icon name="plus" size={20} /></button></form>
    <div class="chips small">{examples.filter((e) => !value.includes(e)).slice(0, 7).map((e) => <button type="button" class="chip" onClick={() => add(e)}>+ {e}</button>)}</div>
    {hint && <small>{hint}</small>}</div>;
}

export function Basics(p: StepProps) {
  const { value: v } = p, put = set(p);
  return <>
    <Field label={t("Name", "Nombre")}><input value={v.name ?? ""} maxLength={40} autocomplete="off" onInput={(e) => put({ name: e.currentTarget.value })} /></Field>
    <div class="two"><NumberField label={t("Age", "Edad")} unit={t("years", "años")} value={v.age} onChange={(age) => put({ age })} />
      <div class="field"><span>{t("Sex", "Sexo")}</span><Choice label={t("Sex", "Sexo")} value={v.sex} onChange={(sex) => put({ sex })} options={[{ value: "female", label: t("Female", "Mujer") }, { value: "male", label: t("Male", "Hombre") }]} /></div></div>
    <div class="two"><NumberField label={t("Weight", "Peso")} unit="kg" decimals value={v.weightKg} onChange={(weightKg) => put({ weightKg })} /><NumberField label={t("Height", "Estatura")} unit="cm" placeholder="165" value={v.heightCm} onChange={(heightCm) => put({ heightCm })} /></div>
    <p class="fine">{t("Weigh in the morning, before breakfast and without shoes. The formula for energy needs the sex assigned at birth.", "Pésate en la mañana, antes del desayuno y sin zapatos. La fórmula de energía usa el sexo asignado al nacer.")}</p>
  </>;
}
export function Moving(p: StepProps) {
  const { value: v } = p, put = set(p);
  const objective = v.noDiet ? "none" : v.objective ?? (v.targetWeightKg === undefined ? "maintain" : v.targetWeightKg < v.weightKg! ? "lose" : "gain");
  return <>
    <div class="field"><span>{t("On a normal week", "En una semana normal")}</span><Choice stacked label={t("Activity", "Actividad")} value={v.activity} onChange={(activity: Activity) => put({ activity })} options={[
      { value: "low", label: t("Moves little", "Se mueve poco"), hint: t("Sits most of the day, walks a little", "Pasa sentado gran parte del día, camina poco") }, { value: "moderate", label: t("Moves something", "Se mueve algo"), hint: t("On their feet, or exercises 3 to 4 times", "Está de pie, o hace ejercicio 3 a 4 veces") }, { value: "high", label: t("Moves a lot", "Se mueve mucho"), hint: t("Physical work, or exercises almost every day", "Trabajo físico, o ejercicio casi todos los días") }]} /></div>
    {adult(v) ? <><div class="field"><span>{t("What they want", "Qué quiere")}</span><Choice stacked label={t("Objective", "Objetivo")} value={objective} onChange={(o: string) => put({ noDiet: o === "none" ? true : undefined, objective: o === "none" ? undefined : (o as Draft["objective"]), targetWeightKg: o === objective ? v.targetWeightKg : undefined })} options={[
      { value: "maintain", label: t("Eat better", "Comer mejor"), hint: t("And stay at the same weight", "Y mantener el peso") }, { value: "lose", label: t("Lose weight, slowly", "Bajar de peso, de a poco") }, { value: "gain", label: t("Gain weight", "Subir de peso") }, { value: "none", label: t("No diet", "Sin dieta"), hint: t("Eats as usual. Still counts in the shopping", "Come común. Igual cuenta en las compras") }]} /></div>
      {(objective === "lose" || objective === "gain") && <NumberField key={objective} label={t("Target weight, if they have one", "Peso objetivo, si tiene")} unit="kg" decimals value={v.targetWeightKg} onChange={(targetWeightKg) => put({ targetWeightKg })} />}</>
      : <><Note>{t("Under 18 there are no weight goals: the menu covers what they need to grow.", "En menores de 18 no hay metas de peso: el menú cubre lo que necesitan para crecer.")}</Note><Choice stacked label={t("Diet", "Dieta")} value={!!v.noDiet} onChange={(noDiet) => put({ noDiet: noDiet || undefined })} options={[{ value: false, label: t("Balanced menu", "Menú equilibrado") }, { value: true, label: t("Eats as usual", "Come común") }]} /></>}
  </>;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export function Health(p: StepProps) {
  const { value: v } = p, put = set(p), sugar = v.conditions?.includes("diabetes"), low = canLowerSugar(v.medications, v.usesHypoglycemics), g = v.professionalGoals;
  const professional = v.conditions?.some((c) => (CONDITIONS[c] as { professional?: boolean; withoutMenu?: unknown }).professional && !(CONDITIONS[c] as { withoutMenu?: unknown }).withoutMenu) || (sugar && low);
  const no = v.conditions?.map((c) => (CONDITIONS[c] as { withoutMenu?: { en: string; es: string } }).withoutMenu).find(Boolean), putGoals = (y: Partial<NonNullable<Draft["professionalGoals"]>>) => { const z = { ...g, ...y }; put({ professionalGoals: Object.values(z).some((q) => q !== undefined) ? (z as NonNullable<Draft["professionalGoals"]>) : undefined }); };
  return <>
    <div class="field"><span>{t("Has any of these? Tap all that apply", "¿Tiene algo de esto? Toca todo lo que corresponda")}</span><Chips label={t("Conditions", "Condiciones")} value={v.conditions ?? []} onChange={(conditions) => put({ conditions })} options={(Object.keys(CONDITIONS) as Condition[]).map((c) => ({ value: c, label: cap(x(CONDITIONS[c].name)) }))} /></div>
    <Words label={t("Medication they take", "Remedios que toma")} min={3} value={v.medications ?? []} onChange={(medications) => put({ medications })} examples={[t("metformin", "metformina"), t("insulin", "insulina"), t("losartan", "losartán")]} hint={t("Used for food advice. The app does not check interactions between medicines.", "Sirve para dar consejos de comida. La app no revisa interacciones entre remedios.")} />
    {sugar && <div class="field"><span>{t("Insulin, or pills that can lower blood sugar too much?", "¿Usa insulina o pastillas que pueden bajar mucho el azúcar?")}</span><Choice label={t("Insulin or similar", "Insulina o similar")} value={low === undefined ? "?" : low ? "yes" : "no"} onChange={(a) => put({ usesHypoglycemics: a === "?" ? undefined : a === "yes" })} options={[{ value: "yes", label: t("Yes", "Sí") }, { value: "no", label: "No" }, { value: "?", label: t("Not sure", "No sé") }]} />
      {low === undefined && <Note kind="warn">{t("Ask their doctor. Until we know, no menu is built for them.", "Pregunta a su médico. Mientras no se sepa, no armamos su menú.")}</Note>}</div>}
    {no ? <Note kind="warn">{x(no)}</Note> : professional && <><Note kind="warn">{t("This menu needs the goals set by their nutritionist or doctor. You can add them now or later.", "Este menú necesita las metas que indicó su nutricionista o médico. Puedes ingresarlas ahora o después.")}</Note>
      <div class="two"><NumberField label={t("Calories a day", "Calorías al día")} unit="kcal" value={g?.kcal} onChange={(kcal) => putGoals({ kcal: kcal as number })} /><NumberField label={t("Protein a day", "Proteínas al día")} unit="g" value={g?.proteinG} onChange={(proteinG) => putGoals({ proteinG })} /></div>
      {sugar && <div class="field"><span>{t("Carbohydrates per meal", "Carbohidratos por comida")}</span><div class="two">{(["breakfast", "lunch", "dinner", "snack"] as const).map((m) => <NumberField label={{ breakfast: t("Breakfast", "Desayuno"), lunch: t("Lunch", "Almuerzo"), dinner: t("Dinner", "Cena"), snack: t("Snack", "Colación") }[m]} unit="g" value={g?.carbsPerMealG?.[m]} onChange={(q) => putGoals({ carbsPerMealG: { ...g?.carbsPerMealG, [m]: q } })} />)}</div></div>}</>}
  </>;
}
let foods: FoodName[] | null = null;
export async function allFoods(): Promise<FoodName[]> { return (foods ??= await call<FoodName[]>("GET", "/foods")); }
export function useFoods() { const [l, setL] = useState(foods ?? []); useEffect(() => { allFoods().then(setL, failed); }, []); return l; }
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function FoodSearch({ onPick, except = [], label }: { onPick: (f: FoodName) => void; except?: string[]; label: string }) {
  const all = useFoods(), [q, setQ] = useState(""), found = useMemo(() => (q.trim() ? all.filter((f) => !except.includes(f.id) && (plain(f.name.es).includes(plain(q.trim())) || plain(f.name.en).includes(plain(q.trim())))).slice(0, 8) : []), [q, all, except]);
  return <Field label={label}><input value={q} type="search" placeholder={t("Type a food", "Escribe un alimento")} onInput={(e) => setQ(e.currentTarget.value)} />{q.trim() && <div class="chips">{found.length ? found.map((f) => <button type="button" class="chip" onClick={() => { onPick(f); setQ(""); }}>{x(f.name)}</button>) : <small>{t("That food is not on the list.", "Ese alimento no está en la lista.")}</small>}</div>}</Field>;
}
export function Eating(p: StepProps) {
  const { value: v } = p, put = set(p), all = useFoods(), avoid = v.avoid ?? [];
  return <>
    <div class="field"><span>{t("Diet", "Alimentación")}</span><Choice label={t("Diet", "Alimentación")} value={v.diet ?? "omnivore"} onChange={(diet: Diet) => put({ diet })} options={[{ value: "omnivore", label: t("Everything", "De todo") }, { value: "vegetarian", label: t("Vegetarian", "Vegetariana") }, { value: "vegan", label: t("Vegan", "Vegana") }]} /></div>
    <div class="field"><span>{t("Allergies", "Alergias")}</span><Chips label={t("Allergies", "Alergias")} value={v.allergies ?? []} onChange={(allergies) => put({ allergies })} options={Object.keys(ALLERGEN_NAMES).filter((a) => a !== "lactose").map((a) => ({ value: a, label: cap(x(ALLERGEN_NAMES[a])) }))} />{!!v.allergies?.length && <Note kind="warn">{t("Always check the label and the traces of each product.", "Revisa siempre la etiqueta y las trazas de cada producto.")}</Note>}</div>
    <div class="field"><span>{t("Foods they do not eat", "Alimentos que no come")}</span>{avoid.length > 0 && <div class="chips">{avoid.map((id) => { const f = all.find((y) => y.id === id); return <button type="button" class="chip on" onClick={() => put({ avoid: avoid.filter((y) => y !== id) })}>{f ? x(f.name) : id}<Icon name="close" size={14} /></button>; })}</div>}</div>
    <FoodSearch label={t("Add a food to leave out", "Agregar un alimento para dejar fuera")} except={avoid} onPick={(f) => put({ avoid: [...avoid, f.id] })} />
  </>;
}
export function Tastes(p: StepProps) {
  const { value: v } = p, put = set(p), names: Record<Taste, string> = { vegetables: t("Vegetables", "Verduras"), meats: t("Meat", "Carnes"), fat: t("Rich food", "Lo contundente"), desserts: t("Desserts", "Postres"), sweet: t("Sweet", "Dulce"), savory: t("Savory", "Salado") };
  return <>
    <div class="field"><span>{t("What they like most", "Lo que más le gusta")}</span><Chips label={t("Tastes", "Gustos")} value={v.tastes ?? []} onChange={(tastes) => put({ tastes })} options={(Object.keys(names) as Taste[]).map((k) => ({ value: k, label: names[k] }))} /></div>
    <Words label={t("Favorite foods and dishes", "Comidas y platos favoritos")} min={2} value={v.favorites ?? []} onChange={(favorites) => put({ favorites })} hint={t("In your own words. The menu brings them in when they fit the diet and the budget.", "Con tus palabras. El menú los incluye cuando calzan con la dieta y el presupuesto.")}
      examples={state.lang === "en" ? ["roast chicken", "french fries", "salad", "sushi", "fruit", "pasta", "avocado"] : ["pollo asado", "papas fritas", "ensalada", "sushi", "fruta", "tallarines", "palta"]} />
  </>;
}
export interface ConsentDraft { grantedBy: string; isGuardian: boolean }
export function Consent({ draft, value, onChange }: { draft: Draft; value: ConsentDraft; onChange: (v: ConsentDraft) => void }) {
  const child = (draft.age ?? 30) < 16;
  return <>
    <div class="paper"><p>{t(`The assistant will keep ${draft.name}'s age, weight, health conditions and what they log, to build the menu and the shopping list.`, `El asistente va a guardar la edad, el peso, las condiciones de salud y lo que registre ${draft.name}, para armar el menú y las compras.`)}</p>
      {state.accounts ? <PrivacyPoints who={child ? t("Whoever manages the family sees it.", "Los ve quien administra la familia.") : t(`Whoever manages the family sees it, until ${draft.name} has an account of their own and decides.`, `Los ve quien administra la familia, hasta que ${draft.name} tenga su propia cuenta y decida.`)} /> : <ul><li>{t("It stays in this household's own database.", "Queda en la base de datos de esta familia.")}</li><li>{t("The rest of the household can see it.", "El resto de la familia lo puede ver.")}</li><li>{t("You can delete it whenever you want, and it is really deleted.", "Puedes borrarlo cuando quieras, y se borra de verdad.")}</li></ul>}</div>
    <Field label={child ? t("Name of the parent or guardian who agrees", "Nombre de la madre, el padre o tutor que autoriza") : t("Name of who agrees", "Nombre de quien autoriza")} hint={child ? undefined : t(`It has to be ${draft.name}, or someone they asked.`, `Tiene que ser ${draft.name}, o alguien a quien se lo pidió.`)}><input value={value.grantedBy} maxLength={60} onInput={(e) => onChange({ ...value, grantedBy: e.currentTarget.value })} /></Field>
    <label class="agree"><input type="checkbox" checked={value.isGuardian} onChange={(e) => onChange({ ...value, isGuardian: e.currentTarget.checked })} /><span>{child ? t("I am their parent or guardian and I authorize the use of their data.", "Soy su madre, padre o tutor y autorizo el uso de sus datos.") : t("I authorize the use of this health data for the menu.", "Autorizo el uso de estos datos de salud para el menú.")}</span></label>
  </>;
}

export const SECTIONS = [
  { id: "basics", title: () => t("About them", "Datos básicos"), ask: (d: Draft) => (d.name ? t(`This is ${d.name}`, `Datos de ${d.name}`) : t("Who is it?", "¿Quién es?")), view: Basics, ok: (d: Draft) => !!(d.name?.trim() && d.age && d.sex && d.weightKg && d.heightCm) },
  { id: "moving", title: () => t("Activity and goal", "Movimiento y meta"), ask: (d: Draft) => t(`How does ${d.name} live?`, `¿Cómo vive ${d.name}?`), view: Moving, ok: (d: Draft) => !!d.activity },
  { id: "health", title: () => t("Health", "Salud"), ask: (d: Draft) => t(`${d.name}'s health`, `La salud de ${d.name}`), view: Health, ok: () => true },
  { id: "eating", title: () => t("Diet and allergies", "Alimentación y alergias"), ask: (d: Draft) => t(`What can ${d.name} not eat?`, `¿Qué no puede comer ${d.name}?`), view: Eating, ok: () => true },
  { id: "tastes", title: () => t("Tastes", "Gustos"), ask: (d: Draft) => t(`What does ${d.name} enjoy?`, `¿Qué disfruta ${d.name}?`), view: Tastes, ok: () => true },
];
/** Only what has a value: the API rejects empty fields. */
export function clean(d: Draft): Draft {
  const goals = d.professionalGoals?.kcal ? { ...d.professionalGoals } : undefined;
  if (goals?.carbsPerMealG) { goals.carbsPerMealG = Object.fromEntries(Object.entries(goals.carbsPerMealG).filter(([, v]) => v !== undefined)); if (!Object.keys(goals.carbsPerMealG).length) delete goals.carbsPerMealG; }
  if (goals && goals.proteinG === undefined) delete goals.proteinG;
  return Object.fromEntries(Object.entries({ ...d, name: d.name?.trim(), professionalGoals: goals }).filter(([, v]) => v !== undefined));
}
export function EditSection({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const p = me()!, s = SECTIONS.find((y) => y.id === id)!, start: Draft = { ...p.profile, weightKg: p.weightKg }, [draft, setDraft] = useState(start), View = s.view;
  const save = async () => {
    // A field that was emptied goes as null or as an empty list. The weight goes only if it changed: it counts as a weigh-in.
    const now = clean(draft) as Record<string, unknown>, before = start as Record<string, unknown>, change: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(now), ...Object.keys(before)])) if (JSON.stringify(now[k]) !== JSON.stringify(before[k])) change[k] = now[k] ?? (k === "noDiet" ? false : null);
    if (Object.keys(change).length) try { await call("PATCH", `/people/${p.id}`, change); } catch (e) { return failed(e); }
    await onSaved(); onClose();
  };
  return <Sheet title={s.title()} onClose={onClose} foot={<Button wide disabled={!s.ok(draft)} onClick={save}>{t("Save", "Guardar")}</Button>}><View value={draft} onChange={setDraft} /></Sheet>;
}
