import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDown,
  ArrowRight,
  BedDouble,
  Building2,
  CalendarDays,
  ChartColumn,
  Check,
  CircleHelp,
  Clock,
  Dumbbell,
  FileText,
  Gift,
  GraduationCap,
  House,
  Images,
  Inbox,
  Info,
  MapPin,
  Phone,
  Play,
  Rocket,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Users,
  UtensilsCrossed,
  Video,
  Wrench,
} from "lucide-react";
import { JsonLdScript, requestOrigin } from "@/components/site/page-view";
import { Reveal } from "@/components/site/motion";
import { Breadcrumbs, buttonClasses, Container, PillLink, SampleBadge } from "@/components/site/ui";
import { DesignCard, PhoneFrame, Window } from "@/components/sites/gallery/design-card";
import { DesignShot } from "@/components/sites/gallery/design-shot";
import { breadcrumbLd } from "@/lib/seo/schema";
import type { JsonLd } from "@/lib/seo/types";
import { designHref, previewHref } from "@/lib/sites/gallery";
import { industryPage, pagesShown, type DesignedPage, type IndustryPage, type NeedIcon, type PlannedPage, type SampleEnquiry, type ShowcaseIcon } from "@/lib/sites/industry-pages";
import { templateHub, type HubDesign } from "@/lib/sites/template-hub";
import { cn } from "@/lib/utils";

/**
 * deskzo.com/sites/for/<slug> — Deskzo Sites for one kind of business (src/lib/sites/industry-pages), from a mock the
 * owner approved (6 Dec 2026), and for every kind of business since (owner, 6 Dec 2026: "pages for all now"):
 *
 *   · shown on designs: what a website for it needs, on its designs' own pages, drawn live (`DesignShot`, so they
 *     never go stale); the designs, two compared side by side; three steps; its questions. A design made for another
 *     business says so at the top and above the designs. "Not found" while none of its designs is on sale.
 *   · no design made for it yet, said at the top: what its website needs, each with what a Deskzo website does for it
 *     today; the closest designs to start from; three steps; its questions. "Not found" while no design is on sale at
 *     all (Sites isn't sold from this server).
 *
 * Every claim is what the product does today (src/lib/sites/industry-pages/facts.md).
 */

type Params = { params: Promise<{ industry: string }> };

const SHOWCASE_ICONS: Record<ShowcaseIcon, LucideIcon> = { price: Tag, team: Users, map: MapPin, calendar: CalendarDays, inbox: Inbox, bag: ShoppingBag, menu: UtensilsCrossed, gift: Gift, clock: Clock, sparkles: Sparkles };
const NEED_ICONS: Record<NeedIcon, LucideIcon> = {
  gallery: Images,
  price: Tag,
  team: Users,
  map: MapPin,
  calendar: CalendarDays,
  inbox: Inbox,
  menu: UtensilsCrossed,
  star: Star,
  video: Video,
  faq: CircleHelp,
  phone: Phone,
  bed: BedDouble,
  wrench: Wrench,
  building: Building2,
  chart: ChartColumn,
  school: GraduationCap,
  dumbbell: Dumbbell,
  scissors: Scissors,
  home: House,
  file: FileText,
  shield: ShieldCheck,
  rocket: Rocket,
};
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const counted = (n: number) => (n < WORDS.length ? WORDS[n]! : String(n));
const TICKS = ["Building is free", "Prices in ₹", "HTTPS included", "Hosted in India"];
const HEADING = "text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl";

type Loaded =
  | { page: DesignedPage; designs: HubDesign[]; shown: Set<string> }
  | { page: PlannedPage; closest: { design: HubDesign; why: string }[]; shown: Set<string> };

async function load(slug: string): Promise<Loaded | null> {
  const page = industryPage(slug);
  if (!page) return null;
  const all = (await templateHub()).flatMap((i) => i.designs);
  const byKey = new Map(all.map((d) => [d.key, d]));
  const shown = pagesShown(new Set(byKey.keys()));
  if (!shown.has(page.slug)) return null;
  if (page.kind === "designed") return { page, designs: page.designs.flatMap((k) => byKey.get(k) ?? []), shown };
  return { page, closest: page.closest.flatMap((c) => (byKey.has(c.design) ? [{ design: byKey.get(c.design)!, why: c.why }] : [])), shown };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const found = await load((await params).industry);
  return found ? { title: found.page.title, description: found.page.description, alternates: { canonical: `/sites/for/${found.page.slug}` } } : {};
}

/** "Two designs to start from, one of them free." — from the designs on sale now. */
function designsLine(designs: HubDesign[]): string {
  const n = designs.length;
  const free = designs.filter((d) => d.tier === "FREE").length;
  if (n === 1) return free ? "One design to start from, free to publish." : "One design to start from.";
  const tail = free === n ? ", all of them free." : free === 1 ? ", one of them free." : free > 1 ? `, ${counted(free).toLowerCase()} of them free.` : ".";
  return `${counted(n)} designs to start from${tail}`;
}

/** An illustration of the workspace's Website › Enquiries, with the page's sample enquiries. */
function EnquiriesPicture({ rows }: { rows: readonly SampleEnquiry[] }) {
  return (
    <figure className="min-w-0 space-y-3">
      <div aria-hidden="true" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_30px_60px_-36px_rgb(22_25_29/0.35)]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <span>
            <span className="block text-xs text-muted">Website</span>
            <span className="block text-lg font-semibold text-text">Enquiries</span>
          </span>
          <SampleBadge />
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b border-line px-5 py-4 last:border-b-0">
              <span className="text-[15px] font-semibold text-text">
                {r.name} <span className="font-normal text-muted">· from {r.page}</span>
              </span>
              <span className="text-[13px] text-muted">{r.when}</span>
              <span className="text-sm text-text">{r.text}</span>
              <span className="self-start rounded-md bg-success-bg px-2 py-0.5 text-xs font-semibold text-success">Lead</span>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className="text-sm text-muted">An illustration with sample enquiries, as they arrive in your Deskzo workspace.</figcaption>
    </figure>
  );
}

function Ticks({ ink }: { ink: string }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
      {TICKS.map((t) => (
        <li key={t} className="inline-flex items-center gap-1.5">
          <Check aria-hidden="true" className="h-4 w-4" style={{ color: ink }} />
          {t}
        </li>
      ))}
    </ul>
  );
}

function Eyebrow({ page, ink }: { page: IndustryPage; ink: string }) {
  return (
    <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold" style={{ color: ink }}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: page.accent }} />
      {page.eyebrow}
    </p>
  );
}

function Steps({ heading, steps }: { heading: string; steps: [string, string][] }) {
  return (
    <section className="py-16 sm:py-24">
      <Container>
        <h2 className={cn(HEADING, "max-w-3xl")}>{heading}</h2>
        <ol className="mt-10 grid gap-4 md:grid-cols-3">
          {steps.map(([title, text], i) => (
            <li key={title} className="space-y-2.5 rounded-2xl border border-line bg-surface p-6">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand font-semibold text-brand-contrast">{i + 1}</span>
              <h3 className="pt-1.5 text-lg font-semibold text-text">{title}</h3>
              <p className="text-[15px] leading-6 text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

/** Questions, answered with only what is true today. */
function Faq({ page }: { page: IndustryPage }) {
  return (
    <section className="border-y border-line bg-surface-sunken py-16 sm:py-24">
      <Container className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
        <div className="space-y-4">
          <h2 className={HEADING}>{page.faqHeading}</h2>
          <p className="text-muted">
            Something else?{" "}
            <Link href="/contact?topic=sales" className="font-medium text-brand hover:underline">
              Talk to us
            </Link>
            .
          </p>
        </div>
        <div className="border-t border-line">
          {page.faq.map((f, i) => (
            <details key={f.q} open={i === 0} className="group border-b border-line">
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[17px] font-medium text-text [&::-webkit-details-marker]:hidden">
                {f.q}
                <ArrowDown aria-hidden="true" className="h-5 w-5 shrink-0 text-muted transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <p className="max-w-2xl pb-5 text-[15px] leading-7 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

/** Pages close to this one, and the index of every business. */
function Related({ page, shown }: { page: IndustryPage; shown: Set<string> }) {
  const pages = page.related.filter((s) => s !== page.slug && shown.has(s)).flatMap((s) => industryPage(s) ?? []);
  return (
    <section className="py-16 sm:py-24">
      <Container>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Websites for other businesses</h2>
          <Link href="/sites/for" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-brand hover:underline">
            Every kind of business
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
        {pages.length > 0 && (
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {pages.map((r) => (
              <li key={r.slug} className="group relative flex h-full flex-col gap-2 overflow-hidden rounded-2xl border border-line bg-surface p-5 pt-6 transition-shadow hover:shadow-md">
                <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5" style={{ background: r.accent }} />
                <h3>
                  <Link href={`/sites/for/${r.slug}`} className="inline-flex items-center gap-1.5 text-[17px] font-semibold text-text after:absolute after:inset-0 after:rounded-2xl group-hover:text-brand">
                    {r.name}
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </h3>
                <p className="text-sm text-muted">{r.line}</p>
              </li>
            ))}
          </ul>
        )}
      </Container>
    </section>
  );
}

/** The last call to action: a dark band, like /sites'. */
function Cta({ page, primary }: { page: IndustryPage; primary: { href: string; label: string } }) {
  return (
    <section className="pb-16 sm:pb-24">
      <Container>
        <Reveal>
          <div className="site-night relative isolate overflow-hidden rounded-[2.5rem] px-6 py-20 text-center sm:px-12 sm:py-24">
            <div aria-hidden="true" className="site-aurora opacity-60">
              <i />
              <i />
              <i />
            </div>
            <div className="relative mx-auto max-w-3xl">
              <h2 className="text-4xl font-semibold leading-[1.04] tracking-[-0.04em] text-white text-balance sm:text-6xl">{page.cta.heading}</h2>
              <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/70 sm:text-xl">{page.cta.text}</p>
              <div className="mt-10 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                <PillLink href={primary.href} label={primary.label} tone="light" />
                <PillLink href="/contact?topic=sales" label="Talk to us" tone="glass" />
              </div>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

function DesignedView({ page: p, designs, shown }: { page: DesignedPage; designs: HubDesign[]; shown: Set<string> }) {
  const byKey = new Map(designs.map((d) => [d.key, d]));
  const lead = byKey.get(p.lead) ?? designs.find((d) => d.studio) ?? designs[0]!;
  const showcase = p.showcase.filter((s) => s.kind !== "page" || byKey.has(s.design));
  const compare = p.compare && byKey.has(p.compare.a) && byKey.has(p.compare.b) ? { ...p.compare, a: byKey.get(p.compare.a)!, b: byKey.get(p.compare.b)! } : null;
  const ink = `color-mix(in srgb, ${p.accent} 75%, var(--text))`;
  const plural = designs.length !== 1;
  return (
    <>
      {/* The top: the business's colour, lightly, with its leading design on a computer and a phone. */}
      <section className="border-b border-line" style={{ background: `color-mix(in srgb, ${p.accent} 8%, var(--bg))` }}>
        <Container className="pb-14 pt-6 sm:pb-20">
          <Breadcrumbs trail={[{ name: "Deskzo Sites", href: "/sites" }, { name: "Websites for", href: "/sites/for" }]} current={p.name} />
          <div className="mt-8 grid items-center gap-12 lg:mt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] lg:gap-16">
            <div className="flex flex-col items-start gap-6">
              <Eyebrow page={p} ink={ink} />
              <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-text text-balance sm:text-5xl xl:text-6xl">{p.heading}</h1>
              <p className="max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
                {p.intro} {designsLine(designs)}
              </p>
              {p.borrowed && (
                <p className="flex max-w-xl gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-[15px] leading-6 text-muted">
                  <Info aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" style={{ color: ink }} />
                  <span>
                    No design is made for {p.name.toLowerCase()} yet. {lead.name} was made for {p.borrowed.madeFor}, and its pages fit yours.{" "}
                    <Link href="#designs" className="font-medium text-brand hover:underline">
                      See how
                    </Link>
                  </span>
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                <Link href="#designs" className={buttonClasses("primary", "lg")}>
                  {plural ? `See the ${counted(designs.length).toLowerCase()} designs` : "See the design"}
                  <ArrowDown aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link href={previewHref(lead.key)} className={buttonClasses("secondary", "lg")}>
                  <Play aria-hidden="true" className="h-4 w-4" style={{ color: ink }} />
                  Try the live demo
                </Link>
              </div>
              <Ticks ink={ink} />
            </div>
            <div className="relative pb-8 lg:pb-10">
              <Window className="rounded-xl border border-line shadow-[0_40px_80px_-40px_rgb(22_25_29/0.45)]" bar="h-7">
                <DesignShot design={lead} sections={2} label={`${lead.name}: the front page on a computer`} eager />
              </Window>
              {lead.studio && (
                <PhoneFrame className="absolute -right-1 bottom-0 w-[24%] min-w-20 sm:-right-3">
                  <DesignShot design={lead} phone sections={1} label={`${lead.name}: the front page on a phone`} eager />
                </PhoneFrame>
              )}
            </div>
          </div>
        </Container>
      </section>

      {/* The designs, and two side by side. One design sits beside what it holds, or why it fits. */}
      <section id="designs" className="scroll-mt-16 py-16 sm:py-24">
        <Container>
          <div className="max-w-3xl space-y-4">
            <h2 className={HEADING}>{p.borrowed ? "The closest design to start from" : plural ? `${counted(designs.length)} designs for ${p.name.toLowerCase()}` : `A design for ${p.name.toLowerCase()}`}</h2>
            <p className="text-base leading-7 text-muted sm:text-lg">{plural ? "Each is a complete website with sample content. Open one, click through its pages, then make it yours." : "A complete website with sample content. Open it, click through its pages, then make it yours."}</p>
          </div>
          <div className="mt-10 grid items-start gap-6 md:grid-cols-2">
            {designs.map((d) => (
              <DesignCard key={d.key} design={d} />
            ))}
            {!plural && (
              <div className="space-y-4 rounded-2xl border border-line bg-surface-sunken p-6 sm:p-8">
                {p.borrowed ? (
                  <>
                    <h3 className="text-xl font-semibold text-text">Made for {p.borrowed.madeFor}, and why it fits</h3>
                    <p className="text-[15px] leading-7 text-muted">{p.borrowed.fit}</p>
                  </>
                ) : (
                  <h3 className="text-xl font-semibold text-text">What {lead.name} holds</h3>
                )}
                <ul className="space-y-2.5">
                  {p.showcase.map((s) => (
                    <li key={s.heading} className="flex gap-2.5 text-[15px] leading-6 text-text">
                      <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" style={{ color: ink }} />
                      {s.heading}
                    </li>
                  ))}
                </ul>
                <Link href={previewHref(lead.key)} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-brand hover:underline">
                  Click through it in the live demo
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>
            )}
          </div>
          {compare && (
            <div className="mt-12 overflow-x-auto rounded-2xl border border-line">
              <table className="w-full min-w-[40rem] border-collapse text-left text-[15px] leading-6">
                <caption className="px-6 pb-3 pt-5 text-left text-lg font-semibold text-text">Which one suits you?</caption>
                <thead>
                  <tr className="bg-surface-sunken">
                    <td className="w-1/4 px-6 py-3" />
                    {[compare.a, compare.b].map((d) => (
                      <th key={d.key} scope="col" className="px-6 py-3 text-sm font-semibold text-text">
                        <Link href={designHref(d.key)} className="hover:underline">
                          {d.name}
                        </Link>{" "}
                        <span className={cn("font-medium", d.tier === "FREE" ? "text-success" : "text-warning")}>· {d.tier === "FREE" ? "Free" : "Premium"}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {compare.rows.map((r) => (
                    <tr key={r.label} className="border-t border-line">
                      <th scope="row" className="px-6 py-3.5 font-medium text-text">
                        {r.label}
                      </th>
                      <td className="px-6 py-3.5 text-muted">{r.a}</td>
                      <td className="px-6 py-3.5 text-muted">{r.b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Container>
      </section>

      {/* What the business's customers look for, on the design's own pages. */}
      <section className="border-y border-line bg-surface-sunken py-16 sm:py-24">
        <Container className="space-y-16 sm:space-y-24">
          <div className="max-w-3xl space-y-4">
            <h2 className={HEADING}>{p.showcaseHeading}</h2>
            <p className="text-base leading-7 text-muted sm:text-lg">{p.showcaseIntro}</p>
          </div>
          {showcase.map((s, i) => {
            const Icon = SHOWCASE_ICONS[s.icon];
            const design = s.kind === "page" ? byKey.get(s.design)! : null;
            const tone = s.kind === "enquiries" ? "var(--brand)" : ink;
            return (
              <div key={s.heading} className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
                <div className="space-y-4">
                  <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${s.kind === "enquiries" ? "var(--brand)" : p.accent} 12%, var(--surface))`, color: tone }}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="text-2xl font-semibold tracking-tight text-text sm:text-[1.75rem]">{s.heading}</h3>
                  <p className="text-base leading-7 text-muted sm:text-[17px]">{s.text}</p>
                  {s.points.length > 0 && (
                    <ul className="space-y-2.5">
                      {s.points.map((point) => (
                        <li key={point} className="flex gap-2.5 text-[15px] leading-6 text-text">
                          <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" style={{ color: tone }} />
                          {point}
                        </li>
                      ))}
                    </ul>
                  )}
                  {s.kind === "page" && s.note && (
                    <p className="flex gap-2.5 rounded-xl border border-line bg-surface px-4 py-3.5 text-[15px] leading-6 text-muted">
                      <Info aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" />
                      {s.note}
                    </p>
                  )}
                  {design && s.kind === "page" && (
                    <Link href={previewHref(design.key, s.page)} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-brand hover:underline">
                      Open this page in the preview
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </Link>
                  )}
                </div>
                <div className={cn("min-w-0", i % 2 === 1 && "lg:order-first")}>
                  {s.kind === "page" && design ? (
                    <Window className="rounded-xl border border-line shadow-[0_30px_60px_-36px_rgb(22_25_29/0.35)]" bar="h-6">
                      <DesignShot design={design} page={s.page} sections={2} label={s.label} />
                    </Window>
                  ) : (
                    <EnquiriesPicture rows={p.enquiries} />
                  )}
                </div>
              </div>
            );
          })}
        </Container>
      </section>

      <Steps heading={p.stepsHeading} steps={p.steps} />
      <Faq page={p} />
      <Related page={p} shown={shown} />
      <Cta page={p} primary={{ href: "#designs", label: plural ? "See the designs" : "See the design" }} />
    </>
  );
}

function PlannedView({ page: p, closest, shown }: { page: PlannedPage; closest: { design: HubDesign; why: string }[]; shown: Set<string> }) {
  const ink = `color-mix(in srgb, ${p.accent} 75%, var(--text))`;
  const soft = (pct: number) => `color-mix(in srgb, ${p.accent} ${pct}%, var(--surface))`;
  return (
    <>
      {/* The top: the business's colour, lightly, with what its website needs as a list beside. */}
      <section className="border-b border-line" style={{ background: `color-mix(in srgb, ${p.accent} 8%, var(--bg))` }}>
        <Container className="pb-14 pt-6 sm:pb-20">
          <Breadcrumbs trail={[{ name: "Deskzo Sites", href: "/sites" }, { name: "Websites for", href: "/sites/for" }]} current={p.name} />
          <div className="mt-8 grid items-center gap-12 lg:mt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-16">
            <div className="flex flex-col items-start gap-6">
              <Eyebrow page={p} ink={ink} />
              <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-text text-balance sm:text-5xl xl:text-6xl">{p.heading}</h1>
              <p className="max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">{p.intro}</p>
              <p className="flex max-w-xl gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-[15px] leading-6 text-muted">
                <Info aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" style={{ color: ink }} />
                <span>
                  A design made for {p.name.toLowerCase()} isn&apos;t in the gallery yet. Today you start from {closest.length ? "the closest design" : "any design"} and change its pages, words and pictures in the editor.
                </span>
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href="#start" className={buttonClasses("primary", "lg")}>
                  Where to start
                  <ArrowDown aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link href="/sites/templates" className={buttonClasses("secondary", "lg")}>
                  Browse all designs
                </Link>
              </div>
              <Ticks ink={ink} />
            </div>
            <div className="rounded-2xl border border-line bg-surface p-6 shadow-[0_30px_60px_-36px_rgb(22_25_29/0.35)] sm:p-8">
              <p className="text-sm font-semibold uppercase tracking-wide" style={{ color: ink }}>
                What it needs
              </p>
              <ul className="mt-4 space-y-3">
                {p.needs.map((n) => {
                  const Icon = NEED_ICONS[n.icon];
                  return (
                    <li key={n.heading} className="flex items-center gap-3 text-[15px] font-medium text-text">
                      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: soft(14), color: ink }}>
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      {n.heading}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </Container>
      </section>

      {/* What its website needs, and what a Deskzo website does for each today. */}
      <section className="py-16 sm:py-24">
        <Container>
          <h2 className={cn(HEADING, "max-w-3xl")}>{p.needsHeading}</h2>
          <ul className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {p.needs.map((n) => {
              const Icon = NEED_ICONS[n.icon];
              return (
                <li key={n.heading} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-6">
                  <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-xl" style={{ background: soft(12), color: ink }}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="text-lg font-semibold text-text">{n.heading}</h3>
                  <p className="text-[15px] leading-6 text-muted">{n.text}</p>
                  <p className="mt-auto rounded-xl bg-surface-sunken px-4 py-3 text-sm leading-6 text-text">
                    <span className="font-semibold">Today: </span>
                    {n.today}
                  </p>
                </li>
              );
            })}
          </ul>
        </Container>
      </section>

      {/* Where to start: the closest designs, or any. */}
      <section id="start" className="scroll-mt-16 border-y border-line bg-surface-sunken py-16 sm:py-24">
        <Container>
          <div className="max-w-3xl space-y-4">
            <h2 className={HEADING}>Where to start today</h2>
            <p className="text-base leading-7 text-muted sm:text-lg">
              {closest.length
                ? `${closest.length === 1 ? "This design was" : "These designs were"} made for another business, and ${closest.length === 1 ? "its" : "their"} pages fit yours. Each is a complete website with sample content: open one, click through it, then make it yours.`
                : "No design is close yet. Any design is a complete website you can change: its pages, sections, words and pictures, in the editor."}
            </p>
          </div>
          {closest.length > 0 ? (
            <ul className="mt-10 grid items-start gap-6 md:grid-cols-2">
              {closest.map(({ design, why }) => (
                <li key={design.key} className="space-y-4">
                  <DesignCard design={design} />
                  <p className="flex gap-2.5 text-[15px] leading-6 text-muted">
                    <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" style={{ color: ink }} />
                    {why}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Link href="/sites/templates" className={cn(buttonClasses("primary", "lg"), "mt-8")}>
              Browse all designs
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
        </Container>
      </section>

      {/* Enquiries into the workspace. */}
      <section className="py-16 sm:py-24">
        <Container className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
          <div className="space-y-4">
            <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-xl" style={{ background: "color-mix(in srgb, var(--brand) 12%, var(--surface))", color: "var(--brand)" }}>
              <Inbox className="h-5 w-5" />
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-text sm:text-[1.75rem]">Enquiries reach your workspace</h2>
            <p className="text-base leading-7 text-muted sm:text-[17px]">Add an enquiry form to any page, and each enquiry goes to your Deskzo workspace with the page it came from, so your team answers it next to your other customers.</p>
            <ul className="space-y-2.5">
              {["A lead if your plan has Leads, a contact if it doesn't", "Listed in Website › Enquiries"].map((t) => (
                <li key={t} className="flex gap-2.5 text-[15px] leading-6 text-text">
                  <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0 text-brand" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <EnquiriesPicture rows={p.enquiries} />
        </Container>
      </section>

      <div className="border-t border-line">
        <Steps heading={p.stepsHeading} steps={p.steps} />
      </div>
      <Faq page={p} />
      <Related page={p} shown={shown} />
      <Cta page={p} primary={{ href: "#start", label: "Where to start" }} />
    </>
  );
}

export default async function IndustryLanding({ params }: Params) {
  const found = await load((await params).industry);
  if (!found) notFound();
  const p = found.page;
  const origin = (await requestOrigin())?.origin;
  const trail = [
    { name: "Deskzo Sites", path: "/sites" },
    { name: "Websites for", path: "/sites/for" },
    { name: p.name, path: `/sites/for/${p.slug}` },
  ];
  const ld: JsonLd[] = [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: p.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }];
  const crumbs = origin ? breadcrumbLd(trail, origin) : null;
  if (crumbs) ld.unshift(crumbs);
  return (
    <>
      {"designs" in found ? <DesignedView page={found.page} designs={found.designs} shown={found.shown} /> : <PlannedView page={found.page} closest={found.closest} shown={found.shown} />}
      <JsonLdScript data={ld} />
    </>
  );
}
