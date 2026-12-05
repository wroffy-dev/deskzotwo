import type { ReactNode } from "react";

/**
 * Drawing primitives for the studio's own pictures (./skin.tsx, ./dental.tsx, ./bakery.tsx). Every picture is drawn
 * here, in SVG, by Deskzo: no photograph, no outside file, nothing to license. Each is drawn on an 800 × 600 canvas
 * and cropped to its frame like a photograph would be (`preserveAspectRatio … slice`).
 *
 * Gradient and filter ids are prefixed with the picture's key. Two copies of one picture on a page share ids, which is
 * harmless: the definitions are the same.
 */

export type Drawing = (id: string) => ReactNode;

export function Defs({ id, children }: { id: string; children?: ReactNode }) {
  return (
    <defs>
      <filter id={`${id}-blur`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="14" />
      </filter>
      <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="5" />
      </filter>
      <filter id={`${id}-grain`}>
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.05 0" />
        <feComposite in2="SourceGraphic" operator="in" />
      </filter>
      {children}
    </defs>
  );
}

export const lin = (id: string, stops: [number, string, number?][], x2 = 0, y2 = 1) => (
  <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>
    {stops.map(([o, c, a], i) => (
      <stop key={i} offset={o} stopColor={c} stopOpacity={a ?? 1} />
    ))}
  </linearGradient>
);

export const rad = (id: string, stops: [number, string, number?][], cx = 0.5, cy = 0.5, r = 0.6) => (
  <radialGradient id={id} cx={cx} cy={cy} r={r}>
    {stops.map(([o, c, a], i) => (
      <stop key={i} offset={o} stopColor={c} stopOpacity={a ?? 1} />
    ))}
  </radialGradient>
);

/** A soft contact shadow under an object. */
export const Shadow = ({ id, cx, cy, rx, ry, o = 0.28 }: { id: string; cx: number; cy: number; rx: number; ry: number; o?: number }) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#1a120c" opacity={o} filter={`url(#${id}-blur)`} />;

/** A fine paper grain over the whole picture, so flat colour reads as a surface. */
export const Grain = ({ id }: { id: string }) => <rect width="800" height="600" fill="#fff" filter={`url(#${id}-grain)`} opacity="0.6" />;

/** A cylinder seen slightly from above: plinths, jars, tins, cakes. */
export function Cylinder({ cx, top, w, h, side, topFill, rim }: { cx: number; top: number; w: number; h: number; side: string; topFill: string; rim?: string }) {
  const ry = w * 0.16;
  return (
    <g>
      <path d={`M${cx - w / 2},${top} L${cx - w / 2},${top + h} A${w / 2},${ry} 0 0 0 ${cx + w / 2},${top + h} L${cx + w / 2},${top} Z`} fill={side} />
      <ellipse cx={cx} cy={top} rx={w / 2} ry={ry} fill={topFill} />
      {rim && <ellipse cx={cx} cy={top} rx={w / 2} ry={ry} fill="none" stroke={rim} strokeWidth="2" opacity="0.6" />}
    </g>
  );
}

/** A label: a band with two lines of "type" that suggest words without being any brand's. */
export function Label({ x, y, w, h, fill, ink }: { x: number; y: number; w: number; h: number; fill: string; ink: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={fill} />
      <rect x={x + w * 0.2} y={y + h * 0.28} width={w * 0.6} height={Math.max(3, h * 0.09)} fill={ink} opacity="0.85" />
      <rect x={x + w * 0.3} y={y + h * 0.5} width={w * 0.4} height={Math.max(2, h * 0.05)} fill={ink} opacity="0.5" />
      <rect x={x + w * 0.25} y={y + h * 0.66} width={w * 0.5} height={Math.max(2, h * 0.04)} fill={ink} opacity="0.35" />
    </g>
  );
}

/** A monstera-like leaf (an original outline), rotated about its stem. */
export function Leaf({ x, y, s, r, fill }: { x: number; y: number; s: number; r: number; fill: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path
        d="M0,0 C-40,-30 -90,-80 -95,-150 C-98,-205 -60,-250 0,-262 C60,-250 98,-205 95,-150 C90,-80 40,-30 0,0 Z M-6,-30 L-60,-95 L-50,-100 Z M6,-60 L70,-120 L74,-108 Z M-4,-120 L-80,-170 L-74,-180 Z M4,-150 L76,-200 L72,-210 Z"
        fill={fill}
        fillRule="evenodd"
      />
      <path d="M0,0 L0,-250" stroke="#000" strokeOpacity="0.15" strokeWidth="3" fill="none" />
    </g>
  );
}

/** A simple fern frond. */
export function Fern({ x, y, s, r, fill }: { x: number; y: number; s: number; r: number; fill: string }) {
  const leaves = Array.from({ length: 11 }, (_, i) => i);
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d="M0,0 Q4,-120 0,-240" stroke={fill} strokeWidth="4" fill="none" />
      {leaves.map((i) => {
        const yy = -20 - i * 20;
        const len = 70 - i * 5;
        return (
          <g key={i}>
            <ellipse cx={-len / 2} cy={yy} rx={len / 2} ry="7" fill={fill} transform={`rotate(-25 0 ${yy})`} />
            <ellipse cx={len / 2} cy={yy} rx={len / 2} ry="7" fill={fill} transform={`rotate(25 0 ${yy})`} />
          </g>
        );
      })}
    </g>
  );
}
