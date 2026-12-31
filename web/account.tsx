/** Accounts, where the app is online: entering, invitations, who sees what, and leaving with everything deleted. */
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { T } from "../engine/i18n.ts";
import { Frame, Rotating } from "./onboarding.tsx";
import { call, canEdit, day, Failure, failed, leave, set, start, state, t, toast } from "./state.ts";
import { refresh } from "./push.ts";
import { Avatar, Button, Choice, Field, Icon, LangSwitch, NotReviewed, Note, PasswordField, Sheet } from "./ui.tsx";

type Sharing = "private" | "household";
const MIN = 12, isEmail = (x: string) => /^\S+@\S+\.\S+$/.test(x.trim());
const EmailField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <Field label={t("Email", "Correo")}><input type="email" inputMode="email" autocomplete="username" autocapitalize="off" spellcheck={false} maxLength={200} value={value} onInput={(e) => onChange(e.currentTarget.value)} /></Field>;
const NewPassword = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label?: string }) => <PasswordField label={label ?? t("Password", "Clave")} use="new-password" value={value} onChange={onChange} hint={t("12 characters or more. Four words that have nothing to do with each other work well.", "12 caracteres o más. Cuatro palabras que no tengan relación entre sí funcionan bien.")} />;
const Form = ({ children }: { children: ComponentChildren }) => <form class="stack" onSubmit={(e) => e.preventDefault()}>{children}</form>;

/** What happens with the data, said the same way everywhere. */
export const PrivacyPoints = ({ who }: { who: string }) => <ul>
  <li>{t("It is stored encrypted, on servers in Brazil.", "Se guardan cifrados, en servidores de Brasil.")}</li><li>{who}</li>
  <li>{t("The rest of the family always sees the name, the menu with its portions, and what each person cannot eat. That is needed to cook.", "El resto de la familia siempre ve el nombre, el menú con sus porciones y lo que cada persona no puede comer. Hace falta para cocinar.")}</li>
  <li>{t("Whoever runs this site keeps the encryption key. The app does not show them your health data, but they could technically read it.", "Quien administra este sitio guarda la llave del cifrado. La app no le muestra tus datos de salud, pero técnicamente podría leerlos.")}</li>
  <li>{t("You can download or delete it whenever you want. Encrypted backups, kept on GitHub, can hold it for up to 30 more days.", "Puedes descargarlos o borrarlos cuando quieras. Los respaldos cifrados, guardados en GitHub, pueden conservarlos hasta 30 días más.")}</li></ul>;
const SharingChoice = ({ value, onChange }: { value: Sharing; onChange: (v: Sharing) => void }) => <div class="field"><span>{t("Who sees your health data", "Quién ve tus datos de salud")}</span><Choice stacked label={t("Who sees your health data", "Quién ve tus datos de salud")} value={value} onChange={onChange} options={[
  { value: "private", label: t("Only me", "Solo yo"), hint: t("Weight, conditions, tests, goals and diary stay with you", "Peso, condiciones, exámenes, metas y diario quedan contigo") },
  { value: "household", label: t("My family too", "También mi familia"), hint: t("They can see it, but only you can change it", "Lo pueden ver, pero solo tú lo cambias") }]} /></div>;

const copy = async (text: string, done: ReturnType<typeof T>) => { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast(T("Select the text and copy it.", "Selecciona el texto y cópialo."), true); } };
/** The code is shown once. */
function Code({ code }: { code: string }) {
  return <div class="stack"><p>{t("If you forget your password, this code is the only way to choose a new one yourself. Keep it in your password manager or on paper. It is not shown again.", "Si olvidas tu clave, este código es la única forma de elegir otra por tu cuenta. Guárdalo en tu gestor de claves o en papel. No se vuelve a mostrar.")}</p><code class="key">{code}</code><Button kind="soft" icon="file" onClick={() => copy(code, T("Code copied.", "Código copiado."))}>{t("Copy code", "Copiar código")}</Button></div>;
}
function CodeScreen({ code, onDone }: { code: string; onDone: () => unknown }) {
  const [kept, setKept] = useState(false);
  return <Frame step={2} of={2} title={t("Keep your recovery code", "Guarda tu código de recuperación")} foot={<Button wide disabled={!kept} onClick={onDone}>{t("Enter", "Entrar")}</Button>}><Code code={code} /><label class="agree"><input type="checkbox" checked={kept} onChange={(e) => setKept(e.currentTarget.checked)} /><span>{t("I already saved it", "Ya lo guardé")}</span></label></Frame>;
}
/** Opens the family of the account that has just entered, without anything left from another one. */
const enter = async () => { leave({ ready: false }); await start(); };

export function SignIn() {
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [lost, setLost] = useState(false);
  const go = async () => { try { await call("POST", "/session", { email, password }); await enter(); } catch (e) { failed(e); } };
  if (lost) return <Recover email={email} onBack={() => setLost(false)} />;
  return <main class="welcome"><div class="awning" /><LangSwitch onChange={(lang) => set({ lang })} /><Rotating /><h1>{t("What do we eat today?", "¿Qué comemos hoy?")}</h1>
    <Form><EmailField value={email} onChange={setEmail} /><PasswordField label={t("Password", "Clave")} use="current-password" value={password} onChange={setPassword} /><Button wide type="submit" disabled={!isEmail(email) || !password} onClick={go}>{t("Enter", "Entrar")}</Button><Button wide kind="plain" onClick={() => setLost(true)}>{t("I forgot my password", "Olvidé mi clave")}</Button></Form>
    <p class="fine">{t("Do you not have an account? Open the link that whoever manages your family or this site gave you.", "¿No tienes cuenta? Abre el enlace que te dio quien administra tu familia o este sitio.")}</p><NotReviewed /></main>;
}
function Recover({ email: before, onBack }: { email: string; onBack: () => void }) {
  const [email, setEmail] = useState(before), [code, setCode] = useState(""), [password, setPassword] = useState(""), [fresh, setFresh] = useState("");
  const go = async () => { try { setFresh((await call<{ recoveryCode: string }>("POST", "/accounts/recover", { email, code, password })).recoveryCode); } catch (e) { failed(e); } };
  if (fresh) return <CodeScreen code={fresh} onDone={enter} />;
  return <Frame step={1} of={2} title={t("Choose a new password", "Elige una clave nueva")} onBack={onBack} foot={<Button wide disabled={!isEmail(email) || code.trim().length < 20 || password.length < MIN} onClick={go}>{t("Change password", "Cambiar clave")}</Button>}>
    <Form><EmailField value={email} onChange={setEmail} /><Field label={t("Recovery code", "Código de recuperación")} hint={t("You got it when you created the account.", "Lo recibiste al crear la cuenta.")}><input value={code} maxLength={60} autocomplete="off" autocapitalize="characters" spellcheck={false} onInput={(e) => setCode(e.currentTarget.value)} /></Field><NewPassword value={password} onChange={setPassword} label={t("New password", "Clave nueva")} /></Form>
    <Note>{t("Without the code, ask whoever runs this site for a link to change the password.", "Si no tienes el código, pide a quien administra este sitio un enlace para cambiar la clave.")}</Note></Frame>;
}

interface Link { kind: "household" | "person" | "reset"; household?: string; person?: string }
/** What opens with a link: the first account of a family, one's own account, or a new password. */
export function Join({ token, onClose }: { token: string; onClose: () => void }) {
  const [link, setLink] = useState<Link | null>(null), [bad, setBad] = useState<ReturnType<typeof T> | null>(null), [email, setEmail] = useState(""), [password, setPassword] = useState(""), [sharing, setSharing] = useState<Sharing>("private"), [agree, setAgree] = useState(false), [code, setCode] = useState("");
  useEffect(() => { call<Link>("POST", "/link", { token }).then(setLink, (e) => setBad(e instanceof Failure ? e.text : T("Something went wrong. Try again.", "Algo salió mal. Prueba de nuevo."))); }, []);
  if (code) return <CodeScreen code={code} onDone={async () => { set({ link: "" }); await enter(); }} />;
  if (bad) return <main class="splash"><div class="awning" /><p>{bad[state.lang]}</p><Button onClick={onClose}>{t("Continue", "Seguir")}</Button></main>;
  if (!link) return <main class="splash"><div class="awning" /><span class="dots"><i /><i /><i /></span></main>;
  if (state.me) return <main class="splash"><div class="awning" /><p>{t(`You are signed in as ${state.me.email}. This link is for another account.`, `Estás dentro como ${state.me.email}. Este enlace es para otra cuenta.`)}</p><Button onClick={onClose}>{t("Stay in my account", "Seguir en mi cuenta")}</Button><Button kind="plain" onClick={async () => { try { await call("DELETE", "/session"); leave(); set({ link: token }); } catch (e) { failed(e); } }}>{t("Sign out and use the link", "Salir y usar el enlace")}</Button></main>;
  const go = async () => { try { const r = link.kind === "reset" ? await call("POST", "/accounts/reset", { token, password }) : await call("POST", "/accounts", { token, email, password, ...(link.kind === "person" && { consent: agree, sharing }) }); setCode(r.recoveryCode); } catch (e) { failed(e); } };
  const ready = password.length >= MIN && (link.kind === "reset" || isEmail(email)) && (link.kind !== "person" || agree);
  const title = link.kind === "reset" ? t("Choose a new password", "Elige una clave nueva") : link.kind === "person" ? t(`Hello, ${link.person}`, `Hola, ${link.person}`) : t(`The account for ${link.household}`, `La cuenta de ${link.household}`);
  const lead = link.kind === "reset" ? undefined : link.kind === "person" ? t(`Create your own account in ${link.household}. From then on, you decide who sees your health data.`, `Crea tu propia cuenta en ${link.household}. Desde ahí, tú decides quién ve tus datos de salud.`) : t("You will manage the family: add people and invite each one to have their own account.", "Vas a administrar la familia: agregar personas e invitar a cada una a tener su propia cuenta.");
  return <Frame step={1} of={2} title={title} lead={lead} foot={<Button wide disabled={!ready} onClick={go}>{link.kind === "reset" ? t("Change password", "Cambiar clave") : t("Create my account", "Crear mi cuenta")}</Button>}>
    <div><LangSwitch onChange={(lang) => set({ lang })} /></div>
    <Form>{link.kind !== "reset" && <EmailField value={email} onChange={setEmail} />}<NewPassword value={password} onChange={setPassword} /></Form>
    {link.kind === "person" && <><SharingChoice value={sharing} onChange={setSharing} /><div class="paper"><p>{t("The app keeps your age, weight, health conditions, medication, tests and what you log, to build your menu.", "La app guarda tu edad, peso, condiciones de salud, remedios, exámenes y lo que registres, para armar tu menú.")}</p><PrivacyPoints who={sharing === "private" ? t("Only you see your health data in the app. You can change this later.", "En la app, solo tú ves tus datos de salud. Puedes cambiarlo después.") : t("Your family sees your health data too. You can change this later.", "Tu familia también ve tus datos de salud. Puedes cambiarlo después.")} /></div>
      <label class="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.currentTarget.checked)} /><span>{t("I authorize the use of my health data for the menu.", "Autorizo el uso de mis datos de salud para el menú.")}</span></label></>}</Frame>;
}

const canBe = () => state.household!.people.filter((p) => !p.hidden && !p.hasAccount && p.profile.age >= 16);
let skipped = false;
/** The first account says who it is, so that its health data stops being "someone without an account". */
export const askWho = () => state.accounts && !skipped && state.me?.role === "owner" && !state.me.person && canBe().length > 0;
export function WhoAreYou() {
  const [person, setPerson] = useState(""), [sharing, setSharing] = useState<Sharing>("private"), skip = () => { skipped = true; set({}); };
  const go = async () => { try { await call("PUT", "/account/person", { person }); await call("PUT", "/account/sharing", { sharing }); set({ person }); await start(); } catch (e) { failed(e); } };
  return <Frame step={1} of={1} title={t("Which one is you?", "¿Quién eres tú?")} lead={t("You manage the family and look after the data of those who have no account. Yours is only yours.", "Administras la familia y cuidas los datos de quienes no tienen cuenta. Los tuyos son solo tuyos.")} foot={<div class="stack"><Button wide disabled={!person} onClick={go}>{t("That is me", "Soy esa persona")}</Button><Button wide kind="plain" onClick={skip}>{t("I am not on the list", "No estoy en la lista")}</Button></div>}>
    <Choice stacked label={t("Person", "Persona")} value={person} onChange={setPerson} options={canBe().map((p) => ({ value: p.id, label: p.profile.name }))} />{person && <SharingChoice value={sharing} onChange={setSharing} />}</Frame>;
}

interface Access { accounts: { id: string; person: string | null; role: "owner" | "member"; since: string }[]; invited: { person: string; expiresAt: string }[] }
/** Who has an account, and the links for those who do not. */
export function AccessSheet({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState<Access | null>(null), [link, setLink] = useState<{ name: string; url: string; until: string } | null>(null), owner = state.me!.role === "owner", load = () => call<Access>("GET", "/accounts").then(setA, failed);
  useEffect(() => { void load(); }, []);
  const invite = async (person: string, name: string) => { try { const r = await call<{ token: string; expiresAt: string }>("POST", "/invitations", { person }); setLink({ name, url: `${location.origin}/#invite=${r.token}`, until: r.expiresAt }); await load(); } catch (e) { failed(e); } };
  const change = async (method: string, path: string, body?: object) => { try { await call(method, path, body); await load(); toast(T("Saved.", "Guardado.")); } catch (e) { failed(e); } };
  const send = async (l: NonNullable<typeof link>) => { if (navigator.share) try { return await navigator.share({ text: t(`${l.name}, create your account here: ${l.url}`, `${l.name}, crea tu cuenta aquí: ${l.url}`) }); } catch (e) { if ((e as Error).name === "AbortError") return; } await copy(l.url, T("Link copied.", "Enlace copiado.")); };
  return <Sheet title={t("Who can enter", "Quién puede entrar")} onClose={onClose}><div class="stack"><p>{t("Each person can have their own account, and then only they decide who sees their health data. Whoever manages the family looks after the data of those without an account.", "Cada persona puede tener su cuenta, y desde ahí solo ella decide quién ve sus datos de salud. Quien administra la familia cuida los datos de quienes no tienen cuenta.")}</p>
    {!a ? <div class="skeleton"><i /><i /></div> : <ul class="access">{state.household!.people.map((p) => { const has = a.accounts.find((y) => y.person === p.id), sent = a.invited.find((y) => y.person === p.id), child = !p.hidden && p.profile.age < 16, name = p.profile.name;
      return <li key={p.id}><Avatar id={p.id} name={name} size={40} /><div><b>{name}{p.id === state.me!.person && t(" (you)", " (tú)")}</b><small>{has ? (has.role === "owner" ? t("Has an account and manages the family", "Tiene cuenta y administra la familia") : t("Has an account", "Tiene cuenta")) : sent ? t(`Link valid until ${day(sent.expiresAt, { day: "numeric", month: "long" })}`, `Enlace vigente hasta el ${day(sent.expiresAt, { day: "numeric", month: "long" })}`) : child ? t("Under 16, without an account of their own", "Menor de 16, sin cuenta propia") : t("Without an account", "Sin cuenta")}</small>
        {owner && <div class="actions">{has ? <button type="button" class="mini" onClick={() => change("PUT", `/accounts/${has.id}/role`, { role: has.role === "owner" ? "member" : "owner" })}>{has.role === "owner" ? t("Stop managing", "Dejar de administrar") : t("Let them manage too", "Que también administre")}</button> : !child && <><button type="button" class="mini" onClick={() => invite(p.id, name)}>{sent ? t("New link", "Enlace nuevo") : t("Invite", "Invitar")}</button>{sent && <button type="button" class="mini" onClick={() => change("DELETE", `/invitations/${p.id}`)}>{t("Cancel link", "Anular enlace")}</button>}</>}</div>}</div></li>; })}</ul>}
    {a?.accounts.some((y) => !y.person) && <p class="fine">{t("There is also an account that manages the family and is not one of these people.", "También hay una cuenta que administra la familia y no es una de estas personas.")}</p>}</div>
    {link && <Sheet title={t(`A link for ${link.name}`, `Un enlace para ${link.name}`)} onClose={() => setLink(null)} foot={<Button wide icon="share" onClick={() => send(link)}>{t("Send or copy the link", "Enviar o copiar el enlace")}</Button>}><div class="stack"><p>{t(`Give it only to ${link.name}: whoever opens it first can create the account. It works once, until ${day(link.until, { day: "numeric", month: "long" })}.`, `Entrégalo solo a ${link.name}: quien lo abra primero puede crear la cuenta. Sirve una vez, hasta el ${day(link.until, { day: "numeric", month: "long" })}.`)}</p><code class="key">{link.url}</code></div></Sheet>}</Sheet>;
}

/** Asks for the password before something that matters. */
export function Confirm({ title, children, action, danger, onClose, onConfirm }: { title: string; children: ComponentChildren; action: string; danger?: boolean; onClose: () => void; onConfirm: (password: string) => Promise<unknown> }) {
  const [password, setPassword] = useState(""), go = async () => { try { await onConfirm(password); } catch (e) { failed(e); } };
  return <Sheet title={title} onClose={onClose} foot={<Button wide kind={danger ? "danger" : "main"} disabled={!password} onClick={go}>{action}</Button>}><div class="stack">{children}<Form><PasswordField label={t("Your password", "Tu clave")} use="current-password" value={password} onChange={setPassword} /></Form></div></Sheet>;
}
export function AccountSheet({ onClose }: { onClose: () => void }) {
  const m = state.me!, [open, setOpen] = useState(""), [code, setCode] = useState(""), [old, setOld] = useState(""), [fresh, setFresh] = useState(""), [changed, setChanged] = useState(false), close = () => setOpen("");
  const share = async (sharing: Sharing) => { try { await call("PUT", "/account/sharing", { sharing }); set({ me: { ...m, sharing } }); toast(T("Saved.", "Guardado.")); } catch (e) { failed(e); } };
  const change = async () => { try { setCode((await call("POST", "/account/password", { password: old, newPassword: fresh })).recoveryCode); setOld(""); setFresh(""); close(); setChanged(true); void refresh().catch(() => { /* the next time it opens */ }); } catch (e) { failed(e); } };
  const item = (label: string, id: string, danger = false) => <li><button type="button" class={danger ? "line-item danger" : "line-item"} onClick={() => setOpen(id)}><Icon name={danger ? "trash" : "pen"} /><span><b>{label}</b></span><Icon name="next" size={18} /></button></li>;
  return <Sheet title={t("My account", "Mi cuenta")} onClose={onClose}><div class="stack"><p class="mail">{m.email}</p>
    {m.person ? <SharingChoice value={m.sharing ?? "private"} onChange={share} /> : canBe().length > 0 && <Button kind="soft" onClick={() => { skipped = false; set({}); }}>{t("Say who I am in the family", "Decir quién soy en la familia")}</Button>}
    <ul class="lines">{item(t("Change password", "Cambiar clave"), "password")}{item(t("New recovery code", "Código de recuperación nuevo"), "code")}{item(t("Delete my account", "Borrar mi cuenta"), "delete", true)}</ul></div>
    {open === "password" && <Sheet title={t("Change password", "Cambiar clave")} onClose={close} foot={<Button wide disabled={!old || fresh.length < MIN} onClick={change}>{t("Change password", "Cambiar clave")}</Button>}><Form><PasswordField label={t("Current password", "Clave actual")} use="current-password" value={old} onChange={setOld} /><NewPassword label={t("New password", "Clave nueva")} value={fresh} onChange={setFresh} /></Form></Sheet>}
    {open === "code" && <Confirm title={t("New recovery code", "Código de recuperación nuevo")} action={t("Get a new code", "Obtener un código nuevo")} onClose={close} onConfirm={async (password) => { setCode((await call("POST", "/account/code", { password })).recoveryCode); close(); }}><p>{t("The previous code stops working.", "El código anterior deja de servir.")}</p></Confirm>}
    {code && <Sheet title={t("Your recovery code", "Tu código de recuperación")} onClose={() => { setCode(""); setChanged(false); }}><div class="stack">{changed && <p><b>{t("Password changed. Other devices were signed out. This new code replaces the previous one.", "Clave cambiada. Los otros equipos quedaron fuera. Este código nuevo reemplaza al anterior.")}</b></p>}<Code code={code} /></div></Sheet>}
    {open === "delete" && <Confirm danger title={t("Delete my account?", "¿Borrar mi cuenta?")} action={t("Delete for good", "Borrar para siempre")} onClose={close} onConfirm={async (password) => { await call("POST", "/account/delete", { password }); leave(); }}><p>{m.person ? t("Your account is deleted, with your data, tests, diary and the family's current menu, because the menu holds a copy. This cannot be undone.", "Se borran tu cuenta, tus datos, exámenes y diario, y el menú vigente de la familia, porque el menú guarda una copia. No se puede deshacer.") : t("Your account is deleted. The family stays with whoever else manages it.", "Se borra tu cuenta. La familia queda con quien más la administre.")}</p><p class="fine">{t("Encrypted backups can hold a copy for up to 30 more days.", "Los respaldos cifrados pueden conservar una copia hasta 30 días más.")}</p></Confirm>}</Sheet>;
}

/** In place of what someone keeps to themselves. */
export const KeptPrivate = ({ name }: { name: string }) => <section class="empty private"><Icon name="heart" size={34} /><h2>{t(`${name} keeps this private`, `${name} lo mantiene en privado`)}</h2><p>{t("You can see their menu and what they cannot eat, to cook and shop.", "Puedes ver su menú y lo que no puede comer, para cocinar y comprar.")}</p></section>;
export const OnlyLooking = ({ name }: { name: string }) => (canEdit() ? null : <Note>{t(`${name} shares this with you. Only ${name} can change it.`, `${name} comparte esto contigo. Solo ${name} lo puede cambiar.`)}</Note>);
