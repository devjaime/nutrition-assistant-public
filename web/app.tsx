import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Plan } from "../engine/plan.ts";
import { failed, isIn, onChange, reload, set, start, state, t, whenLeaving, whenPointsGrow } from "./state.ts";
import { Button, Icon, Toast, type IconName } from "./ui.tsx";
import { Building, Onboarding, PersonFlow, Reveal } from "./onboarding.tsx";
import { Menu, Today } from "./today.tsx";
import { Shopping } from "./shopping.tsx";
import { ProgressScreen } from "./progress.tsx";
import { Family } from "./family.tsx";
import { askWho, fromGoogle, Join, WhoAreYou } from "./account.tsx";
import { Privacy } from "./privacy.tsx";
import { refresh, turnOff } from "./push.ts";
import { floatPoints, Unlocked } from "./rewards.tsx";
import { FeelSheet, OffPlanSheet, Pause } from "./feel.tsx";

const TABS = ["today", "menu", "shop", "progress", "family"] as const;
type Tab = (typeof TABS)[number];
const tabNow = (): Tab => TABS.find((x) => location.hash === `#${x}`) ?? "today";

function App() {
  const [, draw] = useState(0), [tab, setTab] = useState<Tab>(tabNow), [mode, setMode] = useState<"" | "build" | "add" | "feel" | "off" | "pause">(""), [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => {
    const stop = onChange(() => draw((v) => v + 1));
    // A link opens the family, or an account of one's own. Then it leaves the address bar.
    const link = () => {
      const token = /^#(?:key|invite)=([\w-]{20,})$/.exec(location.hash)?.[1];
      if (!token) return "";
      history.replaceState(null, "", "/");
      return !isIn() || state.key === token || state.accounts || confirm(t("Open another family on this device? Save the key of the current one first.", "¿Abrir otra familia en este equipo? Guarda antes la llave de la actual.")) ? token : "";
    };
    document.documentElement.lang = state.lang; const news = fromGoogle(); void start(link()).then(news).then(refresh).catch(() => { /* tried again the next time it opens */ });
    const hash = () => { const token = link(); if (token) return void start(token); setTab(tabNow()); setMode(""); scrollTo(0, 0); }, back = () => { if (document.visibilityState === "visible" && isIn() && state.household) void reload(); };
    addEventListener("hashchange", hash); document.addEventListener("visibilitychange", back); return () => { stop(); removeEventListener("hashchange", hash); document.removeEventListener("visibilitychange", back); };
  }, []);
  const build = () => { setMode("build"); scrollTo(0, 0); };
  if (!state.ready) return <main class="splash"><div class="awning" /><span class="dots"><i /><i /><i /></span></main>;
  if (state.accounts && state.link) return <Join key={state.link} token={state.link} onClose={() => set({ link: "" })} />;
  if (plan) return <Reveal plan={plan} onClose={() => { setPlan(null); location.hash = "#today"; }} />;
  if (mode === "build") return <Building onDone={(p) => { setMode(""); setPlan(p); scrollTo(0, 0); }} onFail={(e) => { setMode(""); failed(e); }} />;
  if (isIn() && !state.household) return <main class="splash"><div class="awning" /><p>{t("We could not open your family.", "No pudimos abrir tu familia.")}</p><Button onClick={reload}>{t("Try again", "Probar de nuevo")}</Button></main>;
  if (!isIn() || !state.household!.people.length || !state.plan) return <Onboarding key={state.household?.id ?? "new"} onBuild={build} />;
  if (mode === "add") return <PersonFlow onDone={() => setMode("")} onCancel={() => setMode("")} />;
  if (askWho()) return <WhoAreYou />;
  const names: Record<Tab, [string, IconName]> = { today: [t("Today", "Hoy"), "today"], menu: [t("Menu", "Menú"), "menu"], shop: [t("Shopping", "Compras"), "shop"], progress: [t("Progress", "Progreso"), "progress"], family: [t("Family", "Familia"), "family"] };
  return <><main class="screen" key={tab}>{state.offline && <p class="offline">{t("No connection. You are seeing the last saved copy.", "Sin conexión. Estás viendo la última copia guardada.")}</p>}
    {tab === "today" ? <Today onFeel={() => setMode("feel")} onOff={() => setMode("off")} onPause={() => setMode("pause")} onRebuild={build} /> : tab === "menu" ? <Menu onRebuild={build} /> : tab === "shop" ? <Shopping /> : tab === "progress" ? <ProgressScreen /> : <Family onAdd={() => setMode("add")} onRebuild={build} />}</main>
    <div class="dock">{state.household!.menuOutdated && <button type="button" class="outdated" onClick={build}><Icon name="redo" size={20} /><span>{t("Something changed. Rebuild the menu", "Algo cambió. Rehacer el menú")}</span></button>}
      <nav aria-label={t("Main", "Principal")} style={{ "--at": TABS.indexOf(tab) } as any}><i />{TABS.map((k) => <a href={`#${k}`} aria-current={k === tab ? "page" : undefined}><Icon name={names[k][1]} size={24} /><span>{names[k][0]}</span></a>)}</nav></div>
    {mode === "feel" && <FeelSheet onClose={() => setMode("")} onRebuild={build} />}{mode === "off" && <OffPlanSheet onClose={() => setMode("")} onRebuild={build} />}{mode === "pause" && <Pause onClose={() => setMode("")} />}</>;
}
whenPointsGrow(floatPoints);
whenLeaving((key) => { void turnOff(key).catch(() => { /* the server forgets the phone when its address stops working */ }); });
render(<>{location.pathname === "/privacy" ? <Privacy /> : <App />}<Notice /></>, document.getElementById("app")!);
/** Outside the app, so that a message survives a change of screen. */
function Notice() { const [, draw] = useState(0); useEffect(() => { return onChange(() => draw((v) => v + 1)); }, []); return <><Toast /><Unlocked /></>; }
if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => { /* works the same, without the offline copy */ });
