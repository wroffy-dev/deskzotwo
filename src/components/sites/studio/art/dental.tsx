import { Defs, Grain, lin, rad, Shadow, type Drawing } from "@/components/sites/studio/art/kit";

/**
 * Clinic drawings for the Clarity design: light-filled rooms in mint, white, teal and pale wood, and simple illustrated
 * portraits for the sample dentists (no photographs of real people). Original drawings (see ./kit.tsx).
 */

const MINT = "#e7f1ee";
const TEAL = "#0d6b61";
const WOOD = "#e2cfb4";

function Window({ id, x, y, w, h }: { id: string; x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x - 10} y={y - 10} width={w + 20} height={h + 20} rx={14} fill="#ffffff" />
      <rect x={x} y={y} width={w} height={h} rx={6} fill={`url(#${id}-sky)`} />
      <circle cx={x + w * 0.25} cy={y + h * 0.75} r={w * 0.22} fill="#a9cfa0" opacity="0.75" />
      <circle cx={x + w * 0.62} cy={y + h * 0.82} r={w * 0.3} fill="#8fbf86" opacity="0.7" />
      <circle cx={x + w * 0.9} cy={y + h * 0.7} r={w * 0.18} fill="#b6d8ad" opacity="0.8" />
      <rect x={x + w / 2 - 4} y={y} width={8} height={h} fill="#ffffff" />
      <rect x={x} y={y + h * 0.45} width={w} height={8} fill="#ffffff" />
    </g>
  );
}

function Plant({ x, base, s = 1 }: { x: number; base: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${base}) scale(${s})`}>
      {[-50, -25, 0, 25, 50].map((r, i) => (
        <ellipse key={i} cx={0} cy={-120} rx={22} ry={70} fill={i % 2 ? "#4f8a5b" : "#6aa572"} transform={`rotate(${r} 0 -40)`} />
      ))}
      <path d="M-45,-40 L45,-40 L35,30 L-35,30 Z" fill="#c9805a" />
      <rect x={-50} y={-48} width={100} height={14} rx={4} fill="#b26f4c" />
    </g>
  );
}

function Lamp({ x, len }: { x: number; len: number }) {
  return (
    <g>
      <line x1={x} y1={0} x2={x} y2={len} stroke="#2b3a37" strokeWidth="2" />
      <path d={`M${x - 34},${len + 30} Q${x},${len - 10} ${x + 34},${len + 30} Z`} fill="#f4c66b" />
      <ellipse cx={x} cy={len + 30} rx={34} ry={6} fill="#fbe3a6" />
    </g>
  );
}

function Portrait({ id, bg, skin, hair, coat, kind }: { id: string; bg: string; skin: string; hair: string; coat: string; kind: "long" | "short" | "curly" }) {
  return (
    <>
      <Defs id={id}>{rad(`${id}-bg`, [[0, "#ffffff"], [1, bg]], 0.5, 0.35, 0.8)}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      {kind === "long" && <path d="M310,250 C300,150 350,95 400,95 C450,95 500,150 490,250 L505,420 L295,420 Z" fill={hair} />}
      <path d="M220,600 C230,470 300,430 400,430 C500,430 570,470 580,600 Z" fill="#ffffff" />
      <path d="M352,432 L400,520 L448,432 Z" fill={coat} />
      <path d="M330,440 L380,600 M470,440 L420,600" stroke="#d9e4e1" strokeWidth="3" />
      <rect x={372} y={360} width={56} height={80} rx={20} fill={skin} />
      <ellipse cx={400} cy={270} rx={88} ry={104} fill={skin} />
      {kind === "long" && <path d="M312,255 C315,175 360,140 400,140 C445,140 488,175 490,250 C460,200 420,185 400,186 C370,188 335,210 312,255 Z" fill={hair} />}
      {kind === "short" && <path d="M310,245 C305,170 350,150 402,150 C455,150 497,175 492,245 C475,205 445,195 400,197 C360,198 330,210 310,245 Z" fill={hair} />}
      {kind === "curly" &&
        [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <circle key={i} cx={318 + i * 21} cy={190 - Math.sin((i / 8) * Math.PI) * 40} r={30} fill={hair} />)}
      <ellipse cx={366} cy={278} rx={7} ry={9} fill="#2a1d17" />
      <ellipse cx={434} cy={278} rx={7} ry={9} fill="#2a1d17" />
      <path d="M372,322 Q400,342 428,322" stroke="#7a3f2c" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M396,290 Q392,305 400,308" stroke="#00000033" strokeWidth="3" fill="none" />
      {kind === "short" && (
        <g fill="none" stroke="#2b2b2b" strokeWidth="4">
          <circle cx={366} cy={278} r={22} />
          <circle cx={434} cy={278} r={22} />
          <line x1={388} y1={278} x2={412} y2={278} />
        </g>
      )}
      {kind === "short" && <path d="M335,320 C350,375 450,375 465,320 C455,350 430,362 400,362 C370,362 345,350 335,320 Z" fill={hair} opacity="0.55" />}
      <circle cx={600} cy={120} r={40} fill="#ffffff" opacity="0.5" />
      <Grain id={id} />
    </>
  );
}

export const DENTAL: Record<string, Drawing> = {
  "dental.reception": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-sky`, [[0, "#d4ebf5"], [1, "#eef7fa"]])}
        {lin(`${id}-wall`, [[0, "#eef6f3"], [1, MINT]])}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-wall)`} />
      <rect y="470" width="800" height="130" fill={WOOD} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <line key={i} x1={i * 110} y1={470} x2={i * 110 - 40} y2={600} stroke="#d3bd9c" strokeWidth="2" />
      ))}
      <Window id={id} x={60} y={90} w={250} h={290} />
      <rect x={40} y={400} width={300} height={70} rx={14} fill="#ffffff" />
      <rect x={60} y={380} width={110} height={40} rx={18} fill="#b8d9d1" />
      <rect x={185} y={380} width={110} height={40} rx={18} fill="#f2d4a8" />
      <Lamp x={520} len={110} />
      <Lamp x={640} len={80} />
      <Shadow id={id} cx={600} cy={478} rx={170} ry={14} o={0.18} />
      <rect x={440} y={330} width={320} height={145} rx={22} fill={TEAL} />
      <rect x={430} y={318} width={340} height={22} rx={10} fill="#ffffff" />
      <rect x={470} y={360} width={260} height={6} rx={3} fill="#ffffff" opacity="0.25" />
      <rect x={600} y={270} width={90} height={56} rx={6} fill="#2b3a37" />
      <rect x={606} y={276} width={78} height={44} rx={4} fill="#cfe7e1" />
      <Plant x={380} base={470} s={0.9} />
      <circle cx={760} cy={180} r={36} fill="#ffffff" />
      <path d="M746,172 c0,-14 28,-14 28,0 c0,10 -6,26 -14,26 c-8,0 -14,-16 -14,-26 Z" fill={TEAL} opacity="0.75" />
      <Grain id={id} />
    </>
  ),
  "dental.chair": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-sky`, [[0, "#d4ebf5"], [1, "#eef7fa"]])}
        {lin(`${id}-wall`, [[0, "#f3f8f6"], [1, "#e1eeea"]])}
        {lin(`${id}-seat`, [[0, "#1a8577"], [1, TEAL]])}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-wall)`} />
      <rect y="480" width="800" height="120" fill="#dfe9e6" />
      <Window id={id} x={470} y={70} w={270} h={320} />
      <rect x={40} y={300} width={170} height={180} rx={12} fill="#ffffff" />
      <rect x={52} y={316} width={146} height={6} rx={3} fill="#d6e5e1" />
      <rect x={52} y={392} width={146} height={6} rx={3} fill="#d6e5e1" />
      <path d="M300,40 L300,120 Q300,140 330,150 L420,180" stroke="#9fb3ae" strokeWidth="10" fill="none" strokeLinecap="round" />
      <ellipse cx={430} cy={190} rx={46} ry={22} fill="#ffffff" stroke="#9fb3ae" strokeWidth="4" />
      <Shadow id={id} cx={370} cy={488} rx={190} ry={16} o={0.22} />
      <rect x={340} y={410} width={60} height={70} rx={8} fill="#c7d6d2" />
      <rect x={300} y={470} width={140} height={18} rx={9} fill="#b5c6c1" />
      <path d="M210,380 C230,350 300,345 380,350 L520,360 C545,362 552,395 525,400 L260,420 C220,422 196,405 210,380 Z" fill={`url(#${id}-seat)`} />
      <path d="M210,380 C180,320 175,260 200,230 C215,215 240,220 245,240 C250,290 252,330 262,360 Z" fill={`url(#${id}-seat)`} />
      <ellipse cx={205} cy={215} rx={34} ry={22} fill={TEAL} />
      <rect x={520} y={380} width={90} height={16} rx={8} fill="#b5c6c1" />
      <Grain id={id} />
    </>
  ),
  "dental.street": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-sky`, [[0, "#cbe6f2"], [1, "#f1f8fb"]])}
        {lin(`${id}-wall`, [[0, "#f6efe4"], [1, "#eadfce"]])}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-sky)`} />
      <rect x={160} y={110} width={480} height={390} fill={`url(#${id}-wall)`} />
      <rect x={150} y={96} width={500} height={22} fill="#d8c9b2" />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect x={200 + i * 150} y={170} width={110} height={130} rx={6} fill="#bfe0ea" />
          <rect x={200 + i * 150} y={170} width={110} height={130} rx={6} fill="none" stroke="#ffffff" strokeWidth="8" />
          <rect x={196 + i * 150} y={300} width={118} height={12} fill={TEAL} opacity="0.85" />
        </g>
      ))}
      <rect x={160} y={350} width={480} height={150} fill="#e3d6c2" />
      <rect x={210} y={380} width={130} height={120} rx={4} fill="#9fc3b9" />
      <rect x={380} y={380} width={90} height={120} rx={4} fill="#5d6f6b" />
      <rect x={500} y={380} width={100} height={70} rx={4} fill="#bfe0ea" />
      <circle cx={600} cy={215} r={34} fill="#ffffff" />
      <path d="M586,206 c0,-15 28,-15 28,0 c0,11 -6,27 -14,27 c-8,0 -14,-16 -14,-27 Z" fill={TEAL} />
      <rect y="500" width="800" height="100" fill="#c9c6bd" />
      <rect y="500" width="800" height="16" fill="#e0ddd5" />
      {[60, 740].map((x) => (
        <g key={x}>
          <rect x={x - 8} y={330} width={16} height={175} fill="#7a5a3f" />
          <circle cx={x} cy={300} r={80} fill="#6aa572" />
          <circle cx={x - 40} cy={330} r={55} fill="#5c9665" />
          <circle cx={x + 40} cy={325} r={58} fill="#7cb382" />
        </g>
      ))}
      <Grain id={id} />
    </>
  ),
  "dental.kids": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-wall`, [[0, "#f4f8f2"], [1, "#e6efe3"]])}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-wall)`} />
      <rect y="470" width="800" height="130" fill={WOOD} />
      <ellipse cx={400} cy={520} rx={300} ry={50} fill="#bfdcd3" />
      <rect x={90} y={180} width={300} height={16} rx={6} fill="#d1b48d" />
      <rect x={90} y={300} width={300} height={16} rx={6} fill="#d1b48d" />
      {["#f28f6b", "#6fb7c9", "#f4c66b", "#8fbf86", "#c99bd6", "#f28f6b", "#6fb7c9"].map((c, i) => (
        <rect key={i} x={105 + i * 38} y={120 + (i % 2) * 8} width={30} height={60 - (i % 2) * 8} rx={3} fill={c} />
      ))}
      {["#8fbf86", "#f4c66b", "#6fb7c9", "#f28f6b"].map((c, i) => (
        <rect key={i} x={110 + i * 60} y={250} width={44} height={50} rx={4} fill={c} />
      ))}
      <rect x={480} y={420} width={60} height={60} rx={8} fill="#f28f6b" />
      <rect x={545} y={430} width={50} height={50} rx={8} fill="#6fb7c9" />
      <rect x={505} y={372} width={50} height={50} rx={8} fill="#f4c66b" />
      <rect x={620} y={360} width={110} height={18} rx={9} fill={TEAL} />
      <rect x={630} y={376} width={12} height={100} fill={TEAL} />
      <rect x={708} y={376} width={12} height={100} fill={TEAL} />
      <rect x={640} y={280} width={80} height={84} rx={14} fill="#1a8577" />
      <Grain id={id} />
    </>
  ),
  "dental.dr-ananya": (id) => <Portrait id={id} bg="#cfe7e1" skin="#b97b57" hair="#24170f" coat={TEAL} kind="long" />,
  "dental.dr-vikram": (id) => <Portrait id={id} bg="#d9e6f2" skin="#a56c48" hair="#1f1611" coat="#3b6fa6" kind="short" />,
  "dental.dr-farah": (id) => <Portrait id={id} bg="#f3e2d3" skin="#c58c66" hair="#2b1a12" coat="#b4577a" kind="curly" />,
};
