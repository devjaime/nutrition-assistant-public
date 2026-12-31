/** Rulo, the mascot: a cat with a raccoon's mask and a night sky in the rings of the tail. Drawn here, so it needs no picture files. */
export type Pose = "hi" | "eat" | "shop" | "rest" | "proud";
const FUR = "#9a84a6", SHADE = "#7f6a8c", DARK = "#3b2145", CREAM = "#fff5ee", PINK = "#f2a0b8", LIME = "#d9ea4a", BEET = "#8e1f54", INK = "#2b1322";
const STAR = "M0-5 1.4-1.4 5 0 1.400 1.400 0 5-1.400 1.400-5 0-1.400-1.400Z";
const Star = ({ x, y, s = 1, fill = LIME, delay = 0 }: { x: number; y: number; s?: number; fill?: string; delay?: number }) => <g transform={`translate(${x} ${y}) scale(${s})`}><path class="twinkle" d={STAR} fill={fill} style={{ animationDelay: `${delay}s` }} /></g>;

function Tail() {
  const line = "M134 172C176 176 188 146 176 122c-7-14-1-26 10-28";
  return <g class="tail" fill="none" stroke-linecap="round"><path d={line} stroke={DARK} stroke-width="27" /><path d={line} stroke={FUR} stroke-width="27" stroke-linecap="butt" stroke-dasharray="17 15" />
    <Star x={173} y={158} s={0.8} /><Star x={178} y={128} s={0.7} delay={0.9} /><Star x={184} y={95} s={1} delay={0.4} /></g>;
}
const Paw = ({ x, y }: { x: number; y: number }) => <ellipse cx={x} cy={y} rx="11.500" ry="10" fill={DARK} />;
/** An arm from the shoulder to the paw. */
const Arm = ({ d, x, y, cls }: { d: string; x: number; y: number; cls?: string }) => <g class={cls}><path d={d} fill="none" stroke={SHADE} stroke-width="17" stroke-linecap="round" /><Paw x={x} y={y} /></g>;

function Arms({ pose }: { pose: Pose }) {
  if (pose === "hi") return <><Arm d="M76 140Q66 152 72 166" x={73} y={169} /><Arm cls="wave" d="M126 142Q152 138 158 114" x={159} y={108} /></>;
  if (pose === "proud") return <><Arm cls="cheer-l" d="M76 142Q46 138 38 114" x={36} y={108} /><Arm cls="cheer-r" d="M124 142Q154 138 160 114" x={162} y={108} /></>;
  if (pose === "rest") return <><Arm d="M76 142Q74 160 90 166" x={92} y={167} /><Arm d="M124 142Q126 160 110 166" x={108} y={167} /></>;
  if (pose === "shop") return <><g class="carry"><path d="M66 158Q100 120 134 158" fill="none" stroke="#a8652b" stroke-width="5" /><path d="M78 158q-8-18 4-24 2 12 8 22Z" fill="#5fa53a" /><path d="M88 158q0-24 9-28 6 10 2 28Z" fill="#7cc04e" /><circle cx="110" cy="152" r="10" fill="#e8503f" /><path d="M107 143q4-5 7-1" stroke="#2c7340" stroke-width="3" fill="none" stroke-linecap="round" /><circle cx="124" cy="155" r="7.500" fill="#f6922f" /><path d="M62 156h76l-8 30a5 5 0 0 1-5 4H75a5 5 0 0 1-5-4Z" fill="#c98442" /><path d="M65 167h70M68 178h64" stroke="#a8652b" stroke-width="3" /></g><Arm d="M74 142Q60 148 62 160" x={63} y={164} /><Arm d="M126 142Q140 148 138 160" x={137} y={164} /></>;
  return <><g class="bowl"><path d="M70 160c4-12 14-10 17-14s11-4 15 0 13-3 16 3 9 5 12 11Z" fill="#f6922f" /><circle cx="88" cy="153" r="5.500" fill="#5fa53a" /><circle cx="104" cy="150" r="6" fill="#e8503f" /><circle cx="117" cy="155" r="5" fill="#ffd45e" /><path d="M64 159h72q-2 29-27 30H91q-25-1-27-30Z" fill={BEET} /><path d="M66 168q34 9 68 0" stroke={LIME} stroke-width="4" fill="none" /><path class="steam" d="M90 141q-5-5 0-10t0-10M110 141q-5-5 0-10t0-10" stroke={CREAM} stroke-width="3.500" fill="none" stroke-linecap="round" /></g><Arm d="M74 142Q58 150 63 164" x={65} y={167} /><Arm d="M126 142Q142 150 137 164" x={135} y={167} /></>;
}
function Eyes({ pose }: { pose: Pose }) {
  if (pose === "rest") return <g fill="none" stroke={CREAM} stroke-width="4" stroke-linecap="round"><path d="M63 82q9 7 18 0M119 82q9 7 18 0" /></g>;
  if (pose === "proud") return <g fill="none" stroke={CREAM} stroke-width="4.500" stroke-linecap="round"><path d="M63 85q9-12 18 0M119 85q9-12 18 0" /></g>;
  return <g class="eyes">{[73, 127].map((x) => <><ellipse cx={x} cy="81" rx="12" ry="13" fill={CREAM} /><ellipse cx={x + (x < 100 ? 1.500 : -1.500)} cy="82" rx="7.500" ry="9.500" fill={INK} /><circle cx={x + 3} cy="77.500" r="3.200" fill="#fff" /><circle cx={x - 2.500} cy="87" r="1.600" fill={LIME} /></>)}</g>;
}
/** Only the head: the notification icon uses it too. */
export const Head = ({ pose = "hi" }: { pose?: Pose }) => <g class="head">
  <g class="ear-l"><path d="M43 62 38 17q0-7 7-4l37 23Z" fill={FUR} /><path d="M49 48 46 26l20 14Z" fill={PINK} /><path d="M39.300 29 38 17q0-7 7-4l11 7Z" fill={DARK} /></g>
  <g class="ear-r"><path d="M157 62 162 17q0-7-7-4l-37 23Z" fill={FUR} /><path d="M151 48 154 26l-20 14Z" fill={PINK} /><path d="M160.700 29 162 17q0-7-7-4l-11 7Z" fill={DARK} /></g>
  <path d="M100 28c40 0 66 22 66 54 0 10 9 14 6 18s-12 2-17 10c-10 14-30 22-55 22s-45-8-55-22c-5-8-14-6-17-10s6-8 6-18c0-32 26-54 66-54Z" fill={FUR} />
  <path d="M92 29h16l-4 26h-8Z" fill={DARK} />
  <path d="M44 71c8-16 34-18 48-6 4 4 12 4 16 0 14-12 40-10 48 6 3 9 11 21 13 29-11-1-21 5-32 3-13-2-19-13-28-15h-18c-9 2-15 13-28 15-11 2-21-4-32-3 2-8 10-20 13-29Z" fill={CREAM} />
  <path d="M100 72c-9-10-31-12-43-2-9 8-18 20-20 28 15 6 36 6 47-5 5-5 10-7 16-7s11 2 16 7c11 11 32 11 47 5-2-8-11-20-20-28-12-10-34-8-43 2Z" fill={DARK} />
  <path d="M100 80c6 0 8 8 14 14 8 7 12 13 8 20-4 8-13 11-22 11s-18-3-22-11c-4-7 0-13 8-20 6-6 8-14 14-14Z" fill={CREAM} />
  <Eyes pose={pose} />
  <path d="M92 97q8-5 16 0c2 4-5 9-8 9s-10-5-8-9Z" fill={BEET} />
  {pose === "eat" || pose === "hi" ? <><path d="M88 110q12 4 24 0-1 12-12 12t-12-12Z" fill={INK} /><path d="M94 119q6-5 12 0-2 3-6 3t-6-3Z" fill={PINK} /></> : <path d="M88 111q6 7 12 0 6 7 12 0" fill="none" stroke={INK} stroke-width="3.200" stroke-linecap="round" />}
  <g stroke={SHADE} stroke-width="2.200" stroke-linecap="round"><path d="M44 107 22 104M46 114 26 118M156 107l22-3M154 114l20 4" /></g>
  <ellipse cx="60" cy="106" rx="7" ry="4.500" fill={PINK} opacity=".75" /><ellipse cx="140" cy="106" rx="7" ry="4.500" fill={PINK} opacity=".75" />
</g>;
export function Rulo({ pose = "hi", size = 120, still }: { pose?: Pose; size?: number; still?: boolean }) {
  return <svg class={`rulo ${pose}${still ? " still" : ""}`} width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
    <ellipse cx="102" cy="191" rx="54" ry="6" fill={INK} opacity=".14" /><Tail />
    <g class="body"><path d="M100 118c30 0 42 24 42 46 0 18-14 26-42 26s-42-8-42-26c0-22 12-46 42-46Z" fill={FUR} /><path d="M100 132c17 0 24 14 24 30s-9 24-24 24-24-8-24-24 7-30 24-30Z" fill={CREAM} /><ellipse cx="78" cy="187" rx="15" ry="7" fill={DARK} /><ellipse cx="122" cy="187" rx="15" ry="7" fill={DARK} /></g>
    <Head pose={pose} />
    <path d="M62 124q38 17 76 0l3 9q-18 9-30 10l-11 15-11-15q-12-1-30-10Z" fill={LIME} /><Star x={100} y={143} s={1.100} fill={BEET} />
    <Arms pose={pose} />
  </svg>;
}
