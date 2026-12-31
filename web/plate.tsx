/**
 * Every dish is drawn from its own ingredients, seen from above: what is on the plate is what the recipe has.
 * Same recipe, same drawing.
 */
import type { ComponentChildren, JSX } from "preact";

export interface PlateFood { food: string; grams: number }
type Draw = (x: number, y: number, r: number, rnd: () => number) => JSX.Element;
type Kind = "grain" | "piece" | "leaf" | "main" | "liquid" | "drink";
interface Look { kind: Kind; n: number; size: number; draw: Draw }

const rng = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; }; };
const turn = (x: number, y: number, a: number) => `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(0)})`;
const f = (x: number) => +x.toFixed(1);

/** Soft irregular outline, for leaves, mounds and fillets. */
function blob(r: number, rnd: () => number, points = 8, wobble = 0.18, sx = 1, sy = 1): string {
  const ps = Array.from({ length: points }, (_, i) => { const a = (i / points) * Math.PI * 2, q = r * (1 - wobble + rnd() * wobble * 2); return [Math.cos(a) * q * sx, Math.sin(a) * q * sy]; });
  const mid = (i: number) => { const a = ps[i % points], b = ps[(i + 1) % points]; return [f((a[0] + b[0]) / 2), f((a[1] + b[1]) / 2)]; };
  return `M${mid(points - 1)}` + ps.map((p, i) => `Q${f(p[0])} ${f(p[1])} ${mid(i)}`).join("") + "Z";
}

const mound = (base: string, grain: string, light: string, shape: "long" | "round" | "bean" = "long", scale = 1): Draw => (x, y, r, rnd) => {
  const n = Math.round((shape === "long" ? 60 : 38) / scale);
  return <g transform={turn(x, y, rnd() * 360)}><path d={blob(r, rnd, 10, 0.08)} fill={base} />
    {Array.from({ length: n }, () => { const a = rnd() * 6.28, q = Math.sqrt(rnd()) * r * 0.93, c = rnd() < 0.5 ? grain : light, s = scale * (0.85 + rnd() * 0.3);
      return shape === "long" ? <rect x={-3.2 * s} y={-1.1 * s} width={6.4 * s} height={2.2 * s} rx={1.1 * s} fill={c} transform={turn(Math.cos(a) * q, Math.sin(a) * q, rnd() * 180)} />
        : shape === "round" ? <circle cx={f(Math.cos(a) * q)} cy={f(Math.sin(a) * q)} r={f(2.5 * s)} fill={c} /> : <ellipse rx={f(3.9 * s)} ry={f(2.5 * s)} fill={c} transform={turn(Math.cos(a) * q, Math.sin(a) * q, rnd() * 180)} />; })}</g>;
};
const slice = (skin: string, flesh: string, inside?: (r: number) => ComponentChildren): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><circle r={r} fill={skin} /><circle r={r * 0.86} fill={flesh} />{inside?.(r)}</g>;
const spokes = (n: number, color: string, w = 0.06) => (r: number) => Array.from({ length: n }, (_, i) => <rect x={-r * w} y={-r * 0.8} width={r * w * 2} height={r * 0.7} fill={color} transform={`rotate(${(i * 360) / n})`} />);
const seeds = (n: number, color: string, at = 0.45, sx = 0.07, sy = 0.14) => (r: number) => Array.from({ length: n }, (_, i) => <ellipse cx={0} cy={-r * at} rx={r * sx} ry={r * sy} fill={color} transform={`rotate(${(i * 360) / n})`} />);
const leaf = (color: string, light: string, vein: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={blob(r, rnd, 11, 0.2, 1.15, 0.82)} fill={color} /><path d={blob(r * 0.72, rnd, 9, 0.2, 1.15, 0.75)} fill={light} /><path d={`M${f(-r)} 0Q0 ${f(-r * 0.2)} ${f(r)} 0`} fill="none" stroke={vein} stroke-width={r * 0.09} stroke-linecap="round" /></g>;
const chunk = (dark: string, top: string, rough = false): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 90)}><rect x={-r} y={-r * 0.8} width={r * 2} height={r * 1.75} rx={r * (rough ? 0.6 : 0.3)} fill={dark} /><rect x={-r} y={-r * 0.95} width={r * 2} height={r * 1.6} rx={r * (rough ? 0.6 : 0.3)} fill={top} /></g>;
const wedge = (skin: string, flesh: string, dots?: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={`M${f(-r)} 0A${f(r)} ${f(r)} 0 0 0 ${f(r)} 0Z`} fill={skin} /><path d={`M${f(-r * 0.82)} 0A${f(r * 0.82)} ${f(r * 0.82)} 0 0 0 ${f(r * 0.82)} 0Z`} fill={flesh} />{dots && [-0.4, 0, 0.4].map((q) => <ellipse cx={r * q} cy={r * 0.34} rx={r * 0.055} ry={r * 0.1} fill={dots} />)}</g>;
const strip = (dark: string, top: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 180)}><rect x={-r * 1.5} y={-r * 0.32} width={r * 3} height={r * 0.75} rx={r * 0.25} fill={dark} /><rect x={-r * 1.5} y={-r * 0.42} width={r * 3} height={r * 0.64} rx={r * 0.25} fill={top} /></g>;
const fillet = (edge: string, body: string, line: string, grill = false): Draw => (x, y, r, rnd) => <g transform={turn(x, y, -28 + rnd() * 30)}><path d={blob(r, rnd, 9, 0.07, 1.35, 0.78)} fill={edge} /><path d={blob(r * 0.9, rnd, 9, 0.06, 1.35, 0.78)} fill={body} transform="translate(0 -1.5)" />
  {[-0.7, -0.25, 0.2, 0.65].map((q) => <path d={grill ? `M${f(r * q - 4)} ${f(-r * 0.45)}L${f(r * q + 5)} ${f(r * 0.4)}` : `M${f(r * q)} ${f(-r * 0.45)}Q${f(r * (q + 0.22))} 0 ${f(r * q)} ${f(r * 0.45)}`} stroke={line} stroke-width={grill ? 3 : 1.8} fill="none" stroke-linecap="round" />)}</g>;
const drumstick: Draw = (x, y, r, rnd) => <g transform={turn(x, y, -35 + rnd() * 25)}><rect x={r * 0.7} y={-r * 0.14} width={r * 1.1} height={r * 0.28} rx={r * 0.14} fill="#f2d9ae" /><circle cx={r * 1.78} cy={-r * 0.14} r={r * 0.2} fill="#f2d9ae" /><circle cx={r * 1.78} cy={r * 0.14} r={r * 0.2} fill="#f2d9ae" /><path d={`M${f(-r)} 0C${f(-r)} ${f(-r)} ${f(r * 0.3)} ${f(-r * 0.95)} ${f(r)} ${f(-r * 0.22)}V${f(r * 0.22)}C${f(r * 0.3)} ${f(r * 0.95)} ${f(-r)} ${f(r)} ${f(-r)} 0Z`} fill="#a4521b" /><path d={`M${f(-r * 0.85)} ${f(-r * 0.1)}C${f(-r * 0.8)} ${f(-r * 0.8)} ${f(r * 0.2)} ${f(-r * 0.75)} ${f(r * 0.8)} ${f(-r * 0.16)}C${f(r * 0.2)} ${f(r * 0.3)} ${f(-r * 0.6)} ${f(r * 0.4)} ${f(-r * 0.85)} ${f(-r * 0.1)}Z`} fill="#c97228" /><path d={`M${f(-r * 0.6)} ${f(-r * 0.3)}Q${f(-r * 0.2)} ${f(-r * 0.62)} ${f(r * 0.2)} ${f(-r * 0.45)}`} stroke="#eda75a" stroke-width={r * 0.1} fill="none" stroke-linecap="round" /></g>;
const friedEgg: Draw = (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={blob(r, rnd, 9, 0.14)} fill="#f0e6d2" transform="translate(0 1.5)" /><path d={blob(r * 0.97, rnd, 9, 0.12)} fill="#fffdf7" /><circle r={r * 0.42} fill="#f59f13" /><circle r={r * 0.36} fill="#ffbd2e" cy={-0.8} /><ellipse cx={-r * 0.12} cy={-r * 0.16} rx={r * 0.1} ry={r * 0.06} fill="#fff0c2" /></g>;
const marraqueta: Draw = (x, y, r, rnd) => <g transform={turn(x, y, -20 + rnd() * 25)}>{[[-0.58, 0.05], [0.58, 0.05]].map(([a, b]) => <g transform={`translate(${f(r * a)} ${f(r * b)})`}><ellipse rx={r * 0.68} ry={r * 0.78} fill="#b06a2a" /><ellipse rx={r * 0.62} ry={r * 0.7} cy={-1.5} fill="#dd9d52" /><path d={`M0 ${f(-r * 0.55)}Q${f(r * 0.12)} 0 0 ${f(r * 0.5)}`} stroke="#f7d9a2" stroke-width={r * 0.2} stroke-linecap="round" fill="none" /></g>)}</g>;
const loaf = (crust: string, crumb: string, dot: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, -15 + rnd() * 30)}><rect x={-r * 0.95} y={-r * 0.75} width={r * 1.9} height={r * 1.65} rx={r * 0.32} fill={crust} /><rect x={-r * 0.95} y={-r * 0.88} width={r * 1.9} height={r * 1.6} rx={r * 0.32} fill={crust} /><rect x={-r * 0.8} y={-r * 0.74} width={r * 1.6} height={r * 1.32} rx={r * 0.24} fill={crumb} />{Array.from({ length: 12 }, () => <circle cx={f((rnd() - 0.5) * r * 1.35)} cy={f((rnd() - 0.5) * r * 1.05 - r * 0.08)} r={f(0.7 + rnd() * 0.9)} fill={dot} />)}</g>;
const avocado: Draw = (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={`M0 ${f(-r * 1.15)}C${f(r * 0.6)} ${f(-r * 1.1)} ${f(r * 0.9)} ${f(-r * 0.1)} ${f(r * 0.85)} ${f(r * 0.3)}A${f(r * 0.85)} ${f(r * 0.8)} 0 0 1 ${f(-r * 0.85)} ${f(r * 0.3)}C${f(-r * 0.9)} ${f(-r * 0.1)} ${f(-r * 0.6)} ${f(-r * 1.1)} 0 ${f(-r * 1.15)}Z`} fill="#3f5a1e" /><path d={`M0 ${f(-r)}C${f(r * 0.5)} ${f(-r * 0.95)} ${f(r * 0.75)} 0 ${f(r * 0.7)} ${f(r * 0.3)}A${f(r * 0.7)} ${f(r * 0.66)} 0 0 1 ${f(-r * 0.7)} ${f(r * 0.3)}C${f(-r * 0.75)} 0 ${f(-r * 0.5)} ${f(-r * 0.95)} 0 ${f(-r)}Z`} fill="#cfe07a" /><circle cy={r * 0.3} r={r * 0.36} fill="#7a4a22" /><circle cx={-r * 0.1} cy={r * 0.2} r={r * 0.1} fill="#b27c48" /></g>;
const floret: Draw = (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><rect x={-r * 0.2} y={0} width={r * 0.4} height={r} rx={r * 0.15} fill="#a9cc77" />{[[-0.5, 0], [0.5, 0], [0, -0.5], [-0.3, -0.35], [0.32, -0.32], [0, 0]].map(([a, b], i) => <circle cx={r * a} cy={r * b} r={r * 0.46} fill={i % 2 ? "#4f9440" : "#3b7a33"} />)}</g>;
const strawberry: Draw = (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={`M0 ${f(r)}C${f(-r * 1.1)} ${f(r * 0.2)} ${f(-r * 0.9)} ${f(-r * 0.8)} 0 ${f(-r * 0.6)}C${f(r * 0.9)} ${f(-r * 0.8)} ${f(r * 1.1)} ${f(r * 0.2)} 0 ${f(r)}Z`} fill="#d92f3a" />{[[-0.4, -0.2], [0.35, -0.25], [0, 0.1], [-0.25, 0.4], [0.28, 0.35]].map(([a, b]) => <ellipse cx={r * a} cy={r * b} rx={r * 0.06} ry={r * 0.1} fill="#ffd97a" />)}<path d={blob(r * 0.4, rnd, 7, 0.4, 1.3, 0.6)} transform={`translate(0 ${f(-r * 0.65)})`} fill="#4f9440" /></g>;
const grapes: Draw = (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}>{[[-0.5, -0.4], [0, -0.45], [0.5, -0.4], [-0.27, 0.05], [0.27, 0.05], [0, 0.5]].map(([a, b]) => <g transform={`translate(${f(r * a)} ${f(r * b)})`}><circle r={r * 0.32} fill="#6b2a63" /><circle r={r * 0.09} cx={-r * 0.1} cy={-r * 0.1} fill="#c58bbd" /></g>)}</g>;
const noodles = (color: string, light: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={blob(r, rnd, 10, 0.06)} fill={color} />{Array.from({ length: 13 }, (_, i) => { const q = r * (0.2 + (i % 5) * 0.17), a = rnd() * 360; return <path d={`M${f(-q)} 0A${f(q)} ${f(q * 0.8)} 0 0 1 ${f(q)} ${f(rnd() * 5)}`} stroke={i % 3 ? light : "#c98f32"} stroke-width={2.6} fill="none" stroke-linecap="round" transform={`rotate(${f(a)})`} />; })}</g>;
const dollop = (base: string, light: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={blob(r, rnd, 9, 0.1)} fill={base} /><path d={`M${f(-r * 0.55)} 0A${f(r * 0.5)} ${f(r * 0.45)} 0 1 1 ${f(r * 0.1)} ${f(r * 0.4)}`} fill="none" stroke={light} stroke-width={r * 0.2} stroke-linecap="round" /></g>;
const roll = (filling: string): Draw => (x, y, r) => <g transform={turn(x, y, 0)}><circle r={r} fill="#20302b" /><circle r={r * 0.85} fill="#fbf8f0" /><circle r={r * 0.4} fill={filling} /><rect x={-r * 0.1} y={-r * 0.34} width={r * 0.4} height={r * 0.66} rx={2} fill="#9fc254" /></g>;
const hotDog = (meat: string): Draw => (x, y, r) => <g transform={turn(x, y, -22)}><rect x={-r * 1.5} y={-r * 0.75} width={r * 3} height={r * 1.5} rx={r * 0.7} fill="#c07d36" /><rect x={-r * 1.45} y={-r * 0.72} width={r * 2.9} height={r * 1.32} rx={r * 0.62} fill="#e6b06a" /><rect x={-r * 1.62} y={-r * 0.3} width={r * 3.24} height={r * 0.6} rx={r * 0.3} fill={meat} />
  <path d={Array.from({ length: 9 }, (_, i) => `${i ? "L" : "M"}${f(-r * 1.2 + i * r * 0.3)} ${f(i % 2 ? r * 0.2 : -r * 0.2)}`).join("")} stroke="#b4cf5a" stroke-width={r * 0.24} fill="none" stroke-linejoin="round" stroke-linecap="round" />{[-1, -0.5, 0, 0.5, 1].map((q) => <rect x={r * q - 2} y={-r * 0.08} width={r * 0.17} height={r * 0.17} rx={1} fill="#dc3a2f" />)}</g>;
const nut = (dark: string, light: string): Draw => (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={blob(r, rnd, 7, 0.16, 1.2, 0.85)} fill={dark} /><path d={`M${f(-r * 0.8)} 0Q${f(-r * 0.2)} ${f(-r * 0.4)} 0 0T${f(r * 0.8)} 0`} stroke={light} stroke-width={r * 0.24} fill="none" stroke-linecap="round" /></g>;

const L = (kind: Kind, n: number, size: number, draw: Draw): Look => ({ kind, n, size, draw });
const LOOKS: Record<string, Look> = {
  tomato: L("piece", 4, 12, slice("#c92a24", "#e8503f", (r) => [...seeds(3, "#f7b58a", 0.45, 0.2, 0.24)(r), ...seeds(3, "#c92a24", 0.45, 0.07, 0.1)(r)])),
  onion: L("piece", 3, 9, slice("#b98bb5", "#f3e7f1", (r) => <circle r={r * 0.5} fill="none" stroke="#c9a5c5" stroke-width={1.3} />)), carrot: L("piece", 5, 8.5, slice("#df6d14", "#f6922f", (r) => <circle r={r * 0.4} fill="#ffb45e" />)),
  potato: L("piece", 5, 12, chunk("#cf9c3f", "#f5d27c", true)), lettuce: L("leaf", 4, 19, leaf("#5fa53a", "#9bcf5c", "#dcefac")), cabbage: L("leaf", 4, 17, leaf("#9dc27a", "#d3e6b0", "#f4f9e4")), broccoli: L("piece", 3, 14, floret),
  squash: L("piece", 4, 12, chunk("#cf6b10", "#f79a2a")), zucchini: L("piece", 5, 11, slice("#3b7a33", "#dcebb0", seeds(6, "#b5cf7c"))), spinach: L("leaf", 5, 14, leaf("#2d6a35", "#468f45", "#a7cf8a")), chard: L("leaf", 4, 16, leaf("#22602f", "#3f8a42", "#e05a70")),
  beetroot: L("piece", 4, 12, slice("#6d1240", "#a3265f", (r) => <circle r={r * 0.5} fill="none" stroke="#cf5c8f" stroke-width={1.6} />)), cucumber: L("piece", 5, 11.5, slice("#2f7a3b", "#d5ecb4", seeds(7, "#a5cb82"))), corn: L("grain", 1, 19, mound("#e0a512", "#fbc92f", "#ffe07a", "round")),
  garlic: L("piece", 0, 6, chunk("#e3d9c4", "#fbf5e8", true)), green_bean: L("piece", 7, 9, strip("#2f7a3b", "#5fae4c")), mushroom: L("piece", 4, 11, (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><path d={`M${f(-r)} 0A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0Q${f(r * 0.6)} ${f(r * 0.35)} ${f(r * 0.3)} ${f(r * 0.1)}V${f(r * 0.8)}H${f(-r * 0.3)}V${f(r * 0.1)}Q${f(-r * 0.6)} ${f(r * 0.35)} ${f(-r)} 0Z`} fill="#c7a887" /><path d={`M${f(-r * 0.8)} ${f(-r * 0.08)}A${f(r * 0.8)} ${f(r * 0.76)} 0 0 1 ${f(r * 0.8)} ${f(-r * 0.08)}Z`} fill="#f1e3d0" /></g>),
  apple: L("piece", 4, 15, wedge("#c8242f", "#fff1d6", "#6b3a1c")), banana: L("piece", 6, 10.5, slice("#edc53d", "#fff1bd", seeds(3, "#d6ad58", 0.25, 0.06, 0.1))), orange: L("piece", 3, 16, slice("#e8790f", "#ffb03a", spokes(8, "#fff0cf", 0.035))), lemon: L("piece", 1, 13, slice("#d9b900", "#fff06b", spokes(8, "#fffbd8", 0.045))), pear: L("piece", 4, 15, wedge("#9db52f", "#fbf7dc", "#6b3a1c")),
  avocado: L("piece", 2, 16, avocado), strawberry: L("piece", 5, 12, strawberry), peach: L("piece", 4, 15, wedge("#e0622b", "#ffc36b")), grape: L("piece", 2, 19, grapes), watermelon: L("piece", 2, 26, wedge("#2d7a3b", "#ef4351", "#2a1420")), melon: L("piece", 3, 22, wedge("#7fa651", "#ffc885")),
  lentils: L("grain", 1, 33, mound("#7a4a22", "#9c6633", "#c08a4e", "round")), beans: L("grain", 1, 33, mound("#b9835a", "#e9cfae", "#f7e6cd", "bean", 1.25)), chickpeas: L("grain", 1, 31, mound("#c1892e", "#e9bd66", "#f7d894", "round", 1.5)),
  rice: L("grain", 1, 33, mound("#ece4d2", "#ffffff", "#f8f2e4")), pasta: L("grain", 1, 34, noodles("#d9a441", "#f7d078")), oats: L("grain", 1, 30, mound("#cfae7b", "#eedbb4", "#dcc08f", "bean")), quinoa: L("grain", 1, 32, mound("#c9ac74", "#f4e3b9", "#e0c68c", "round", 0.75)),
  marraqueta: L("main", 1, 27, marraqueta), wholemeal_bread: L("main", 2, 22, loaf("#8a5426", "#cf9c62", "#8a5426")), hot_dog_bun: L("main", 1, 27, hotDog("#b9472f")),
  chicken_breast: L("main", 1, 28, fillet("#b87a35", "#efc88a", "#a2621f", true)), chicken_thigh: L("main", 1, 25, drumstick), ground_beef: L("grain", 1, 25, mound("#5f311c", "#82482b", "#a5653f", "bean", 1.1)), beef_round: L("main", 1, 29, fillet("#4a2114", "#7d3f28", "#3a180e", true)), pork: L("main", 1, 28, fillet("#a9653a", "#e2a97d", "#a55d30", true)), frankfurter: L("piece", 0, 12, strip("#93351f", "#c6533a")),
  salmon: L("main", 1, 28, fillet("#d4602f", "#fb9266", "#ffd2b8")), hake: L("main", 1, 28, fillet("#c9b795", "#fdf6e6", "#dccbaa")), pomfret: L("main", 1, 28, fillet("#a8a08c", "#f3ecda", "#cfc4aa")), tuna: L("piece", 5, 11, chunk("#a9705a", "#dfae97", true)), mackerel: L("main", 2, 19, (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><circle r={r} fill="#8a4c20" /><circle r={r * 0.9} cy={-1.5} fill="#bf7a3a" />{Array.from({ length: 9 }, () => <circle cx={f((rnd() - 0.5) * r * 1.2)} cy={f((rnd() - 0.5) * r * 1.2)} r={1.6} fill="#7fae4a" />)}</g>),
  egg: L("main", 1, 23, friedEgg), tofu: L("piece", 5, 11, chunk("#d8b983", "#fdf3dc")), quesillo: L("piece", 3, 13, chunk("#d9d5cb", "#ffffff")), gouda: L("piece", 3, 13, chunk("#d99a16", "#ffcf52")), hummus: L("grain", 1, 24, dollop("#d9b26d", "#f3d9a2")), yogurt: L("liquid", 1, 40, dollop("#fffdf8", "#ece6f0")),
  semi_milk: L("drink", 1, 1, () => <g />), almond_drink: L("drink", 1, 1, () => <g />), walnut: L("piece", 5, 7, nut("#8a5426", "#d8a467")), peanut: L("piece", 7, 5.5, nut("#c98a3f", "#f3cf94")), chia: L("piece", 14, 1.6, (x, y, r) => <circle cx={f(x)} cy={f(y)} r={r} fill="#3a2a33" />),
  tomato_sauce: L("grain", 1, 18, dollop("#b8281c", "#e25a3f")), pound_cake: L("main", 1, 26, loaf("#a4611f", "#f8d584", "#e6b659")), jelly: L("piece", 5, 13, chunk("#a30f3a", "#ea3b64")), nori: L("piece", 0, 9, chunk("#17241f", "#2b4038")), mayonnaise: L("piece", 0, 11, dollop("#f0dfa4", "#fffbe6")),
  olive_oil: L("piece", 0, 12, (x, y, r) => <g transform={turn(x, y, 0)}><path d={`M0 ${f(-r)}C${f(r)} ${f(r * 0.1)} ${f(r * 0.7)} ${f(r)} 0 ${f(r)}S${f(-r)} ${f(r * 0.1)} 0 ${f(-r)}Z`} fill="#a9a21c" /><circle cx={-r * 0.2} cy={r * 0.4} r={r * 0.2} fill="#e9e27c" /></g>),
  salt: L("piece", 0, 10, (x, y, r, rnd) => <g transform={turn(x, y, 0)}>{Array.from({ length: 14 }, () => <rect x={f((rnd() - 0.5) * r * 2)} y={f((rnd() - 0.5) * r * 2)} width={2.6} height={2.6} rx={0.6} fill="#b9b3c4" />)}</g>),
};
LOOKS.sunflower_oil = { ...LOOKS.olive_oil, draw: (x, y, r) => <g transform={turn(x, y, 0)}><path d={`M0 ${f(-r)}C${f(r)} ${f(r * 0.1)} ${f(r * 0.7)} ${f(r)} 0 ${f(r)}S${f(-r)} ${f(r * 0.1)} 0 ${f(-r)}Z`} fill="#e8b41e" /><circle cx={-r * 0.2} cy={r * 0.4} r={r * 0.2} fill="#ffe895" /></g> };
for (const x of ["yogurt", "quesillo", "gouda"]) LOOKS[`${x}_lf`] = LOOKS[x];
LOOKS.milk_lf = LOOKS.semi_milk;
const FRIES = L("piece", 9, 9, strip("#d49a26", "#fbd564"));
const OMELETTE = L("main", 1, 29, (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><circle r={r} fill="#c98a1e" /><circle r={r * 0.94} cy={-1.5} fill="#f9d364" />{Array.from({ length: 10 }, (_, i) => { const a = rnd() * 6.28, q = Math.sqrt(rnd()) * r * 0.72; return <ellipse rx={r * 0.15} ry={r * 0.09} fill={i % 2 ? "#4f9440" : "#e0a63a"} transform={turn(Math.cos(a) * q, Math.sin(a) * q, rnd() * 180)} />; })}<path d={`M0 0L${f(r)} ${f(-r * 0.1)}`} stroke="#c98a1e" stroke-width="2" /></g>);
const BOILED = L("piece", 2, 15, (x, y, r, rnd) => <g transform={turn(x, y, rnd() * 360)}><ellipse rx={r * 0.8} ry={r} fill="#e4dccb" /><ellipse rx={r * 0.74} ry={r * 0.93} cy={-0.8} fill="#fffdf7" /><circle r={r * 0.42} cy={r * 0.1} fill="#ffbd2e" /></g>);
const lookOf = (food: string): Look | undefined => LOOKS[food] ?? (food.startsWith("prep_") ? LOOKS.pasta : undefined);

type Vessel = "plate" | "bowl" | "soup" | "clay" | "tray" | "bag";
function vesselOf(name: string, foods: PlateFood[], kind: string): Vessel {
  if (kind === "order" || kind === "delivery") return "bag";
  const n = name.toLowerCase();
  if (foods.some((x) => x.food.startsWith("prep_"))) return /corn pie|cottage pie/.test(n) ? "clay" : "tray";
  if (/soup|cream|cazuela/.test(n)) return "soup";
  if (/oat|smoothie|rice pudding|quinoa with milk|beans with|stew/.test(n) || (foods.some((x) => /^yogurt/.test(x.food) && x.grams >= 80) && !foods.some((x) => ["marraqueta", "wholemeal_bread"].includes(x.food)))) return "bowl";
  return "plate";
}
const SOUP: [RegExp, string, string][] = [[/lentil/, "#a8652b", "#c98544"], [/squash/, "#e58a1f", "#f7ac4c"], [/./, "#dba544", "#efc56f"]];

/** `name` is the English name: it says whether it goes in a bowl, a plate or a box. */
export function Plate({ id, name, foods, kind = "cook", still }: { id: string; name: string; foods: PlateFood[]; kind?: string; still?: boolean }) {
  const rnd = rng(id), vessel = vesselOf(name, foods, kind), low = name.toLowerCase();
  const seen = foods.filter((x) => { const l = lookOf(x.food); return l && l.kind !== "drink" && l.n > 0 && !(x.food === "onion" && foods.length > 4); });
  const drink = !/cream|mash/.test(low) && foods.find((x) => (["semi_milk", "milk_lf", "almond_drink"].includes(x.food) || (vessel === "plate" && /^yogurt/.test(x.food))) && x.grams >= 100);
  const sushi = foods.some((x) => x.food === "nori"), completo = foods.some((x) => x.food === "hot_dog_bun");
  const layers: JSX.Element[] = [], add = (z: number, el: ComponentChildren) => layers.push(<g class="drop" data-z={z} style={still ? undefined : { animationDelay: `${120 + layers.length * 70}ms` }}>{el}</g>);
  const R = vessel === "plate" ? 62 : 54, wet = vessel === "bowl" || vessel === "soup";

  if (vessel === "bag") add(0, <g transform="translate(100 104)"><path d="M-42 -34H42L48 52H-48Z" fill="#b98247" /><path d="M-42 -34H42L36 -46H-36Z" fill="#8f5f2e" /><path d="M-42 -34H0L-6 52H-48Z" fill="#cf9a5b" /><path d="M-18 -46Q-18 -70 0 -70T18 -46" stroke="#8f5f2e" stroke-width="5" fill="none" /><circle cy="10" r="19" fill="var(--lime, #d9ea4a)" /><path d="M-7 1V9Q-7 13 -4 13V21M-4 1V9M-1 1V9Q-1 13 -4 13M7 21V1Q1 5 3 13H7" stroke="#2b1322" stroke-width="2.2" fill="none" stroke-linecap="round" /></g>);
  else if (kind === "out") add(1, <g transform="translate(100 100)"><circle r="40" fill="#f6922f" /><circle r="26" fill="#ffbd2e" />{Array.from({ length: 10 }, (_, i) => <path d="M-3.500 -34L0 -58L3.500 -34Z" fill="#f6922f" transform={turn(0, 0, i * 36)} />)}<path d="M-13 -14V-2Q-13 5 -8 5V16M-8 -14V-2M-3 -14V-2Q-3 5 -8 5M11 16V-14Q2 -8 5 5H11" stroke="#2b1322" stroke-width="3.400" fill="none" stroke-linecap="round" stroke-linejoin="round" /></g>);
  else if (sushi) { const fill = foods.some((x) => x.food === "tuna") ? "#dfae97" : "#efc88a"; [[-26, -28], [0, -32], [26, -28], [-34, 2], [-9, 0], [17, 0], [-22, 30], [5, 31]].forEach(([x, y]) => add(1, roll(fill)(100 + x, 100 + y, 13.5, rnd))); add(2, LOOKS.lemon.draw(137, 128, 11, rnd)); }
  else if (completo) { add(1, hotDog(foods.some((x) => x.food === "frankfurter") ? "#b9472f" : "#efc88a")(100, 100, 32, rnd)); }
  else if (vessel === "clay" || vessel === "tray") {
    const pie = vessel === "clay", red = /lasagna|bologn|boloñ/i.test(name);
    add(0, pie ? <g><circle cx="100" cy="100" r="50" fill="#e0a63a" />{Array.from({ length: 22 }, () => { const a = rnd() * 6.28, q = Math.sqrt(rnd()) * 45; return <ellipse rx={3 + rnd() * 6} ry={2 + rnd() * 3} fill={rnd() < 0.6 ? "#b9701f" : "#f6cb68"} opacity=".8" transform={turn(100 + Math.cos(a) * q, 100 + Math.sin(a) * q, rnd() * 180)} />; })}</g>
      : /omelette/.test(low) ? <g transform="translate(100 100)"><circle r="38" fill="#c98a1e" /><circle r="35" cy="-2" fill="#f7cf5e" />{Array.from({ length: 9 }, () => { const a = rnd() * 6.28, q = rnd() * 26; return <ellipse rx="6" ry="4" fill="#e0a63a" transform={turn(Math.cos(a) * q, Math.sin(a) * q, rnd() * 180)} />; })}</g>
      : /chicken: |roast/.test(low) ? drumstick(94, 102, 31, rnd) : /wok|gohan|saltado/.test(low) ? <g>{LOOKS.rice.draw(88, 104, 32, rnd)}{LOOKS.carrot.draw(122, 90, 8, rnd)}{(/salm/.test(low) ? LOOKS.salmon : /saltado/.test(low) ? LOOKS.beef_round : LOOKS.chicken_breast).draw(112, 112, 17, rnd)}{LOOKS.avocado.draw(94, 78, 12, rnd)}</g>
      : <g>{noodles("#d9a441", "#f7d078")(100, 100, 38, rnd)}{(red || /beef|carne/i.test(name)) && dollop("#b8281c", "#e25a3f")(98, 98, 19, rnd)}</g>);
    if (foods.some((x) => x.food === "lettuce")) { add(1, LOOKS.lettuce.draw(148, 142, 14, rnd)); add(1, LOOKS.tomato.draw(137, 153, 9, rnd)); }
  } else {
    if (wet) {
      const [, c, l] = vessel === "soup" ? SOUP.find(([re]) => re.test(low))! : [0, foods.some((x) => /^yogurt/.test(x.food)) ? "#fffdf8" : /smoothie/.test(low) ? "#dcc08f" : /stew|beans with/.test(low) ? "#c06a2a" : "#fbf5e8", "#ffffff"];
      add(0, <g><circle cx="100" cy="100" r="56" fill={c} /><path d="M62 82A44 44 0 0 1 96 57" stroke={l} stroke-width="5" fill="none" stroke-linecap="round" /></g>);
    }
    // One place per food: grains and main pieces take more of the circle, small things less.
    const items = seen.filter((x) => !/^yogurt/.test(x.food)).slice(0, 6), order: Kind[] = ["grain", "leaf", "piece", "main", "liquid", "drink"];
    const sized = items.map((x) => ({ ...x, l: x.food === "potato" && /fries/.test(low) ? FRIES : x.food === "egg" && /omelette/.test(low) ? OMELETTE : /^(egg)$/.test(x.food) && /boiled/.test(low) ? BOILED : lookOf(x.food)! })), room = (k: Kind) => (k === "grain" || k === "main" ? 1.5 : 1), all = sized.reduce((s, x) => s + room(x.l.kind), 0);
    let at = rnd() * 6.28; const shrink = (sized.length > 4 ? 0.95 : sized.length < 3 ? 1.3 : 1.14) * (wet ? 0.92 : 1);
    const spots = sized.map((x) => { const w = (room(x.l.kind) / all) * 6.28, a = at + w / 2; at += w; const d = sized.length === 1 ? 0 : sized.length === 2 ? R * 0.44 : R * 0.56; return { ...x, w, x: 100 + Math.cos(a) * d, y: 100 + Math.sin(a) * d }; });
    for (const s of spots.sort((a, b) => order.indexOf(a.l.kind) - order.indexOf(b.l.kind))) {
      const { l } = s, r = l.size * shrink * (wet && l.kind !== "piece" ? 0.78 : 1), n = Math.max(1, Math.round(l.n * (s.grams < 50 && l.n > 4 ? 0.7 : 1))), loose = s.food === "chia";
      add(order.indexOf(l.kind), n === 1 ? l.draw(s.x, s.y, r, rnd) : Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 6.28 + rnd() * 0.5, q = loose ? Math.sqrt(rnd()) * 48 : Math.min(r * (n > 3 ? 1.35 : 0.95), 19);
        return l.draw((loose ? 100 : s.x) + Math.cos(a) * q, (loose ? 100 : s.y) + Math.sin(a) * q, r, rnd);
      }));
    }
  }
  return <svg class={still ? "plate still" : "plate"} viewBox="0 0 200 200" aria-hidden="true">
    <ellipse cx="100" cy="104" rx={vessel === "bag" ? 60 : 87} ry={vessel === "bag" ? 54 : 86} fill="#2b1322" opacity=".13" />
    <g class="dish">{vessel === "plate" ? <><circle cx="100" cy="100" r="86" fill="#ddd5e0" /><circle cx="100" cy="98.5" r="85" fill="#fff" /><circle cx="100" cy="99" r="66" fill="#f0ebf2" /><circle cx="100" cy="100.5" r="65" fill="#faf8fb" /></>
      : wet ? <><circle cx="100" cy="100" r="76" fill="#5f1138" /><circle cx="100" cy="98" r="75" fill="#8e1f54" /><circle cx="100" cy="99" r="66" fill="#6d1540" /><circle cx="100" cy="100" r="60" fill="#4b0d2c" /></>
        : vessel === "clay" ? <><circle cx="100" cy="100" r="74" fill="#6f3018" /><circle cx="100" cy="98" r="73" fill="#a04b26" /><circle cx="100" cy="100" r="59" fill="#5a2511" /></>
          : vessel === "tray" ? <><rect x="24" y="32" width="152" height="140" rx="22" fill="#c9c3cf" /><rect x="24" y="29" width="152" height="140" rx="22" fill="#ebe7ee" /><rect x="35" y="40" width="130" height="118" rx="15" fill="#d6d0db" /></> : null}</g>
    {layers}
    {drink && <g class="drop" style={still ? undefined : { animationDelay: "520ms" }}><circle cx="170" cy="37" r="24" fill="#2b1322" opacity=".12" /><circle cx="170" cy="34" r="23" fill="#d5e4ec" /><circle cx="170" cy="34" r="19" fill={drink.food === "almond_drink" ? "#f0dfc2" : "#fffefb"} /><path d="M157 30A14 14 0 0 1 167 21" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" /></g>}
  </svg>;
}

/** One food on its own, for lists. */
export function FoodIcon({ food }: { food: string }) {
  const l = lookOf(food), rnd = rng(food);
  return <svg class="food-icon" viewBox="-24 -24 48 48" aria-hidden="true">
    {food.startsWith("prep_") ? <g><rect x="-17" y="-12" width="34" height="26" rx="6" fill="#c9c3cf" /><rect x="-17" y="-14" width="34" height="26" rx="6" fill="#ebe7ee" /><rect x="-13" y="-10" width="26" height="18" rx="4" fill="#e0a63a" /><path d="M-9 -1H9" stroke="#fff3cf" stroke-width="3" stroke-linecap="round" /></g> : !l ? <circle r="12" fill="#c9c3cf" /> : l.kind === "drink" ? <g><path d="M-10 -8L-7 -18H7L10 -8V18H-10Z" fill="#fff" stroke="#cfd9e2" stroke-width="1.5" /><path d="M-10 -2H10V10H-10Z" fill={food === "almond_drink" ? "#c98a3f" : food === "milk_lf" ? "#7a4fb0" : "#3f7fc4"} /></g>
      : food === "yogurt" || food === "yogurt_lf" ? <g><path d="M-13 -9H13L10 16H-10Z" fill="#fff" stroke="#d9cfe0" stroke-width="1.5" /><rect x="-15" y="-13" width="30" height="5" rx="2.5" fill={food === "yogurt_lf" ? "#7a4fb0" : "#e06a9b"} /></g>
        : l.n > 3 && l.size < 10 ? [[-9, -6], [8, -8], [0, 9]].map(([x, y]) => l.draw(x, y, Math.min(9, l.size * 1.1), rnd)) : l.draw(0, 0, l.kind === "main" ? (food === "marraqueta" ? 14 : 14) : l.kind === "leaf" ? 16 : l.kind === "grain" ? 17 : 15, rnd)}
  </svg>;
}
