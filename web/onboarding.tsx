/** From nothing to the first menu: the household, its budget, each person and the plan. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { call, canEdit, clp, Failure, failed, manages, reload, set, state, t, toast, x, type HouseholdSettings } from "./state.ts";
import { T } from "../engine/i18n.ts";
import type { Plan } from "../engine/plan.ts";
import { Plate, type PlateFood } from "./plate.tsx";
import { clean, Consent, SECTIONS, type ConsentDraft, type Draft } from "./person.tsx";
import { SignIn, SignUpAccount } from "./account.tsx";
import { LabsSheet } from "./labs.tsx";
import { limits, maxPeople, PlansSheet } from "./plans.tsx";
import { Avatar, Button, celebrate, Choice, Chips, Count, Field, Icon, LangSwitch, MoneyField, NotReviewed, Note, Sheet, Stepper } from "./ui.tsx";

const SHOW: { id: string; name: string; foods: PlateFood[] }[] = [
  { id: "salmon_rice", name: "Salmon", foods: [{ food: "salmon", grams: 130 }, { food: "rice", grams: 60 }, { food: "green_bean", grams: 120 }, { food: "lemon", grams: 20 }] },
  { id: "stewed_lentils", name: "Stewed lentils", foods: [{ food: "lentils", grams: 70 }, { food: "rice", grams: 30 }, { food: "squash", grams: 80 }, { food: "carrot", grams: 40 }, { food: "tomato", grams: 80 }] },
  { id: "chicken_fries", name: "Roast chicken with fries", foods: [{ food: "chicken_thigh", grams: 150 }, { food: "potato", grams: 200 }, { food: "lettuce", grams: 60 }, { food: "lemon", grams: 20 }] },
  { id: "yogurt_oats", name: "Yogurt", foods: [{ food: "yogurt", grams: 200 }, { food: "strawberry", grams: 100 }, { food: "oats", grams: 30 }, { food: "walnut", grams: 10 }] },
  { id: "completo", name: "Completo", foods: [{ food: "hot_dog_bun", grams: 60 }, { food: "frankfurter", grams: 50 }] },
];
export function Rotating({ every = 2600 }: { every?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => { const k = setInterval(() => setI((v) => (v + 1) % SHOW.length), every); return () => clearInterval(k); }, []);
  return <div class="rotating" key={i}><Plate {...SHOW[i]} /></div>;
}

export function Frame({ step, of, title, lead, children, foot, onBack }: { step: number; of: number; title: string; lead?: string; children: ComponentChildren; foot: ComponentChildren; onBack?: () => void }) {
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => { scrollTo(0, 0); top.current?.focus({ preventScroll: true }); }, [step, of]); // not the title: it changes while the name is being typed
  return <main class="flow"><header>{onBack ? <button type="button" class="round" aria-label={t("Back", "Volver")} onClick={onBack}><Icon name="back" /></button> : <i />}<div class="bar" role="progressbar" aria-label={t("Progress", "Avance")} aria-valuenow={step} aria-valuemin={0} aria-valuemax={of}><i style={{ width: `${(step / of) * 100}%` }} /></div></header>
    <section class="step enter" key={`${step}-${of}`}><h1 ref={top} tabIndex={-1}>{title}</h1>{lead && <p class="lead">{lead}</p>}{children}</section><footer>{foot}</footer></main>;
}

function Welcome({ onStart }: { onStart: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const enter = async () => { try { await call("GET", "/household", undefined, key!.trim()); set({ key: key!.trim(), ready: false }); await reload(); } catch (e) { failed(e); } };
  return <main class="welcome"><div class="awning" /><LangSwitch onChange={(lang) => set({ lang })} /><Rotating />
    <h1>{t("What do we eat today?", "¿Qué comemos hoy?")}</h1><p class="lead">{t("A menu for each person in your home, with one shopping list that fits your budget.", "Un menú para cada persona de tu casa, con una sola lista de compras que cabe en tu presupuesto.")}</p>
    <div class="stack"><Button wide onClick={onStart}>{t("Start with my family", "Partir con mi familia")}</Button><Button wide kind="plain" onClick={() => setKey("")}>{t("I already have a key", "Ya tengo una llave")}</Button></div><NotReviewed />
    {key !== null && <Sheet title={t("Enter with your key", "Entrar con tu llave")} onClose={() => setKey(null)} foot={<Button wide disabled={key.trim().length < 20} onClick={enter}>{t("Enter", "Entrar")}</Button>}><Field label={t("Your family's key", "Llave de tu familia")} hint={t("It was given when the family was created. An administrator can issue a new one.", "Se entregó al crear la familia. Quien administra puede dar una nueva.")}><input value={key} autocomplete="off" autocapitalize="off" spellcheck={false} onInput={(e) => setKey(e.currentTarget.value)} /></Field></Sheet>}</main>;
}

const RANGE = [80, 1500];
export function BudgetFields({ value, onChange }: { value: HouseholdSettings; onChange: (v: HouseholdSettings) => void }) {
  return <><MoneyField label={t("Food budget per month", "Presupuesto de comida al mes")} value={value.monthlyBudget || undefined} onChange={(v) => onChange({ ...value, monthlyBudget: v ?? 0 })} />
    <input type="range" class="range" aria-label={t("Budget", "Presupuesto")} min={RANGE[0]} max={RANGE[1]} step={10} value={value.monthlyBudget / 1000} style={{ "--p": `${Math.min(100, Math.max(0, ((value.monthlyBudget / 1000 - RANGE[0]) / (RANGE[1] - RANGE[0])) * 100))}%` } as any} onInput={(e) => onChange({ ...value, monthlyBudget: +e.currentTarget.value * 1000 })} />
    <p class="fine">{t("For the whole household: supermarket, ready meals and delivery. Roughly, one adult needs from $155,000.", "Para toda la casa: supermercado, comida lista y pedidos. Como referencia, un adulto necesita desde $155.000.")}</p></>;
}
export function KitchenFields({ value, onChange }: { value: HouseholdSettings; onChange: (v: HouseholdSettings) => void }) {
  const stores = value.stores ?? ["jumbo", "santaisabel", "lider"];
  const one = limits()?.stores === 1, names = [{ value: "santaisabel", label: "Santa Isabel" }, { value: "jumbo", label: "Jumbo" }, { value: "lider", label: "Lider" }];
  return <><div class="field"><span>{t("Where you shop", "Dónde compras")}</span>{one ? <><Choice label={t("Store", "Supermercado")} value={stores.length === 1 ? stores[0] : ""} onChange={(s) => onChange({ ...value, stores: [s] })} options={names} /><small>{t("The free plan uses one supermarket. The Family plan combines them all.", "El plan gratis usa un supermercado. El plan Familia los combina todos.")}</small></> : <Chips label={t("Stores", "Supermercados")} value={stores} onChange={(s) => onChange({ ...value, stores: s })} options={names} />}{stores.includes("lider") && <small>{t("Lider does not allow collecting its prices. Add them from your receipts, in Shopping.", "Lider no permite recolectar sus precios. Agrégalos desde tus boletas, en Compras.")}</small>}</div>
    <div class="field"><span>{t("How you cook", "Cómo cocinan")}</span><Choice stacked label={t("Cooking", "Cocina")} value={value.cooking ?? "flexible"} onChange={(cooking) => onChange({ ...value, cooking })} options={[{ value: "shared", label: t("One pot for everyone", "Una olla para todos"), hint: t("Same dish, different portions", "El mismo plato, distintas porciones") }, { value: "flexible", label: t("Shared when possible", "Compartido cuando se puede"), hint: t("A different dish only when it helps", "Otro plato solo cuando conviene") }, { value: "individual", label: t("Each one their own", "Cada uno lo suyo") }]} /></div>
    <Stepper label={t("Ready meals bought per week", "Comidas listas compradas por semana")} value={value.readyMealsPerWeek ?? 0} onChange={(readyMealsPerWeek) => onChange({ ...value, readyMealsPerWeek })} /><Stepper label={t("Delivery orders per week", "Pedidos a domicilio por semana")} value={value.ordersPerWeek ?? 0} onChange={(ordersPerWeek) => onChange({ ...value, ordersPerWeek })} />
    {!!value.ordersPerWeek && !value.restaurantDishes?.length && <Note>{t("Add the dishes you usually order, with their price, in Family. They go into the menu and the budget.", "Agrega en Familia los platos que sueles pedir, con su precio. Entran al menú y al presupuesto.")}</Note>}</>;
}

/** Adds one person, from the questions to the consent. */
export function PersonFlow({ onDone, onCancel }: { onDone: (id: string) => void; onCancel?: () => void }) {
  const [i, setI] = useState(0), [draft, setDraft] = useState<Draft>({}), [consent, setConsent] = useState<ConsentDraft>({ grantedBy: "", isGuardian: false }), of = SECTIONS.length + 1, last = i === SECTIONS.length;
  const save = async () => { try { const r = await call("POST", "/people", { profile: clean(draft), consent: { grantedBy: consent.grantedBy.trim(), isGuardian: (draft.age ?? 30) < 16 && consent.isGuardian } }); await reload(); set({ person: r.id }); onDone(r.id); } catch (e) { failed(e); } };
  const s = SECTIONS[i], View = s?.view, back = i ? () => setI(i - 1) : onCancel;
  const taken = state.household!.people.some((p) => p.profile.name.toLowerCase() === draft.name?.trim().toLowerCase());
  const next = () => { const d = draft; // impossible values are caught here, not at the end
    if (i === 0) { if (taken) return toast(T("There is already someone with that name.", "Ya hay alguien con ese nombre."), true); if (d.age! < 2 || d.age! > 110) return toast(T("The assistant works from age 2 to 110.", "El asistente sirve desde los 2 hasta los 110 años."), true); if (d.heightCm! < 70 || d.heightCm! > 230) return toast(T("Check the height. It goes in centimeters, for example 165.", "Revisa la estatura. Va en centímetros, por ejemplo 165."), true); if (d.weightKg! < 8 || d.weightKg! > 300) return toast(T("Check the weight. It goes in kilos.", "Revisa el peso. Va en kilos."), true); }
    setI(i + 1); };
  return <Frame step={i + 1} of={of} title={last ? t("Permission", "Permiso") : s.ask(draft)} onBack={back} foot={last ? <Button wide disabled={!consent.grantedBy.trim() || !consent.isGuardian} onClick={save}>{t(`Add ${draft.name}`, `Agregar a ${draft.name}`)}</Button> : <Button wide disabled={!s.ok(draft)} onClick={next}>{t("Continue", "Seguir")}</Button>}>
    {last ? <Consent draft={draft} value={consent} onChange={setConsent} /> : <View value={draft} onChange={setDraft} />}</Frame>;
}

/** While the engine works. It takes from 2 to 40 seconds, depending on how many people there are. */
export function Building({ onDone, onFail }: { onDone: (p: Plan) => void; onFail: (e: unknown) => void }) {
  const [at, setAt] = useState(0), lines = [t("Working out what each person needs", "Calculando lo que necesita cada persona"), t("Looking for dishes they can eat", "Buscando platos que puedan comer"), t("Comparing supermarket prices", "Comparando precios de supermercado"), t("Putting together 28 days", "Armando 28 días"), t("Adjusting portions and budget", "Ajustando porciones y presupuesto")];
  useEffect(() => {
    const k = setInterval(() => setAt((v) => Math.min(v + 1, lines.length - 1)), 1900), shown = new Promise((ok) => setTimeout(ok, 2800));
    call("POST", "/plan").then(async (r) => { await shown; await reload(); onDone(r.plan); }).catch(onFail);
    return () => clearInterval(k);
  }, []);
  return <main class="building" aria-busy="true"><div class="awning" /><Rotating every={1900} /><h1>{t("Setting the table", "Poniendo la mesa")}</h1><ol>{lines.map((l, i) => <li class={i < at ? "done" : i === at ? "now" : ""}><Icon name="check" size={16} />{l}</li>)}</ol><p class="fine">{t("It can take up to 40 seconds.", "Puede tardar hasta 40 segundos.")}</p></main>;
}
export function Reveal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  useEffect(() => { if (plan.affordable && plan.days.length) celebrate(); }, []);
  const dishes = [...new Map(plan.days.flatMap((d) => d.meals.flatMap((m) => m.perPerson.map((p) => [p.dish.recipe, p.dish] as const)))).values()];
  if (!plan.days.length) return <main class="reveal"><div class="awning" /><h1>{t("We could not build a menu yet", "Todavía no pudimos armar un menú")}</h1><div class="stack">{plan.notices.map((q) => <Note kind="warn">{x(q)}</Note>)}</div><Button wide onClick={onClose}>{t("Continue", "Seguir")}</Button></main>;
  return <main class="reveal"><div class="awning" /><h1>{t("Your menu is ready", "Tu menú está listo")}</h1>
    <div class="fan">{dishes.filter((d) => d.ingredients.length > 2).slice(0, 5).map((d) => <Plate id={d.recipe} name={d.name.en} foods={d.ingredients} kind={d.kind} />)}</div>
    <div class="facts"><div><strong><Count to={plan.days.filter((d) => d.meals.length).length} show={(v) => String(Math.round(v))} /></strong>{t("days", "días")}</div><div><strong><Count to={dishes.length} show={(v) => String(Math.round(v))} /></strong>{t("different dishes", "platos distintos")}</div></div>
    <div class={plan.affordable ? "cost" : "cost over"}><span>{t("It costs about", "Cuesta cerca de")}</span><strong><Count to={plan.monthlyCost} show={(v) => clp(Math.round(v / 100) * 100)} /></strong><span>{plan.affordable ? t(`a month. You have ${clp(plan.monthlyBudget - plan.monthlyCost)} left.`, `al mes. Te sobran ${clp(plan.monthlyBudget - plan.monthlyCost)}.`) : t(`a month. It is ${clp(plan.monthlyShortfall)} over your budget.`, `al mes. Faltan ${clp(plan.monthlyShortfall)} en tu presupuesto.`)}</span></div>
    {plan.notices.length > 0 && <section><h2>{t("Read this before you start", "Lee esto antes de partir")}</h2><div class="stack">{plan.notices.map((q) => <Note kind="warn">{x(q)}</Note>)}</div></section>}
    <NotReviewed /><Button wide onClick={onClose}>{t("See today's menu", "Ver el menú de hoy")}</Button></main>;
}

/** The family's name, budget and kitchen, kept in this tab while the person goes to Google and comes back. Nothing about anyone's health. */
interface Started { name: string; settings: HouseholdSettings }
const DRAFT = "new-family", kept = (): Started | null => { try { return JSON.parse(sessionStorage.getItem(DRAFT) ?? "null"); } catch { return null; } };
const keep = (x: Started) => { try { sessionStorage.setItem(DRAFT, JSON.stringify(x)); } catch { /* they write it again */ } }, forgetDraft = () => { try { sessionStorage.removeItem(DRAFT); } catch { /* nothing was kept */ } };
export function Onboarding({ onBuild }: { onBuild: () => void }) {
  const h = state.household, [step, setStep] = useState<"welcome" | "name" | "budget" | "kitchen" | "account" | "person" | "people">(h ? (h.people.length || !manages() ? "people" : "person") : state.site.signUp && state.site.identity?.email ? (kept() ? "account" : "name") : "welcome");
  const [name, setName] = useState(kept()?.name ?? ""), [settings, setSettings] = useState<HouseholdSettings>(kept()?.settings ?? { monthlyBudget: 400000, stores: ["santaisabel", "jumbo", "lider"], cooking: "flexible", readyMealsPerWeek: 1, ordersPerWeek: 0 }), of = state.accounts ? 5 : 4, [labs, setLabs] = useState(false), [plans, setPlans] = useState(false);
  const create = async () => { try { const r = await call<{ key: string }>("POST", "/households", { name: name.trim(), lang: state.lang, settings }, ""); set({ key: r.key }); await reload(); if (state.household) setStep("person"); } catch (e) { failed(e); } };
  if (step === "welcome") return state.accounts ? <SignIn onNew={state.site.signUp ? () => setStep("name") : undefined} /> : <Welcome onStart={() => setStep("name")} />;
  if (step === "name") return <Frame step={1} of={of} onBack={() => { forgetDraft(); setStep("welcome"); }} title={t("What do we call your family?", "¿Cómo le decimos a tu familia?")} foot={<Button wide disabled={!name.trim()} onClick={() => setStep("budget")}>{t("Continue", "Seguir")}</Button>}><Field label={t("Family name", "Nombre de la familia")}><input value={name} maxLength={60} placeholder={t("The ones from the third floor", "Los del tercer piso")} onInput={(e) => setName(e.currentTarget.value)} /></Field></Frame>;
  if (step === "budget") return <Frame step={2} of={of} onBack={() => setStep("name")} title={t("How much do you spend on food?", "¿Cuánto gastan en comida?")} foot={<Button wide disabled={settings.monthlyBudget < 20000} onClick={() => setStep("kitchen")}>{t("Continue", "Seguir")}</Button>}><div class="price-tag big"><Count to={settings.monthlyBudget} show={(v) => clp(Math.round(v / 1000) * 1000)} /><small>{t("a month", "al mes")}</small></div><BudgetFields value={settings} onChange={setSettings} /></Frame>;
  if (step === "kitchen") return <Frame step={3} of={of} onBack={() => setStep("budget")} title={t("Your kitchen and your shopping", "Tu cocina y tus compras")} foot={<Button wide disabled={!settings.stores?.length} onClick={state.accounts ? () => { keep({ name, settings }); setStep("account"); } : create}>{t("Continue", "Seguir")}</Button>}><KitchenFields value={settings} onChange={setSettings} /></Frame>;
  if (step === "account") return <SignUpAccount draft={{ name: name.trim(), lang: state.lang, settings }} onBack={() => setStep("kitchen")} onDone={forgetDraft} />;
  if (step === "person") return <PersonFlow key={h!.people.length} onDone={() => { set({ person: state.household!.people[0].id }); setStep("people"); }} onCancel={h!.people.length ? () => setStep("people") : undefined} />;
  return <Frame step={4} of={4} title={t("Who eats at home", "Quiénes comen en casa")} lead={t("Add everyone who shares the shopping, also those who do not follow a diet.", "Agrega a todos los que comparten las compras, también a quienes no hacen dieta.")} foot={<Button wide onClick={onBuild} icon="spark">{t("Build the menu", "Armar el menú")}</Button>}>
    <ul class="people">{h!.people.map((p) => <li><Avatar id={p.id} name={p.profile.name} size={48} /><div><b>{p.profile.name}</b><small>{p.hidden ? t("Private data", "Datos privados") : t(`${p.profile.age} years old`, `${p.profile.age} años`)}{p.goals.hasMenu ? "" : t(", no menu yet", ", sin menú todavía")}</small></div>{canEdit(p) && <button type="button" class="mini" onClick={() => { set({ person: p.id }); setLabs(true); }}><Icon name="file" size={16} />{p.goals.labs.length ? t("Tests saved", "Con exámenes") : t("Add tests", "Agregar exámenes")}</button>}</li>)}</ul>
    {h!.people.length < 10 && manages() && <Button kind="soft" wide icon="plus" onClick={() => (h!.people.length < maxPeople() ? setStep("person") : setPlans(true))}>{t("Add another person", "Agregar otra persona")}</Button>}
    {h!.people.flatMap((p) => (p.goals.hasMenu ? [] : p.goals.notices.slice(-2).map((q) => <Note kind="warn"><b>{p.profile.name}. </b>{x(q)}</Note>)))}
    {labs && <LabsSheet onClose={() => setLabs(false)} />}{plans && <PlansSheet onClose={() => setPlans(false)} />}</Frame>;
}
