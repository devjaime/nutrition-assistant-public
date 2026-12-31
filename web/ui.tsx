/** Small pieces used by every screen. */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { state, t, x } from "./state.ts";

const PATHS = {
  today: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16.2a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4Z", menu: "M4 6.5h16M4 6.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19V6.5M4 6.5V5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v1M8 2.5v3M16 2.5v3M8 11h3M8 15.5h8",
  shop: "M3.5 9.5h17l-1.6 9a2 2 0 0 1-2 1.6H7.1a2 2 0 0 1-2-1.6ZM8 9.5l3-6M16 9.5l-3-6M9.5 13.5v3M14.5 13.5v3", progress: "M4 20V13M9.3 20V8.5M14.7 20V11M20 20V4", family: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.8 20c.4-3.6 2.9-5.6 6.2-5.6s5.8 2 6.2 5.6M16 11.2a2.9 2.9 0 1 0-.6-5.7M17.6 14.6c2 .6 3.3 2.3 3.6 4.9",
  check: "M5 12.500l4.5 4.500L19 7.5", plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18", next: "M9 5l7 7-7 7", back: "M15 5l-7 7 7 7", down: "M5 9l7 7 7-7", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5.200l3.3 2", alert: "M12 4 2.8 19.500h18.400ZM12 10v4.500M12 17.200v.1",
  bell: "M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15ZM10 21h4M12 5V3", share: "M12 15V3.500M7.5 7.5 12 3l4.5 4.500M5 12.500V19a1.5 1.5 0 0 0 1.5 1.500h11A1.5 1.5 0 0 0 19 19v-6.5", scale: "M5 4h14a1.5 1.5 0 0 1 1.5 1.500v13A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.500v-13A1.5 1.5 0 0 1 5 4ZM7.5 9.500a6.5 6.5 0 0 1 9 0l-2.2 2.300a3.3 3.3 0 0 0-4.6 0Z", file: "M14 3H7a1.5 1.5 0 0 0-1.5 1.500v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.500V7.500ZM14 3v4.500h4.500M9 12.500h6M9 16.500h4",
  camera: "M4 8h3.500L9 5.500h6L16.5 8H20v11H4ZM12 16.200a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.400Z", pen: "M4 20h4L19 9l-4-4L4 16ZM13 7l4 4", trash: "M4.5 7h15M9 7V4.500h6V7M6.5 7l1 13h9l1-13", spark: "M12 3.500c.7 4.6 3.9 7.8 8.5 8.5-4.6.7-7.8 3.9-8.5 8.5-.7-4.6-3.9-7.8-8.5-8.5 4.6-.7 7.8-3.9 8.5-8.500Z", heart: "M12 20S4 15.2 4 9.300A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.300C20 15.2 12 20 12 20Z", info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5.500M12 7.500v.1", redo: "M19.5 12a7.5 7.5 0 1 1-2.3-5.400M19.5 3.500v4h-4",
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface ButtonProps { children: ComponentChildren; onClick?: () => unknown; kind?: "main" | "soft" | "plain" | "danger" | "lime" | "google"; disabled?: boolean; icon?: IconName; wide?: boolean; type?: "button" | "submit" }
/** Shows it is working while `onClick` runs, and does not let it run twice. */
export function Button({ children, onClick, kind = "main", disabled, icon, wide, type = "button" }: ButtonProps) {
  const [busy, setBusy] = useState(false), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const go = async () => { if (busy || !onClick) return; const r = onClick(); if (r instanceof Promise) { setBusy(true); try { await r; } finally { if (alive.current) setBusy(false); } } };
  return <button type={type} class={`btn ${kind}${wide ? " wide" : ""}`} disabled={disabled || busy} aria-busy={busy} onClick={go}>{busy ? <span class="dots"><i /><i /><i /></span> : icon && <Icon name={icon} size={20} />}<span>{children}</span></button>;
}

export function Sheet({ title, onClose, children, foot }: { title: string; onClose: () => void; children: ComponentChildren; foot?: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null), drag = useRef({ y: 0, on: false }), leaving = useRef(false);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  const leave = () => { if (leaving.current) return; leaving.current = true; ref.current!.classList.add("leaving"); setTimeout(onClose, calm() ? 0 : 220); };
  const move = (dy: number) => { ref.current!.style.transform = dy > 0 ? `translateY(${dy}px)` : ""; };
  return <dialog ref={ref} class="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); leave(); }} onClick={(e) => { if (e.target === ref.current) leave(); }}>
    <div class="sheet-in">
      <header onPointerDown={(e) => { if ((e.target as Element).closest("button")) return; drag.current = { y: e.clientY, on: true }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag.current.on) move(e.clientY - drag.current.y); }}
        onPointerUp={(e) => { if (!drag.current.on) return; drag.current.on = false; if (e.clientY - drag.current.y > 90) leave(); else move(0); }} onPointerCancel={() => { drag.current.on = false; move(0); }}>
        <i class="grip" /><h2>{title}</h2><button type="button" class="round" aria-label={t("Close", "Cerrar")} onClick={leave}><Icon name="close" size={20} /></button>
      </header>
      <div class="sheet-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </div>
  </dialog>;
}

/** For the browser's password manager, `use` says if it is the current password or a new one. */
export function PasswordField({ label, hint, value, onChange, use }: { label: string; hint?: string; value: string; onChange: (v: string) => void; use: "current-password" | "new-password" }) {
  const [seen, setSeen] = useState(false);
  return <Field label={label} hint={hint}><span class="secret"><input type={(seen ? "text" : "password") as "password"} value={value} maxLength={200} autocomplete={use} autocapitalize="off" spellcheck={false} onInput={(e) => onChange(e.currentTarget.value)} /><button type="button" aria-pressed={seen} onClick={() => setSeen(!seen)}>{seen ? t("Hide", "Ocultar") : t("Show", "Ver")}</button></span></Field>;
}
export interface Option<V> { value: V; label: string; hint?: string }
export function Choice<V extends string | number | boolean>({ options, value, onChange, label, stacked }: { options: Option<V>[]; value: V | undefined; onChange: (v: V) => void; label: string; stacked?: boolean }) {
  return <div class={stacked ? "choice stacked" : "choice"} role="radiogroup" aria-label={label}>{options.map((o) => <button type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}><b>{o.label}</b>{o.hint && <small>{o.hint}</small>}</button>)}</div>;
}
export function Chips<V extends string>({ options, value, onChange, label }: { options: Option<V>[]; value: V[]; onChange: (v: V[]) => void; label: string }) {
  return <div class="chips" role="group" aria-label={label}>{options.map((o) => { const on = value.includes(o.value); return <button type="button" class="chip" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}>{on && <Icon name="check" size={16} />}{o.label}</button>; })}</div>;
}
/** Segmented control with a block that slides to the chosen one. */
export function Tabs<V extends string | number>({ options, value, onChange, label }: { options: Option<V>[]; value: V; onChange: (v: V) => void; label: string }) {
  const at = options.findIndex((o) => o.value === value);
  return <div class="tabs" role="radiogroup" aria-label={label} style={{ "--n": options.length, "--at": at } as any}><i />{options.map((o) => <button type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: ComponentChildren }) { return <label class="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
/** Accepts "82,5" and "82.5". */
export const toNumber = (s: string) => { const v = s.trim().replace(/\s/g, "").replace(",", "."); return /^\d+(\.\d+)?$/.test(v) ? +v : undefined; };
export function NumberField({ label, hint, value, onChange, unit, placeholder, decimals }: { label: string; hint?: string; value: number | undefined; onChange: (v: number | undefined) => void; unit?: string; placeholder?: string; decimals?: boolean }) {
  const [text, setText] = useState(value === undefined ? "" : String(value).replace(".", state.lang === "es" ? "," : "."));
  return <Field label={label} hint={hint}><span class="unit"><input inputMode={decimals ? "decimal" : "numeric"} value={text} placeholder={placeholder} onInput={(e) => { const s = e.currentTarget.value; setText(s); onChange(decimals ? toNumber(s) : toNumber(s.replace(/[.,]/g, ""))); }} />{unit && <i>{unit}</i>}</span></Field>;
}
export function MoneyField({ label, hint, value, onChange }: { label: string; hint?: string; value: number | undefined; onChange: (v: number | undefined) => void }) {
  const show = value === undefined ? "" : value.toLocaleString(state.lang === "en" ? "en-US" : "es-CL");
  return <Field label={label} hint={hint}><span class="unit before"><i>$</i><input inputMode="numeric" value={show} onInput={(e) => { const d = e.currentTarget.value.replace(/\D/g, "").slice(0, 9); onChange(d ? +d : undefined); }} /></span></Field>;
}
export function Stepper({ label, value, onChange, max = 7 }: { label: string; value: number; onChange: (v: number) => void; max?: number }) {
  return <div class="stepper"><span>{label}</span><div><button type="button" class="round" aria-label={t("Less", "Menos")} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button><output key={value} class="pop">{value}</output><button type="button" class="round" aria-label={t("More", "Más")} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button></div></div>;
}

const COLORS = ["#c2410c", "#7c6a0a", "#1b6e62", "#3a5fb8", "#74409c", "#0f6f8a", "#a32636", "#2d6a35", "#4d5566", "#7a4a22"];
export const colorOf = (id: string) => COLORS[Math.max(0, state.household?.people.findIndex((p) => p.id === id) ?? 0) % COLORS.length];
export const Avatar = ({ id, name, size = 40 }: { id: string; name: string; size?: number }) => <span class="avatar" style={{ background: colorOf(id), width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.44}px` }} aria-hidden="true">{name[0]?.toUpperCase()}</span>;

export function Ring({ value, of, children }: { value: number; of: number; children: ComponentChildren }) {
  const c = 2 * Math.PI * 42, [on, setOn] = useState(0), share = of ? value / of : 0;
  useEffect(() => { const f = requestAnimationFrame(() => setOn(share)); return () => cancelAnimationFrame(f); }, [share]);
  return <div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="track" /><circle cx="50" cy="50" r="42" class="fill" stroke-dasharray={c} stroke-dashoffset={c * (1 - on)} style={{ opacity: on ? 1 : 0 }} /></svg><div>{children}</div></div>;
}
export function Count({ to, show }: { to: number; show: (v: number) => string }) {
  const [v, setV] = useState(calm() ? to : 0), from = useRef(0);
  useEffect(() => {
    if (calm()) { setV(to); return; }
    const a = from.current, start = performance.now(); let f = 0;
    const step = (now: number) => { const p = Math.min(1, Math.max(0, now - start) / 700), e = 1 - (1 - p) ** 3; from.current = a + (to - a) * e; setV(from.current); if (p < 1) f = requestAnimationFrame(step); };
    f = requestAnimationFrame(step); return () => cancelAnimationFrame(f);
  }, [to]);
  return <span class="count">{show(v)}</span>;
}
/** Leaves and slices that fall when something is worth celebrating. */
export function celebrate() {
  if (calm()) return;
  const box = document.createElement("div"); box.className = "confetti"; box.setAttribute("aria-hidden", "true");
  const colors = ["#8e1f54", "#d9ea4a", "#e8503f", "#f6922f", "#5fa53a", "#ffbd2e"];
  for (let i = 0; i < 34; i++) { const p = document.createElement("i"); p.className = i % 3 ? "leaf" : "dot"; p.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.4}s;--x:${(Math.random() - 0.5) * 160}px;--r:${(Math.random() - 0.5) * 900}deg;animation-duration:${1.5 + Math.random() * 1.1}s`; box.append(p); }
  box.popover = "manual"; document.body.append(box); box.showPopover(); setTimeout(() => box.remove(), 3400);
}
export function Check({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" class="tick" role="checkbox" aria-checked={on} aria-label={label} onClick={(e) => { e.stopPropagation(); if (!on) navigator.vibrate?.(12); onChange(!on); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.500l4.3 4.300L18.5 8" pathLength={1} /></svg></button>;
}
export const Face = ({ mood }: { mood: number }) => { const c = [0, -5, -2.5, 0, 3.5, 6][mood]; return <svg class="face" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" /><circle class="eye" cx="14" cy="16.5" r="2" /><circle class="eye" cx="26" cy="16.5" r="2" /><path d={`M12.5 ${26 - c / 2}Q20 ${26 + c} 27.5 ${26 - c / 2}`} /></svg>; };
export const moodName = (m: number) => [t("Very bad", "Muy mal"), t("Bad", "Mal"), t("So-so", "Más o menos"), t("Good", "Bien"), t("Very good", "Muy bien")][Math.round(m) - 1];
export function Note({ children, kind = "info" }: { children: ComponentChildren; kind?: "info" | "warn" | "urgent" }) { return <div class={`note ${kind}`} role={kind === "urgent" ? "alert" : undefined}><Icon name={kind === "info" ? "info" : "alert"} size={20} /><div>{children}</div></div>; }
export const NotReviewed = () => <p class="fine">{t("No nutritionist has reviewed these rules yet. This guides meals; it is not medical advice.", "Ningún nutricionista ha revisado estas reglas todavía. Esto orienta la comida; no es consejo médico.")}</p>;
/** Over everything, also over an open sheet: the last thing shown as a popover goes on top. */
export function Toast() { const m = state.toast, ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const d = ref.current!; if (d.matches(":popover-open")) d.hidePopover(); if (m) d.showPopover(); }, [m?.id]);
  return <div ref={ref} popover="manual" class="toasts" role="status" aria-live="polite">{m && <div key={m.id} class={m.bad ? "toast bad" : "toast"}><Icon name={m.bad ? "alert" : "check"} size={18} />{x(m.text)}</div>}</div>;
}
export const LangSwitch = ({ onChange }: { onChange: (l: "en" | "es") => void }) => <div class="lang" role="radiogroup" aria-label="Language / Idioma">{(["es", "en"] as const).map((l) => <button type="button" role="radio" aria-checked={state.lang === l} onClick={() => onChange(l)}>{l === "es" ? "Español" : "English"}</button>)}</div>;
