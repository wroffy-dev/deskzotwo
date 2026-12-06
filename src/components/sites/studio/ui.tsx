import type { ReactNode } from "react";
import {
  Accessibility,
  Baby,
  Cake,
  Calendar,
  Check,
  Clock,
  Coffee,
  Droplet,
  FlaskConical,
  Gift,
  Hand,
  Heart,
  Leaf,
  MapPin,
  Moon,
  Phone,
  RotateCcw,
  Shield,
  Smile,
  Sparkles,
  Sun,
  Truck,
  Wallet,
  Wheat,
  type LucideIcon,
} from "lucide-react";
import type { Action, DocPage, IconKey, ImageRef, SectionType, SiteDoc } from "@/lib/sites/studio/schema";
import { hoursLines, rupees, type Product, type SiteData } from "@/lib/sites/studio/data";
import { Picture } from "@/components/sites/studio/art";
import { siteHref } from "@/components/sites/studio/href";
import type { SiteMode } from "@/components/sites/studio/demo/store";
import type { SiteLive } from "@/lib/sites/block-modules";

/**
 * The small pieces every studio section is drawn with: the context a section is rendered in, headings, buttons,
 * product cards and icons. No state and nothing server-only, so the editor's canvas renders the same sections in the
 * browser as the published site renders on the server.
 */

export type Ctx = {
  doc: SiteDoc;
  data: SiteData;
  page: DocPage;
  /** The product a product page is showing. */
  product: Product | null;
  mode: SiteMode;
  /** Where the site's own paths start, inside a preview. */
  base: string;
  /** In the editor: sections and fields carry the marks a click selects them by. */
  editing: boolean;
  /** Where products are: "/products" — the product page's address. */
  productBase: string;
  /** What the workspace's modules hold now, for its own sections (./business.tsx): absent on a design's picture. */
  business?: SiteLive | null;
};

/** The mark a field carries in the editor ("heading", "items.2.title"), so clicking it selects it. */
export const fld = (c: Ctx, path: string) => (c.editing ? { "data-field": path } : {});

export const link = (c: Ctx, href: string) => siteHref(c.base, href);
export const productHref = (c: Ctx, p: Pick<Product, "slug">) => link(c, `${c.productBase}/${p.slug}`);

/** The address of the page holding a section of `type` — where "Book", "Checkout" and "Order" lead. A page of its own wins over the home page. */
export function pageWith(doc: SiteDoc, type: SectionType, fallback: string): string {
  const has = (p: DocPage) => p.kind === "standard" && p.sections.some((s) => s.type === type && !s.hidden);
  const page = doc.pages.find((p) => p.slug !== "home" && has(p)) ?? doc.pages.find(has);
  return page ? (page.slug === "home" ? "/" : `/${page.slug}`) : fallback;
}

export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const img = (v: unknown) => (v && typeof v === "object" ? (v as ImageRef) : null);
export const action = (v: unknown): Action | null => (v && typeof v === "object" && str((v as Action).label) && str((v as Action).href) ? (v as Action) : null);

const ICON: Record<IconKey, LucideIcon> = {
  sparkles: Sparkles,
  leaf: Leaf,
  droplet: Droplet,
  sun: Sun,
  moon: Moon,
  shield: Shield,
  clock: Clock,
  calendar: Calendar,
  "map-pin": MapPin,
  phone: Phone,
  heart: Heart,
  smile: Smile,
  baby: Baby,
  truck: Truck,
  "rotate-ccw": RotateCcw,
  gift: Gift,
  cake: Cake,
  wheat: Wheat,
  check: Check,
  accessibility: Accessibility,
  wallet: Wallet,
  flask: FlaskConical,
  hand: Hand,
  coffee: Coffee,
};

export function Icon({ name, className = "h-5 w-5" }: { name: unknown; className?: string }) {
  const Of = ICON[(typeof name === "string" ? name : "check") as IconKey] ?? Check;
  return <Of className={className} aria-hidden="true" strokeWidth={1.6} />;
}

/** The small label over a heading, in capitals or as written as the site's tokens say. */
export function Eyebrow({ c, text, path = "eyebrow", className = "" }: { c: Ctx; text: string; path?: string; className?: string }) {
  if (!text) return null;
  const upper = c.doc.tokens.eyebrowCase === "upper";
  return (
    <p {...fld(c, path)} className={`${upper ? "text-xs uppercase tracking-[0.18em]" : "text-sm"} font-medium text-[var(--s-muted)] ${className}`}>
      {text}
    </p>
  );
}

/** A section heading. The page's first heading is its h1. */
export function Heading({ c, text, as = "h2", size, path = "heading", className = "" }: { c: Ctx; text: string; as?: "h1" | "h2" | "h3"; size: string; path?: string; className?: string }) {
  if (!text) return null;
  const Tag = as;
  return (
    <Tag {...fld(c, path)} className={`studio-h text-balance ${size} ${className}`}>
      {text}
    </Tag>
  );
}

export function Body({ c, text, path, className = "" }: { c: Ctx; text: string; path: string; className?: string }) {
  if (!text) return null;
  return (
    <p {...fld(c, path)} className={`whitespace-pre-line text-pretty leading-relaxed text-[var(--s-muted)] ${className}`}>
      {text}
    </p>
  );
}

/** A button that is a link: the main one filled, the second outlined. */
export function Btn({ c, a, path, second, className = "" }: { c: Ctx; a: Action | null; path: string; second?: boolean; className?: string }) {
  if (!a) return null;
  return (
    <a {...fld(c, path)} href={link(c, a.href)} className={`${second ? "studio-btn-2" : "studio-btn"} ${className}`}>
      {a.label}
    </a>
  );
}

export function Buttons({ c, primary, secondary, center, className = "" }: { c: Ctx; primary: Action | null; secondary?: Action | null; center?: boolean; className?: string }) {
  if (!primary && !secondary) return null;
  return (
    <div className={`flex flex-wrap gap-3 ${center ? "justify-center" : ""} ${className}`}>
      <Btn c={c} a={primary} path="primary" />
      <Btn c={c} a={secondary ?? null} path="secondary" second />
    </div>
  );
}

/** A picture in a box of a set shape, with the section's card colour behind it while there is none. */
export function Frame({ c, image, path, className, eager }: { c: Ctx; image: ImageRef | null; path: string; className: string; eager?: boolean }) {
  return (
    <div {...fld(c, path)} className={`overflow-hidden bg-[var(--s-card)] ${className}`}>
      <Picture image={image} className="h-full w-full" eager={eager} />
      {!image && c.editing && <span className="flex h-full w-full items-center justify-center text-sm text-[var(--s-muted)]">Choose a picture</span>}
    </div>
  );
}

/** A price as a shop shows it: what it costs now, and what it was if it truly was more. */
export function Price({ p, className = "" }: { p: Product; className?: string }) {
  const from = p.options.some((o) => o.kind === "choice" && o.values.some((v) => v.priceDelta > 0));
  return (
    <span className={`tabular-nums ${className}`}>
      {from && <span className="text-[var(--s-muted)]">From </span>}
      {rupees(p.price)}
      {p.compareAt !== null && p.compareAt > p.price && (
        <s className="ml-2 text-[var(--s-muted)]">
          <span className="sr-only">was </span>
          {rupees(p.compareAt)}
        </s>
      )}
    </span>
  );
}

/** A product in a grid: picture, name, a line, price. The whole card is one link. */
export function ProductCard({ c, p, shape = "aspect-[4/5]", sizes = "text-lg", extra }: { c: Ctx; p: Product; shape?: string; sizes?: string; extra?: ReactNode }) {
  return (
    <article className="group relative flex flex-col gap-3">
      <div className={`relative overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)] ${shape}`}>
        <Picture image={p.image} className="h-full w-full transition-transform duration-500 motion-safe:group-hover:scale-[1.03]" decorative />
        {(p.badge || !p.available) && (
          <span className="absolute left-3 top-3 rounded-[var(--rb)] bg-[var(--s-bg)] px-2.5 py-1 text-xs font-medium text-[var(--s-fg)]">{p.available ? p.badge : "Back soon"}</span>
        )}
      </div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className={`studio-h leading-snug ${sizes}`}>
            <a href={productHref(c, p)} className="after:absolute after:inset-0 after:content-['']">
              {p.name}
            </a>
          </h3>
          {p.tagline && <p className="mt-0.5 text-sm text-[var(--s-muted)]">{p.tagline}</p>}
        </div>
        <Price p={p} className="shrink-0 text-[15px]" />
      </div>
      {extra}
    </article>
  );
}

/** The usual inside of a section: centred to its width, with side margins that grow with the screen. */
export function Inner({ width, className = "", children }: { width: string; className?: string; children: ReactNode }) {
  return <div className={`mx-auto w-full px-5 @3xl:px-10 ${width} ${className}`}>{children}</div>;
}

/** Opening hours, as lines a person reads ("Monday – Saturday · 10 am – 7:30 pm"). */
export function HoursList({ data, className = "" }: { data: SiteData; className?: string }) {
  const lines = data.hours.length ? hoursLines(data.hours) : [];
  if (!lines.length) return null;
  return (
    <dl className={`space-y-1.5 ${className}`}>
      {lines.map((l) => (
        <div key={l.days} className="flex flex-wrap justify-between gap-x-4">
          <dt>{l.days}</dt>
          <dd className="tabular-nums text-[var(--s-muted)]">{l.time}</dd>
        </div>
      ))}
    </dl>
  );
}
