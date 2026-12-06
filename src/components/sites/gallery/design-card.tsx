import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { CalendarDays, Check, Clock, Eye, HelpCircle, Image as ImageIcon, Mail, Package, Repeat, ShoppingBag, Tag, Users } from "lucide-react";
import { buttonClasses, ButtonLink } from "@/components/site/ui";
import { DesignShot } from "@/components/sites/gallery/design-shot";
import { configureHref } from "@/lib/sites/configurator";
import { designHref, previewHref } from "@/lib/sites/gallery";
import type { HubDesign } from "@/lib/sites/template-hub";
import { cn } from "@/lib/utils";

/**
 * A design on sale as a card, as deskzo.com/sites and the industry pages (/sites/for/<industry>) show it: its real
 * front page shrunk on a computer and, for a version-2 design, on a phone; its name, industry and page count; what it
 * lets visitors do; Preview, and "Use this design" (or "Get an estimate" for a premium design), which opens the
 * configurator (/sites/configure/<design>).
 */

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What a design lets visitors do, as its card says it, with a picture for each. */
const ABILITY_ICONS: Record<string, LucideIcon> = {
  "Online booking": CalendarDays,
  "Team profiles": Users,
  "Treatments with prices": Tag,
  "Product pages": Package,
  "Bag and checkout": ShoppingBag,
  Routines: Repeat,
  "Visual menu": ImageIcon,
  "Order for pickup": Clock,
  "Questions and answers": HelpCircle,
  "Enquiry form": Mail,
};

/** A computer's window around a picture of a website: three dots, then the site. */
export function Window({ children, className, bar = "h-5" }: { children: ReactNode; className?: string; bar?: string }) {
  return (
    <div className={cn("overflow-hidden bg-white", className)}>
      <div aria-hidden="true" className={cn("flex items-center gap-1 border-b border-black/10 bg-[#f1f3f5] px-2.5", bar)}>
        <span className="h-1.5 w-1.5 rounded-full bg-black/20" />
        <span className="h-1.5 w-1.5 rounded-full bg-black/20" />
        <span className="h-1.5 w-1.5 rounded-full bg-black/20" />
      </div>
      {children}
    </div>
  );
}

/** A phone's frame around a picture of a website, for laying over a computer's window. */
export function PhoneFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-[1.1rem] border-[5px] border-slate-950 bg-slate-950 shadow-[0_16px_30px_-14px_rgb(0_0_0/0.5)]", className)}>
      <div className="overflow-hidden rounded-[0.75rem] bg-white">{children}</div>
    </div>
  );
}

export function TierBadge({ tier }: { tier: "FREE" | "PREMIUM" }) {
  return (
    <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", tier === "FREE" ? "bg-success-bg text-success" : "bg-warning-bg text-warning")}>
      {tier === "FREE" ? "Free" : "Premium"}
    </span>
  );
}

/**
 * A design's card. The thumbnail is a real website with links of its own, and a link can't hold a link, so its click is
 * a link laid over it, out of the keyboard's way: the design's name under it is the same link.
 */
export function DesignCard({ design: t, headingLevel = 3 }: { design: HubDesign; headingLevel?: 2 | 3 }) {
  const things = (t.studio ? t.studio.abilities : t.highlights).slice(0, 3);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-sm transition-shadow duration-200 hover:shadow-md">
      <div className="relative px-5 pt-5 sm:px-7 sm:pt-7" style={{ background: `color-mix(in srgb, ${t.accent} 10%, var(--surface))` }}>
        <Window className="rounded-t-xl shadow-[0_12px_32px_-16px_rgb(22_25_29/0.35)]">
          <DesignShot design={t} sections={2} label={`${t.name}: the front page on a computer`} />
        </Window>
        {t.studio && (
          <PhoneFrame className="absolute bottom-3 right-4 w-[19%] min-w-16 sm:right-6">
            <DesignShot design={t} phone sections={1} label={`${t.name}: the front page on a phone`} />
          </PhoneFrame>
        )}
        <Link href={designHref(t.key)} tabIndex={-1} aria-hidden="true" className="absolute inset-0">
          <span className="sr-only">{t.name}</span>
        </Link>
      </div>
      <div className="flex flex-1 flex-col gap-3.5 p-5 sm:p-7">
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-3">
            <Heading className="text-xl font-semibold tracking-tight text-text">
              <Link href={designHref(t.key)} className="hover:underline">
                {t.name}
              </Link>
            </Heading>
            <TierBadge tier={t.tier} />
          </div>
          <p className="text-sm text-muted">
            {t.category.name} · {plural(t.pages, "page")}
          </p>
        </div>
        {t.summary && <p className="text-[15px] leading-6 text-text">{t.summary}</p>}
        {things.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="What it does">
            {things.map((thing) => {
              // "Online booking (coming soon)" keeps its icon (src/lib/sites/catalogue.ts marks what a live site doesn't do yet).
              const Icon = ABILITY_ICONS[thing.replace(/ \(coming soon\)$/, "")] ?? Check;
              return (
                <li key={thing} className="inline-flex items-center gap-1.5 rounded-lg bg-surface-sunken px-2.5 py-1.5 text-[13px] text-text">
                  <Icon aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                  {thing}
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-auto flex flex-wrap gap-2.5 pt-2">
          <Link href={previewHref(t.key)} className={cn(buttonClasses("secondary", "lg"), "flex-1 basis-36")} aria-label={`Preview ${t.name}`}>
            <Eye aria-hidden="true" className="h-4 w-4" />
            Preview
          </Link>
          <ButtonLink href={configureHref(t.key)} label={t.tier === "FREE" ? "Use this design" : "Get an estimate"} size="lg" className="flex-1 basis-36" />
        </div>
      </div>
    </article>
  );
}
