import { Cylinder, Defs, Grain, lin, rad, Shadow, type Drawing } from "@/components/sites/studio/art/kit";

/**
 * Bakes for the Hearth design: cakes on stands, breads on boards, pastries close up, in cream, apricot, cocoa and
 * terracotta. Original drawings (see ./kit.tsx).
 */

const CREAM = "#fff8ef";
const BOARD = "#c48a55";

function Stand({ cx, top, w }: { cx: number; top: number; w: number }) {
  return (
    <g>
      <ellipse cx={cx} cy={top + 10} rx={w / 2} ry={w * 0.1} fill="#e9dccb" />
      <ellipse cx={cx} cy={top} rx={w / 2} ry={w * 0.1} fill="#fbf4ea" />
      <path d={`M${cx - 18},${top + 14} L${cx - 30},${top + 110} L${cx + 30},${top + 110} L${cx + 18},${top + 14} Z`} fill="#e9dccb" />
      <ellipse cx={cx} cy={top + 112} rx={70} ry={14} fill="#dccdb9" />
    </g>
  );
}

/** A layer cake with a cut showing its layers, drips over the edge and something on top. */
function Cake({ cx, top, w, h, side, topFill, layers, drip, toppings }: { cx: number; top: number; w: number; h: number; side: string; topFill: string; layers: string[]; drip?: string; toppings: "berries" | "pistachio" | "truffle" }) {
  const ry = w * 0.16;
  const right = cx + w / 2;
  return (
    <g>
      <Cylinder cx={cx} top={top} w={w} h={h} side={side} topFill={topFill} />
      {/* the cut: a wedge taken out on the right, showing the layers */}
      <path d={`M${cx + w * 0.1},${top + ry * 0.2} L${right},${top} L${right},${top + h} L${cx + w * 0.1},${top + h + ry * 0.4} Z`} fill={layers[0]} />
      {layers.slice(1).map((c, i) => {
        const y = top + ((i + 1) * h) / layers.length;
        return <path key={i} d={`M${cx + w * 0.1},${y + ry * 0.25} L${right},${y - 2} L${right},${y + 10} L${cx + w * 0.1},${y + ry * 0.25 + 12} Z`} fill={c} />;
      })}
      <path d={`M${cx + w * 0.1},${top + ry * 0.2} L${cx + w * 0.1},${top + h + ry * 0.4}`} stroke="#00000022" strokeWidth="2" />
      {drip &&
        Array.from({ length: 9 }, (_, i) => {
          const x = cx - w / 2 + 14 + i * ((w * 0.55) / 9);
          const len = 22 + ((i * 17) % 30);
          const yTop = top + Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2)) * ry;
          return <path key={i} d={`M${x - 9},${yTop} L${x - 9},${yTop + len} a9,9 0 0 0 18,0 L${x + 9},${yTop} Z`} fill={drip} />;
        })}
      {toppings === "berries" &&
        [-0.3, -0.12, 0.06, -0.22, -0.02].map((dx, i) => (
          <g key={i}>
            <path d={`M${cx + dx * w},${top - 4 - (i % 2) * 10} c-14,0 -18,20 0,32 c18,-12 14,-32 0,-32 Z`} fill="#d8344a" />
            <path d={`M${cx + dx * w - 8},${top - 6 - (i % 2) * 10} l8,-8 l8,8 Z`} fill="#4f8a3b" />
          </g>
        ))}
      {toppings === "pistachio" &&
        Array.from({ length: 16 }, (_, i) => (
          <ellipse key={i} cx={cx - w * 0.35 + ((i * 47) % (w * 0.42))} cy={top - ry * 0.4 + ((i * 29) % (ry * 0.9))} rx={7} ry={4} fill={i % 3 ? "#9bb86a" : "#d97b8a"} transform={`rotate(${i * 40} ${cx - w * 0.35 + ((i * 47) % (w * 0.42))} ${top - ry * 0.4 + ((i * 29) % (ry * 0.9))})`} />
        ))}
      {toppings === "truffle" &&
        [-0.3, -0.15, 0, -0.22, -0.07].map((dx, i) => <circle key={i} cx={cx + dx * w} cy={top - 6 + (i % 2) * 10} r={13} fill="#2a150c" stroke="#5a3322" strokeWidth="3" />)}
      <ellipse cx={cx - w * 0.22} cy={top + h * 0.45} rx={w * 0.04} ry={h * 0.3} fill="#fff" opacity="0.12" />
    </g>
  );
}

function Croissant({ cx, cy, s, r }: { cx: number; cy: number; s: number; r: number }) {
  return (
    <g transform={`translate(${cx} ${cy}) rotate(${r}) scale(${s})`}>
      {[-3, -2, -1, 0, 1, 2, 3].map((i) => {
        const w = 70 - Math.abs(i) * 12;
        const h = 64 - Math.abs(i) * 10;
        return <ellipse key={i} cx={i * 34} cy={Math.abs(i) * 9} rx={w / 2 + 6} ry={h / 2} fill={Math.abs(i) % 2 ? "#d9913f" : "#e8a64f"} stroke="#b46d2a" strokeWidth="3" />;
      })}
      <ellipse cx={-10} cy={-12} rx={40} ry={8} fill="#fff" opacity="0.2" />
    </g>
  );
}

function Cupcake({ cx, base, frosting }: { cx: number; base: number; frosting: string }) {
  return (
    <g>
      <path d={`M${cx - 44},${base - 70} L${cx + 44},${base - 70} L${cx + 32},${base} L${cx - 32},${base} Z`} fill="#f2e3cf" />
      {[-30, -15, 0, 15, 30].map((dx) => (
        <line key={dx} x1={cx + dx} y1={base - 70} x2={cx + dx * 0.73} y2={base} stroke="#dcc6a8" strokeWidth="3" />
      ))}
      <ellipse cx={cx} cy={base - 82} rx={52} ry={26} fill={frosting} />
      <ellipse cx={cx} cy={base - 104} rx={40} ry={22} fill={frosting} />
      <ellipse cx={cx} cy={base - 124} rx={26} ry={16} fill={frosting} />
      <circle cx={cx + 4} cy={base - 142} r={9} fill="#c8283f" />
      <ellipse cx={cx - 16} cy={base - 108} rx={10} ry={5} fill="#fff" opacity="0.35" />
    </g>
  );
}

export const BAKERY: Record<string, Drawing> = {
  "bakery.hero": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#f7dcc0"], [1, "#eec39c"]], 1, 1)}
        {lin(`${id}-glaze`, [[0, "#3a1e12"], [0.5, "#5a2f1c"], [1, "#2b150c"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <circle cx={640} cy={140} r={150} fill="#fbe8d2" opacity="0.7" />
      <rect y="470" width="800" height="130" fill="#e7b68c" />
      <path d="M0,490 L800,470" stroke="#d9a275" strokeWidth="3" />
      <Shadow id={id} cx={400} cy={585} rx={160} ry={18} o={0.25} />
      <Stand cx={400} top={460} w={340} />
      <Cake cx={400} top={310} w={290} h={150} side={`url(#${id}-glaze)`} topFill="#4a2616" layers={["#5b3220", "#f3d9b8", "#5b3220", "#f3d9b8"]} drip="#2b150c" toppings="truffle" />
      <g transform="translate(620 500)">
        <path d="M-60,30 L60,30 L40,-20 L-40,-20 Z" fill="#5b3220" />
        <path d="M-40,-20 L40,-20 L60,30" fill="none" stroke="#3a1e12" strokeWidth="4" />
      </g>
      {[110, 150, 690, 720].map((x, i) => (
        <circle key={x} cx={x} cy={520 + i * 9} r={4 + (i % 2) * 2} fill="#5b3220" opacity="0.7" />
      ))}
      <Grain id={id} />
    </>
  ),
  "bakery.rasmalai-cake": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#fbefe2"], [1, "#f2dcc4"]])}
        {lin(`${id}-cream`, [[0, "#fffaf2"], [1, "#efe2cf"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="480" width="800" height="120" fill="#ecd2b6" />
      <Shadow id={id} cx={400} cy={585} rx={160} ry={18} o={0.2} />
      <Stand cx={400} top={460} w={330} />
      <Cake cx={400} top={320} w={280} h={140} side={`url(#${id}-cream)`} topFill="#fff6e8" layers={["#f6d98f", "#fffaf2", "#f6d98f", "#fffaf2"]} drip="#f2b84b" toppings="pistachio" />
      <Grain id={id} />
    </>
  ),
  "bakery.berry-cake": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#fde4e1"], [1, "#f4c7c1"]])}
        {lin(`${id}-cream`, [[0, "#ffffff"], [1, "#f1e6e1"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="480" width="800" height="120" fill="#efb9b2" />
      <Shadow id={id} cx={400} cy={585} rx={160} ry={18} o={0.2} />
      <Stand cx={400} top={460} w={330} />
      <Cake cx={400} top={320} w={280} h={140} side={`url(#${id}-cream)`} topFill="#ffffff" layers={["#f6e3b8", "#fff", "#e04d5f", "#f6e3b8"]} toppings="berries" />
      <Grain id={id} />
    </>
  ),
  "bakery.cupcakes": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-bg`, [[0, "#fdf0e3"], [1, "#f4d9bf"]])}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="440" width="800" height="160" fill={BOARD} opacity="0.55" />
      <Shadow id={id} cx={400} cy={470} rx={330} ry={22} o={0.22} />
      {[
        [170, 450, "#f6b6c1"],
        [300, 470, "#5a2f1c"],
        [430, 450, "#fff3e6"],
        [560, 470, "#f6b6c1"],
        [690, 450, "#5a2f1c"],
      ].map(([x, b, c]) => (
        <Cupcake key={String(x)} cx={x as number} base={b as number} frosting={c as string} />
      ))}
      <Grain id={id} />
    </>
  ),
  "bakery.croissant": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-bg`, [[0, "#f6e5cf"], [1, "#e9cba6"]])}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect x={90} y={300} width={620} height={220} rx={30} fill={BOARD} />
      <rect x={90} y={300} width={620} height={220} rx={30} fill="none" stroke="#a36f40" strokeWidth="4" />
      {[0, 1, 2, 3].map((i) => (
        <line key={i} x1={110} y1={340 + i * 45} x2={690} y2={330 + i * 45} stroke="#b07a48" strokeWidth="2" />
      ))}
      <Shadow id={id} cx={400} cy={430} rx={250} ry={30} o={0.3} />
      <Croissant cx={270} cy={380} s={1.05} r={-12} />
      <Croissant cx={520} cy={360} s={1.1} r={10} />
      <Croissant cx={420} cy={460} s={0.95} r={-4} />
      <Grain id={id} />
    </>
  ),
  "bakery.bun": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#f4e7d7"], [1, "#e6cfb2"]])}
        {rad(`${id}-bun`, [[0, "#f0b867"], [1, "#c27a35"]], 0.4, 0.35, 0.75)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <Shadow id={id} cx={410} cy={340} rx={180} ry={140} o={0.25} />
      <circle cx={400} cy={300} r={170} fill={`url(#${id}-bun)`} />
      <path d="M400,300 m0,-20 a20,20 0 1,1 -1,0 m1,-30 a50,50 0 1,0 1,0 m-1,-30 a80,80 0 1,1 -1,0 m1,-30 a110,110 0 1,0 1,0 m-1,-30 a140,140 0 1,1 -1,0" fill="none" stroke="#9c5a22" strokeWidth="9" strokeLinecap="round" opacity="0.7" />
      {Array.from({ length: 40 }, (_, i) => (
        <rect key={i} x={260 + ((i * 53) % 280)} y={160 + ((i * 97) % 280)} width={5} height={5} fill="#fff" opacity="0.7" transform={`rotate(${i * 23} ${260 + ((i * 53) % 280)} ${160 + ((i * 97) % 280)})`} />
      ))}
      <Grain id={id} />
    </>
  ),
  "bakery.sourdough": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#efe4d4"], [1, "#dccab0"]])}
        {rad(`${id}-crust`, [[0, "#d08a45"], [0.7, "#a3602a"], [1, "#6e3d18"]], 0.45, 0.35, 0.75)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <ellipse cx={400} cy={430} rx={330} ry={110} fill={BOARD} />
      <Shadow id={id} cx={400} cy={420} rx={220} ry={40} o={0.35} />
      <ellipse cx={400} cy={330} rx={220} ry={140} fill={`url(#${id}-crust)`} />
      <path d="M260,300 C330,250 470,250 540,300" stroke="#f1d7ad" strokeWidth="14" fill="none" strokeLinecap="round" />
      <path d="M300,350 C360,320 440,320 500,350" stroke="#f1d7ad" strokeWidth="9" fill="none" strokeLinecap="round" opacity="0.8" />
      {Array.from({ length: 30 }, (_, i) => (
        <circle key={i} cx={240 + ((i * 61) % 320)} cy={220 + ((i * 37) % 120)} r={2 + (i % 3)} fill="#fff" opacity="0.45" />
      ))}
      <Grain id={id} />
    </>
  ),
  "bakery.loaf": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#f2e8da"], [1, "#e0ceb4"]])}
        {lin(`${id}-crust`, [[0, "#c98a4b"], [1, "#8f5626"]])}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="450" width="800" height="150" fill={BOARD} opacity="0.6" />
      <Shadow id={id} cx={400} cy={470} rx={230} ry={24} o={0.3} />
      <path d="M190,470 L190,300 C190,220 300,190 400,190 C500,190 610,220 610,300 L610,470 Z" fill={`url(#${id}-crust)`} />
      {Array.from({ length: 50 }, (_, i) => (
        <ellipse key={i} cx={210 + ((i * 71) % 380)} cy={205 + ((i * 43) % 90)} rx={6} ry={3} fill={i % 2 ? "#f1e2c2" : "#5b4126"} transform={`rotate(${i * 31} ${210 + ((i * 71) % 380)} ${205 + ((i * 43) % 90)})`} />
      ))}
      <Grain id={id} />
    </>
  ),
  "bakery.cookie-box": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-bg`, [[0, "#f7e6d4"], [1, "#ecd0b2"]])}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <Shadow id={id} cx={360} cy={440} rx={260} ry={40} o={0.25} />
      <g transform="rotate(-6 360 330)">
        <rect x={120} y={190} width={480} height={280} rx={14} fill="#b23f27" />
        <rect x={140} y={210} width={440} height={240} rx={8} fill="#fbe8d2" />
        {Array.from({ length: 12 }, (_, i) => {
          const x = 185 + (i % 4) * 110;
          const y = 255 + Math.floor(i / 4) * 75;
          const kind = i % 3;
          return (
            <g key={i}>
              <circle cx={x} cy={y} r={34} fill={kind === 0 ? "#e7b76b" : kind === 1 ? "#f3d8a2" : "#c88947"} />
              {kind === 2 && [0, 1, 2, 3].map((k) => <circle key={k} cx={x - 14 + k * 9} cy={y - 8 + (k % 2) * 14} r={5} fill="#3a1e12" />)}
              {kind === 0 && <circle cx={x} cy={y} r={8} fill="#9bb86a" />}
              {kind === 1 && <path d={`M${x - 18},${y} L${x + 18},${y} M${x},${y - 18} L${x},${y + 18}`} stroke="#e0b56c" strokeWidth="3" />}
            </g>
          );
        })}
      </g>
      <g transform="rotate(14 640 430)">
        <rect x={560} y={380} width={200} height={110} rx={12} fill="#c9573c" />
        <rect x={640} y={380} width={16} height={110} fill="#f2c46b" />
      </g>
      <Grain id={id} />
    </>
  ),
  "bakery.tart": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#eef0e4"], [1, "#d9ddc6"]])}
        {rad(`${id}-curd`, [[0, "#fff2a6"], [1, "#f2c94c"]], 0.4, 0.35, 0.8)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <Shadow id={id} cx={410} cy={320} rx={220} ry={200} o={0.25} />
      {Array.from({ length: 36 }, (_, i) => {
        const a = (i / 36) * Math.PI * 2;
        return <circle key={i} cx={400 + Math.cos(a) * 190} cy={300 + Math.sin(a) * 190} r={22} fill="#e2a95e" />;
      })}
      <circle cx={400} cy={300} r={190} fill="#e8b46a" />
      <circle cx={400} cy={300} r={165} fill={`url(#${id}-curd)`} />
      <ellipse cx={350} cy={250} rx={60} ry={24} fill="#fff" opacity="0.35" transform="rotate(-30 350 250)" />
      <path d="M560,520 c30,-50 110,-40 120,10" fill="#f6dc5f" />
      <Grain id={id} />
    </>
  ),
  "bakery.kitchen": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-wall`, [[0, "#fbeedd"], [1, "#f1d9bb"]])}
        {lin(`${id}-sun`, [[0, "#fff6d8", 0.55], [1, "#fff6d8", 0]], 1, 1)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-wall)`} />
      <rect x={470} y={60} width={260} height={300} rx={8} fill="#cfe5ee" />
      <rect x={470} y={60} width={260} height={300} rx={8} fill="none" stroke="#fff" strokeWidth="12" />
      <rect x={596} y={60} width={8} height={300} fill="#fff" />
      <polygon points="470,360 730,360 520,600 120,600" fill={`url(#${id}-sun)`} />
      <rect y="500" width="800" height="100" fill="#d8b08a" />
      {[0, 1, 2].map((row) => (
        <g key={row}>
          <rect x={70} y={180 + row * 110} width={330} height={10} rx={4} fill="#8a5a33" />
          {[0, 1, 2, 3].map((i) => (
            <ellipse key={i} cx={115 + i * 80} cy={168 + row * 110} rx={34} ry={20} fill={row === 1 ? "#d08a45" : "#b9763b"} />
          ))}
        </g>
      ))}
      <rect x={66} y={120} width={10} height={390} fill="#8a5a33" />
      <rect x={396} y={120} width={10} height={390} fill="#8a5a33" />
      <Grain id={id} />
    </>
  ),
  "bakery.celebration": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#fde9d6"], [1, "#f6cfae"]])}
        {lin(`${id}-glaze`, [[0, "#3a1e12"], [1, "#5a2f1c"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <path d="M0,60 Q200,120 400,60 Q600,120 800,60" stroke="#b23f27" strokeWidth="3" fill="none" />
      {Array.from({ length: 11 }, (_, i) => {
        const x = 40 + i * 72;
        const y = 60 + Math.sin((i / 10) * Math.PI * 2) * 22 + 22;
        return <path key={i} d={`M${x - 22},${y - 10} L${x + 22},${y - 10} L${x},${y + 30} Z`} fill={["#b23f27", "#f2c46b", "#9bb86a", "#f6b6c1"][i % 4]} />;
      })}
      <rect y="430" width="800" height="170" fill="#fff8ef" />
      <rect y="430" width="800" height="10" fill="#ecd5bd" />
      <Shadow id={id} cx={400} cy={450} rx={200} ry={20} o={0.2} />
      <Cake cx={400} top={300} w={300} h={140} side={`url(#${id}-glaze)`} topFill="#4a2616" layers={["#5b3220", "#f3d9b8", "#5b3220"]} drip="#2b150c" toppings="truffle" />
      {[-60, -20, 20, 60].map((dx, i) => (
        <g key={dx}>
          <rect x={400 + dx - 4} y={225} width={8} height={70} fill={["#f6b6c1", "#9bdbe8", "#f2c46b", "#9bb86a"][i]} />
          <path d={`M${400 + dx},${200} c-8,12 -8,22 0,26 c8,-4 8,-14 0,-26 Z`} fill="#f7a531" />
        </g>
      ))}
      <Grain id={id} />
    </>
  ),
  "bakery.counter": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-wall`, [[0, "#f6e3cc"], [1, "#ecd0ad"]])}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-wall)`} />
      {[0, 1, 2].map((row) => (
        <g key={row}>
          <rect x={60} y={150 + row * 90} width={680} height={12} rx={4} fill="#8a5a33" />
          {Array.from({ length: 8 }, (_, i) => (
            <ellipse key={i} cx={100 + i * 86} cy={138 + row * 90} rx={36} ry={20} fill={(i + row) % 3 === 0 ? "#c27a35" : (i + row) % 3 === 1 ? "#d9a05c" : "#a0602a"} />
          ))}
        </g>
      ))}
      <rect y="420" width="800" height="180" fill="#b23f27" />
      <rect y="410" width="800" height="18" fill={CREAM} />
      <rect x={60} y={360} width={680} height={56} rx={6} fill="#ffffff" opacity="0.35" />
      {[160, 320, 480, 640].map((x) => (
        <circle key={x} cx={x} cy={395} r={20} fill="#e8a64f" />
      ))}
      <Grain id={id} />
    </>
  ),
};
