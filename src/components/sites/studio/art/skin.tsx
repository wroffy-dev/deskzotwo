import { Cylinder, Defs, Fern, Grain, Label, Leaf, lin, rad, Shadow, type Drawing } from "@/components/sites/studio/art/kit";

/**
 * Skincare still lifes for the Atelier design: glass, stone, linen and leaves, in ivory, sage, olive and amber.
 * Original drawings (see ./kit.tsx).
 */

function Dropper({ id, cx, base, w, h, glass, liquid, cap }: { id: string; cx: number; base: number; w: number; h: number; glass: string; liquid: string; cap: string }) {
  const x = cx - w / 2;
  const y = base - h;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={w * 0.14} fill={`url(#${id}-${glass})`} />
      <rect x={x + 7} y={y + h * 0.3} width={w - 14} height={h * 0.66} rx={w * 0.1} fill={liquid} opacity="0.55" />
      <Label x={x + w * 0.14} y={y + h * 0.42} w={w * 0.72} h={h * 0.3} fill="#f4efe6" ink="#2a2620" />
      <rect x={x + w * 0.1} y={y + 12} width={w * 0.07} height={h - 34} rx={4} fill="#fff" opacity="0.35" />
      <rect x={cx - w * 0.2} y={y - h * 0.1} width={w * 0.4} height={h * 0.11} rx={4} fill={cap} />
      <rect x={cx - w * 0.14} y={y - h * 0.4} width={w * 0.28} height={h * 0.32} rx={w * 0.14} fill={cap} />
      <rect x={cx - w * 0.08} y={y - h * 0.36} width={w * 0.04} height={h * 0.2} rx={3} fill="#fff" opacity="0.25" />
    </g>
  );
}

function Pump({ id, cx, base, w, h, body }: { id: string; cx: number; base: number; w: number; h: number; body: string }) {
  const x = cx - w / 2;
  const y = base - h;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={w * 0.18} fill={`url(#${id}-${body})`} />
      <Label x={x + w * 0.12} y={y + h * 0.35} w={w * 0.76} h={h * 0.32} fill="#fbf8f2" ink="#333" />
      <rect x={x + w * 0.1} y={y + 14} width={w * 0.06} height={h - 40} rx={4} fill="#fff" opacity="0.45" />
      <rect x={cx - w * 0.22} y={y - 22} width={w * 0.44} height={24} rx={5} fill="#2e2b27" />
      <rect x={cx - 7} y={y - 62} width={14} height={42} fill="#2e2b27" />
      <rect x={cx - 40} y={y - 72} width={70} height={16} rx={6} fill="#2e2b27" />
      <rect x={cx - 52} y={y - 68} width={18} height={8} rx={3} fill="#2e2b27" />
    </g>
  );
}

const IVORY = "#f6f1ea";

export const SKIN: Record<string, Drawing> = {
  "skin.hero": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#141a13"], [0.55, "#26301f"], [1, "#3b4631"]], 1, 0.4)}
        {lin(`${id}-beam`, [[0, "#fff4dc", 0.22], [1, "#fff4dc", 0]], 0.3, 1)}
        {lin(`${id}-amber`, [[0, "#b8743a"], [0.5, "#8a4c1f"], [1, "#5e3012"]], 1, 0)}
        {lin(`${id}-stone`, [[0, "#d9d0c1"], [1, "#a89d8a"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <g opacity="0.28" filter={`url(#${id}-soft)`}>
        <Leaf x={770} y={-10} s={1.2} r={200} fill="#000" />
        <Leaf x={640} y={-40} s={0.9} r={165} fill="#000" />
      </g>
      <polygon points="430,0 610,0 760,600 360,600" fill={`url(#${id}-beam)`} />
      <Shadow id={id} cx={575} cy={505} rx={170} ry={26} o={0.5} />
      <Cylinder cx={575} top={430} w={300} h={90} side={`url(#${id}-stone)`} topFill="#e4dccf" />
      <Shadow id={id} cx={580} cy={432} rx={60} ry={12} o={0.45} />
      <Dropper id={id} cx={580} base={432} w={104} h={190} glass="amber" liquid="#c77b3a" cap="#1d1c1a" />
      <circle cx={455} cy={448} r={9} fill="#fff" opacity="0.18" />
      <circle cx={470} cy={470} r={5} fill="#fff" opacity="0.14" />
      <circle cx={700} cy={455} r={7} fill="#fff" opacity="0.16" />
      <g opacity="0.9">
        <Leaf x={330} y={620} s={0.75} r={-28} fill="#4f6243" />
      </g>
      <Grain id={id} />
    </>
  ),
  "skin.serum": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#cdd5c3"], [1, "#a9b59a"]])}
        {lin(`${id}-amber`, [[0, "#b8743a"], [0.5, "#8a4c1f"], [1, "#5e3012"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="440" width="800" height="160" fill="#97a487" />
      <g opacity="0.55">
        <Fern x={150} y={600} s={1.4} r={-18} fill="#7b8a6a" />
      </g>
      <Shadow id={id} cx={430} cy={470} rx={90} ry={16} o={0.35} />
      <Dropper id={id} cx={420} base={470} w={128} h={230} glass="amber" liquid="#c77b3a" cap="#23211e" />
      <Grain id={id} />
    </>
  ),
  "skin.serum-gold": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#f3e7d3"], [1, "#e2cfae"]])}
        {lin(`${id}-gold`, [[0, "#e7c27a"], [0.5, "#c99b4b"], [1, "#9d7130"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <circle cx={560} cy={180} r={120} fill="#fbf3e2" opacity="0.7" />
      <rect y="450" width="800" height="150" fill="#d8c29d" />
      <Shadow id={id} cx={410} cy={478} rx={95} ry={16} o={0.3} />
      <Dropper id={id} cx={400} base={478} w={128} h={230} glass="gold" liquid="#f0c46a" cap="#b08d57" />
      <circle cx={560} cy={470} r={22} fill="#f7d88f" opacity="0.8" />
      <circle cx={600} cy={482} r={12} fill="#f2c36a" opacity="0.8" />
      <Grain id={id} />
    </>
  ),
  "skin.cleanser": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#ece3d5"], [1, "#d9ccb7"]])}
        {lin(`${id}-frost`, [[0, "#f6f4ef"], [0.6, "#e2ddd3"], [1, "#c9c2b5"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="460" width="800" height="140" fill="#cdbfa8" />
      <Shadow id={id} cx={400} cy={488} rx={110} ry={18} o={0.3} />
      <Pump id={id} cx={390} base={488} w={140} h={260} body="frost" />
      <ellipse cx={560} cy={478} rx={46} ry={18} fill="#b9ab94" />
      <ellipse cx={556} cy={472} rx={40} ry={14} fill="#cfc2ad" />
      <Grain id={id} />
    </>
  ),
  "skin.jar": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#e9e2d6"], [1, "#d4c8b5"]])}
        {lin(`${id}-glass`, [[0, "#efe9df"], [0.5, "#d8cfc1"], [1, "#bfb3a0"]], 1, 0)}
        {rad(`${id}-cream`, [[0, "#ffffff"], [1, "#eee8de"]], 0.4, 0.4, 0.7)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="440" width="800" height="160" fill="#c9bba4" />
      <Shadow id={id} cx={360} cy={470} rx={140} ry={22} o={0.3} />
      <Cylinder cx={350} top={350} w={230} h={120} side={`url(#${id}-glass)`} topFill={`url(#${id}-cream)`} rim="#a99c88" />
      <path d="M290,352 C320,330 360,372 392,346 C410,334 420,356 404,362" stroke="#e2dacd" strokeWidth="6" fill="none" strokeLinecap="round" />
      <Label x={250} y={395} w={200} h={52} fill="#f7f3ec" ink="#3b362e" />
      <Shadow id={id} cx={575} cy={482} rx={95} ry={14} o={0.25} />
      <g transform="rotate(-14 570 440)">
        <Cylinder cx={570} top={428} w={190} h={36} side="#2e3a2b" topFill="#3d4b39" />
      </g>
      <Grain id={id} />
    </>
  ),
  "skin.tube": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#f1ebe1"], [1, "#e0d5c3"]])}
        {lin(`${id}-alu`, [[0, "#f4f4f2"], [0.45, "#c9cac6"], [0.55, "#dedfdb"], [1, "#9fa19c"]], 0, 1)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <path d="M0,470 C200,430 600,520 800,460 L800,600 L0,600 Z" fill="#e6dccb" />
      <path d="M0,500 C220,470 560,560 800,500" stroke="#d2c6b1" strokeWidth="3" fill="none" />
      <Shadow id={id} cx={410} cy={440} rx={250} ry={30} o={0.3} />
      <g transform="rotate(-12 400 380)">
        <path d="M190,330 L560,345 L560,415 L190,430 Z" fill={`url(#${id}-alu)`} />
        <rect x={170} y={325} width={30} height={110} rx={4} fill="#b5b6b1" />
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={174} y={330 + i * 21} width={22} height={3} fill="#8f908b" />
        ))}
        <rect x={556} y={358} width={70} height={44} rx={8} fill="#2e3a2b" />
        <Label x={270} y={355} w={200} h={50} fill="#f6f1ea" ink="#2e3a2b" />
      </g>
      <circle cx={640} cy={250} r={70} fill="#f8e7b8" opacity="0.55" />
      <Grain id={id} />
    </>
  ),
  "skin.oil": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#f1dcd3"], [1, "#d9b9aa"]])}
        {rad(`${id}-glass`, [[0, "#f3c3b0"], [0.7, "#c98b7b"], [1, "#8c5547"]], 0.35, 0.35, 0.75)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="450" width="800" height="150" fill="#cfa797" />
      <Shadow id={id} cx={405} cy={482} rx={110} ry={18} o={0.3} />
      <circle cx={400} cy={385} r={105} fill={`url(#${id}-glass)`} />
      <ellipse cx={365} cy={345} rx={22} ry={40} fill="#fff" opacity="0.35" transform="rotate(30 365 345)" />
      <rect x={378} y={250} width={44} height={40} fill="#c08a78" />
      <rect x={370} y={210} width={60} height={46} rx={6} fill="#2a2420" />
      <Label x={335} y={380} w={130} h={46} fill="#faf2ec" ink="#5a3a30" />
      <path d="M560,470 c10,-30 40,-30 40,0 c0,20 -40,20 -40,0" fill="#e6a99a" opacity="0.8" />
      <Grain id={id} />
    </>
  ),
  "skin.mist": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#dfe6e0"], [1, "#c3cfc5"]])}
        {lin(`${id}-glass`, [[0, "#f4f7f4"], [0.6, "#d9e1da"], [1, "#b3c0b5"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <rect y="470" width="800" height="130" fill="#b4c2b6" />
      <Shadow id={id} cx={405} cy={496} rx={80} ry={14} o={0.3} />
      <rect x={350} y={200} width={110} height={296} rx={30} fill={`url(#${id}-glass)`} />
      <Label x={362} y={300} w={86} h={90} fill="#f8faf8" ink="#3b4a3f" />
      <rect x={372} y={160} width={66} height={44} rx={8} fill="#2e3a2b" />
      <rect x={438} y={172} width={20} height={10} rx={4} fill="#2e3a2b" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <circle key={i} cx={480 + i * 18} cy={170 + ((i * 37) % 30) - 10} r={3 + (i % 3)} fill="#fff" opacity={0.5 - i * 0.05} />
      ))}
      <Grain id={id} />
    </>
  ),
  "skin.set": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#eee6d8"], [1, "#d8cab3"]])}
        {lin(`${id}-amber`, [[0, "#b8743a"], [0.5, "#8a4c1f"], [1, "#5e3012"]], 1, 0)}
        {lin(`${id}-frost`, [[0, "#f6f4ef"], [0.6, "#e2ddd3"], [1, "#c9c2b5"]], 1, 0)}
        {lin(`${id}-glass`, [[0, "#efe9df"], [0.5, "#d8cfc1"], [1, "#bfb3a0"]], 1, 0)}
        {lin(`${id}-alu`, [[0, "#f4f4f2"], [0.5, "#c9cac6"], [1, "#9fa19c"]], 1, 0)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <path d="M0,430 L800,410 L800,600 L0,600 Z" fill="#e9dfcf" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <line key={i} x1={0} y1={440 + i * 22} x2={800} y2={420 + i * 22} stroke="#d6c9b4" strokeWidth="2" />
      ))}
      <Shadow id={id} cx={400} cy={470} rx={320} ry={26} o={0.28} />
      <Pump id={id} cx={170} base={470} w={100} h={210} body="frost" />
      <Dropper id={id} cx={330} base={470} w={84} h={160} glass="amber" liquid="#c77b3a" cap="#1f1d1a" />
      <Cylinder cx={480} top={400} w={150} h={70} side={`url(#${id}-glass)`} topFill="#e9e3d8" />
      <rect x={590} y={250} width={74} height={220} rx={10} fill={`url(#${id}-alu)`} />
      <rect x={598} y={226} width={58} height={30} rx={6} fill="#2e3a2b" />
      <Label x={596} y={320} w={62} h={70} fill="#f6f1ea" ink="#2e3a2b" />
      <Grain id={id} />
    </>
  ),
  "skin.texture": (id) => (
    <>
      <Defs id={id}>
        {lin(`${id}-bg`, [[0, "#d9cdbb"], [1, "#bfae95"]])}
        {rad(`${id}-dish`, [[0, "#fbf8f3"], [0.8, "#ece4d8"], [1, "#d6cab8"]])}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <Shadow id={id} cx={410} cy={330} rx={260} ry={200} o={0.25} />
      <circle cx={400} cy={300} r={240} fill={`url(#${id}-dish)`} />
      <circle cx={400} cy={300} r={240} fill="none" stroke="#cbbfac" strokeWidth="3" />
      <path d="M300,300 C300,220 420,200 470,250 C520,300 480,380 400,380 C330,380 320,320 360,300 C400,280 440,310 420,335" stroke="#fffdf9" strokeWidth="34" fill="none" strokeLinecap="round" />
      <path d="M300,300 C300,220 420,200 470,250 C520,300 480,380 400,380 C330,380 320,320 360,300 C400,280 440,310 420,335" stroke="#e8dfd1" strokeWidth="4" fill="none" strokeLinecap="round" transform="translate(4 8)" opacity="0.7" />
      <Grain id={id} />
    </>
  ),
  "skin.leaves": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-bg`, [[0, "#eef0e6"], [1, "#d7dccb"]], 1, 1)}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
      <g opacity="0.22" filter={`url(#${id}-soft)`} transform="translate(40 30)">
        <Leaf x={520} y={640} s={1.4} r={-20} fill="#000" />
      </g>
      <Leaf x={500} y={640} s={1.4} r={-20} fill="#5d7250" />
      <Leaf x={250} y={660} s={1.1} r={24} fill="#7a8f69" />
      <Fern x={700} y={620} s={1.6} r={-35} fill="#8fa07c" />
      <Fern x={90} y={640} s={1.3} r={30} fill="#a3b28f" />
      <Grain id={id} />
    </>
  ),
  "skin.ritual": (id) => (
    <>
      <Defs id={id}>
        {rad(`${id}-water`, [[0, "#cfd8d0"], [1, "#8fa198"]], 0.5, 0.5, 0.8)}
        {rad(`${id}-stone`, [[0, "#8b8c86"], [1, "#3d3f3a"]], 0.35, 0.3, 0.8)}
      </Defs>
      <rect width="800" height="600" fill={`url(#${id}-water)`} />
      {[60, 110, 170, 240, 320].map((r, i) => (
        <ellipse key={r} cx={420} cy={320} rx={r * 1.5} ry={r * 0.55} fill="none" stroke="#f2f5f1" strokeWidth={3 - i * 0.4} opacity={0.7 - i * 0.12} />
      ))}
      <Shadow id={id} cx={430} cy={340} rx={110} ry={30} o={0.35} />
      <ellipse cx={420} cy={315} rx={100} ry={52} fill={`url(#${id}-stone)`} />
      <ellipse cx={395} cy={298} rx={40} ry={12} fill="#fff" opacity="0.18" />
      <Grain id={id} />
    </>
  ),
  "skin.placeholder": (id) => (
    <>
      <Defs id={id}>{lin(`${id}-bg`, [[0, IVORY], [1, "#e2d8c8"]])}</Defs>
      <rect width="800" height="600" fill={`url(#${id}-bg)`} />
    </>
  ),
};
