/** A picture to share. It is drawn on the phone, and it only has what the person picks. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { Progress } from "../engine/progress.ts";
import { MEALS } from "../engine/types.ts";
import { T } from "../engine/i18n.ts";
import { failed, mealsOf, me, n, state, t, toast, x } from "./state.ts";
import { Button, Chips, Choice, Sheet } from "./ui.tsx";
import { Plate } from "./plate.tsx";

const W = 1080, H = 1350, LOOKS = { beet: ["#8e1f54", "#ffffff", "#d9ea4a", "#a83a6e"], lime: ["#d9ea4a", "#2b1322", "#8e1f54", "#c6d835"], night: ["#2b1322", "#ffffff", "#f6922f", "#442338"] } as const;
type Look = keyof typeof LOOKS;
export const periodName = (p: Progress["period"]) => ({ day: t("Today", "Hoy"), week: t("My week", "Mi semana"), month: t("My month", "Mi mes"), year: t("My year", "Mi año") })[p];

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] { const out: string[] = []; let line = ""; for (const w of text.split(" ")) { const next = line ? `${line} ${w}` : w; if (g.measureText(next).width > width && line) { out.push(line); line = w; } else line = next; } return [...out, line]; }
async function draw(c: HTMLCanvasElement, p: Progress, o: { look: Look; name?: string; weight: boolean; plate: SVGElement | null }) {
  await Promise.all(["800 100px Gabarito", "600 40px Figtree"].map((f) => document.fonts.load(f)));
  const g = c.getContext("2d")!, [bg, ink, pop, soft] = LOOKS[o.look], font = (w: number, s: number, f = "Gabarito") => { g.font = `${w} ${s}px ${f}, sans-serif`; };
  c.width = W; c.height = H; g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const k = W / 9; for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? soft : pop; g.beginPath(); g.rect(i * k, 0, k, 96); g.arc(i * k + k / 2, 96, k / 2, 0, Math.PI); g.fill(); } // the market awning
  if (o.plate) {
    const s = o.plate.cloneNode(true) as SVGElement; s.setAttribute("xmlns", "http://www.w3.org/2000/svg"); s.setAttribute("width", "620"); s.setAttribute("height", "620");
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(s).replaceAll("var(--lime, #d9ea4a)", "#d9ea4a")], { type: "image/svg+xml" })), img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; }).finally(() => URL.revokeObjectURL(url)); g.drawImage(img, W - 545, 190, 620, 620);
  }
  g.fillStyle = ink; g.textBaseline = "alphabetic"; font(700, 58); g.fillText(periodName(p.period), 80, 280); if (o.name) { font(600, 40, "Figtree"); g.fillText(o.name, 80, 336); }
  const [big, label] = p.period === "day" || p.mealsDone >= p.activeDays ? [n(p.mealsDone), p.mealsDone === 1 ? t("meal of my menu", "comida de mi menú") : t("meals of my menu", "comidas de mi menú")] : [n(p.activeDays), t("days looking after myself", "días cuidándome")];
  g.fillStyle = pop; font(800, big.length > 3 ? 230 : 330); g.fillText(big, 70, 690); g.fillStyle = ink; font(700, 54); let y = 770; for (const l of wrap(g, label, 480)) { g.fillText(l, 80, y); y += 60; }
  y = 900; const b = p.buckets, room = W - 160, gap = b.length > 12 ? 6 : 14, w = (room - gap * (b.length - 1)) / b.length; // one bar per day, without numbers
  b.forEach((q, i) => { const h = Math.max(12, (q.done / (q.planned || 1)) * 120); g.fillStyle = soft; g.beginPath(); g.roundRect(80 + i * (w + gap), y, w, 120, Math.min(12, w / 2)); g.fill(); if (!q.done) return; g.fillStyle = pop; g.beginPath(); g.roundRect(80 + i * (w + gap), y + 120 - h, w, h, Math.min(12, w / 2)); g.fill(); });
  g.fillStyle = ink; font(700, 56); y = 1108; for (const l of wrap(g, x(p.message), room)) { g.fillText(l, 80, y); y += 66; }
  font(600, 36, "Figtree"); const bits = [p.streak > 1 ? t(`${p.streak} days in a row`, `${p.streak} días seguidos`) : "", o.weight && p.weight ? `${p.weight.change > 0 ? "+" : ""}${n(p.weight.change, 1)} kg` : ""].filter(Boolean); g.fillText(bits.join("   "), 80, H - 64);
}

export function ShareSheet({ progress: p, onClose }: { progress: Progress; onClose: () => void }) {
  const m = me()!, canvas = useRef<HTMLCanvasElement>(null), plate = useRef<HTMLDivElement>(null), [look, setLook] = useState<Look>("beet"), [show, setShow] = useState<string[]>([]), v = state.plan;
  const dish = v && MEALS.flatMap((k) => mealsOf(m.profile.name, Math.min(v.day, v.plan.days.length)).filter((y) => y.meal === k)).find((y) => y.meal === "lunch")?.dish;
  useEffect(() => { draw(canvas.current!, p, { look, name: show.includes("name") ? m.profile.name : undefined, weight: show.includes("weight"), plate: plate.current!.querySelector("svg") }).catch(failed); }, [look, show.join(), state.lang]);
  const file = () => new Promise<File>((ok, bad) => canvas.current!.toBlob((b) => (b ? ok(new File([b], `${t("my-progress", "mi-progreso")}-${p.to}.png`, { type: "image/png" })) : bad(new Error("no image"))), "image/png"));
  const save = (f: File) => { const a = document.createElement("a"), url = URL.createObjectURL(f); a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); toast(T("Picture saved.", "Imagen guardada.")); };
  const share = async () => { try { const f = await file(); if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }); else save(f); } catch (e) { if ((e as Error).name !== "AbortError") failed(e); } };
  return <Sheet title={t("Share your progress", "Compartir tu progreso")} onClose={onClose} foot={<div class="pair"><Button kind="soft" onClick={async () => save(await file())}>{t("Save picture", "Guardar imagen")}</Button><Button icon="share" onClick={share}>{t("Share", "Compartir")}</Button></div>}><div class="stack">
    <canvas ref={canvas} class="card" role="img" aria-label={t(`Picture with ${p.mealsDone} meals done. ${x(p.message)}`, `Imagen con ${p.mealsDone} comidas hechas. ${x(p.message)}`)} /><div ref={plate} hidden>{dish && <Plate still id={dish.recipe} name={dish.name.en} foods={dish.ingredients} kind={dish.kind} />}</div>
    <Choice label={t("Color", "Color")} value={look} onChange={setLook} options={[{ value: "beet", label: t("Beetroot", "Betarraga") }, { value: "lime", label: t("Lime", "Limón") }, { value: "night", label: t("Night", "Noche") }]} />
    <Chips label={t("What to include", "Qué incluir")} value={show} onChange={setShow} options={[{ value: "name", label: t("My name", "Mi nombre") }, ...(p.weight && p.weight.points.length > 1 ? [{ value: "weight", label: t("Weight change", "Cambio de peso") }] : [])]} />
    <p class="fine">{t("It never includes conditions, tests, symptoms or what you write in the diary. Your weight only goes in if you turn it on.", "Nunca incluye condiciones, exámenes, molestias ni lo que escribes en el diario. Tu peso solo va si lo activas.")}</p></div></Sheet>;
}
