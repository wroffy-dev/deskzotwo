import type { ReactNode } from "react";
import type { Section } from "@/lib/sites/studio/schema";
import { alignClasses, blockClasses, headingClasses, isCentered } from "@/components/sites/studio/style";
import { action, Body, Btn, Eyebrow, Heading, str, type Ctx } from "@/components/sites/studio/ui";

/**
 * What every section's drawing shares (src/components/sites/studio/sections.tsx and ./elements.tsx): how a section is
 * drawn, its usual spacing, and the heading block most sections open with.
 */

export type Render = (c: Ctx, s: Section, first: boolean) => ReactNode;

export const PAD = { top: "l", bottom: "l" } as const;

/** The heading block most sections open with: label, heading, introduction, and a button beside them if asked. */
export function Head({ c, s, size = "l", center, actionKey, as = "h2", className = "" }: { c: Ctx; s: Section; size?: "s" | "m" | "l" | "xl"; center?: boolean; actionKey?: string; as?: "h1" | "h2"; className?: string }) {
  const p = s.props;
  const eyebrow = str(p.eyebrow);
  const heading = str(p.heading);
  const intro = str(p.intro);
  const btn = actionKey ? action(p[actionKey]) : null;
  if (!eyebrow && !heading && !intro && !btn) return null;
  const fallback = center ? "center" : "start";
  return (
    <div className={`flex flex-col gap-6 @3xl:flex-row @3xl:items-end @3xl:justify-between ${className}`}>
      <div className={`max-w-3xl space-y-4 ${alignClasses(s.style, fallback)} ${blockClasses(s.style, fallback)}`}>
        <Eyebrow c={c} text={eyebrow} />
        <Heading c={c} as={as} text={heading} size={headingClasses(c.doc, s.style, size)} />
        <Body c={c} text={intro} path="intro" className="text-lg" />
      </div>
      {btn && !isCentered(s.style, fallback) && <Btn c={c} a={btn} path={actionKey!} second className="shrink-0" />}
    </div>
  );
}

/** A button under a section's content, when the heading block didn't take it. */
export function Foot({ c, s, actionKey = "action", center }: { c: Ctx; s: Section; actionKey?: string; center?: boolean }) {
  const btn = action(s.props[actionKey]);
  if (!btn || !isCentered(s.style, center ? "center" : "start")) return null;
  return (
    <div className="mt-10 flex justify-center">
      <Btn c={c} a={btn} path={actionKey} second />
    </div>
  );
}
