import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { ArrowDown, ArrowRight, CalendarDays, Check, Inbox, Info, MapPin, Play, Tag, Users } from "lucide-react";
import { JsonLdScript, requestOrigin } from "@/components/site/page-view";
import { Reveal } from "@/components/site/motion";
import { Breadcrumbs, buttonClasses, Container, PillLink, SampleBadge } from "@/components/site/ui";
import { DesignCard, PhoneFrame, Window } from "@/components/sites/gallery/design-card";
import { DesignShot } from "@/components/sites/gallery/design-shot";
import { breadcrumbLd } from "@/lib/seo/schema";
import type { JsonLd } from "@/lib/seo/types";
import { designHref, previewHref } from "@/lib/sites/gallery";
import { industryHref, industryPage, SITES_INDUSTRIES, type IndustryPage, type ShowcaseIcon } from "@/lib/sites/industries";
import { templateHub, type HubDesign, type HubIndustry } from "@/lib/sites/template-hub";
import { cn } from "@/lib/utils";

/**
 * deskzo.com/sites/for/<industry> — Deskzo Sites for one kind of business (src/lib/sites/industries.ts), from a mock
 * the owner approved (6 Dec 2026): what a website for it needs, shown on the industry's real designs; the designs, read
 * live from the catalogue, with two compared side by side; three steps; the questions that industry asks; and the
 * other industries. Pictures of a design are the design itself, drawn small (`DesignShot`), so they never go stale.
 *
 * "Not found" for an industry without a page, or whose category has no design on sale: no page offers a website that
 * isn't there.
 */

type Params = { params: Promise<{ industry: string }> };

const ICONS: Record<ShowcaseIcon, LucideIcon> = { price: Tag, team: Users, map: MapPin, calendar: CalendarDays, inbox: Inbox };
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const counted = (n: number) => (n < WORDS.length ? WORDS[n]! : String(n));

async function load(slug: string): Promise<{ page: IndustryPage; industry: HubIndustry; hub: HubIndustry[] } | null> {
  const page = industryPage(slug);
  if (!page) return null;
  const hub = await templateHub();
  const industry = hub.find((i) => i.key === page.category);
  return industry?.designs.length ? { page, industry, hub } : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const found = await load((await params).industry);
  return found ? { title: found.page.title, description: found.page.description } : {};
}

/** "Two designs to start from, one of them free." — from the designs on sale now. */
function designsLine(designs: HubDesign[]): string {
  const n = designs.length;
  const free = designs.filter((d) => d.tier === "FREE").length;
  if (n === 1) return free ? "One design to start from, free to publish." : "One design to start from.";
  const tail = free === n ? ", all of them free." : free === 1 ? ", one of them free." : free > 1 ? `, ${counted(free).toLowerCase()} of them free.` : ".";
  return `${counted(n)} designs to start from${tail}`;
}

/** An illustration of the workspace's Website › Enquiries, with sample enquiries. */
function EnquiriesPicture() {
  const rows = [
    { name: "Priya S.", page: "Treatments", when: "10:42 am", text: "Do you do clear aligners for adults? What does the first visit cost?" },
    { name: "Rahul M.", page: "Home", when: "9:15 am", text: "Is Saturday afternoon possible for a check-up?" },
    { name: "Anjali K.", page: "Dentists", when: "Yesterday", text: "Can my daughter see the children's dentist after school?" },
  ];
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

export default async function IndustryLanding({ params }: Params) {
  const found = await load((await params).industry);
  if (!found) notFound();
  const { page: p, industry, hub } = found;
  const designs = industry.designs;
  const byKey = new Map(designs.map((d) => [d.key, d]));
  const lead = byKey.get(p.lead) ?? designs.find((d) => d.studio) ?? designs[0]!;
  const showcase = p.showcase.filter((s) => s.kind !== "page" || byKey.has(s.design));
  const compare = p.compare && byKey.has(p.compare.a) && byKey.has(p.compare.b) ? { ...p.compare, a: byKey.get(p.compare.a)!, b: byKey.get(p.compare.b)! } : null;
  const others = SITES_INDUSTRIES.filter((i) => i.category !== p.category)
    .map((i) => ({ i, designs: hub.find((h) => h.key === i.category)?.designs ?? [] }))
    .filter((o) => o.designs.length);
  const ink = `color-mix(in srgb, ${p.accent} 75%, var(--text))`;
  const heading = "text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl";

  const origin = (await requestOrigin())?.origin;
  const trail = [
    { name: "Deskzo Sites", path: "/sites" },
    { name: "Templates", path: "/sites/templates" },
    { name: p.name, path: `/sites/for/${p.slug}` },
  ];
  const ld: JsonLd[] = [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: p.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }];
  const crumbs = origin ? breadcrumbLd(trail, origin) : null;
  if (crumbs) ld.unshift(crumbs);

  return (
    <>
      {/* The top: the industry's colour, lightly, with its leading design on a computer and a phone. */}
      <section className="border-b border-line" style={{ background: `color-mix(in srgb, ${p.accent} 8%, var(--bg))` }}>
        <Container className="pb-14 pt-6 sm:pb-20">
          <Breadcrumbs trail={trail.slice(0, -1).map((c) => ({ name: c.name, href: c.path }))} current={p.name} />
          <div className="mt-8 grid items-center gap-12 lg:mt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] lg:gap-16">
            <div className="flex flex-col items-start gap-6">
              <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold" style={{ color: ink }}>
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: p.accent }} />
                {p.eyebrow}
              </p>
              <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-text text-balance sm:text-5xl xl:text-6xl">{p.heading}</h1>
              <p className="max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
                {p.intro} {designsLine(designs)}
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href="#designs" className={buttonClasses("primary", "lg")}>
                  {designs.length === 1 ? "See the design" : `See the ${counted(designs.length).toLowerCase()} designs`}
                  <ArrowDown aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link href={previewHref(lead.key)} className={buttonClasses("secondary", "lg")}>
                  <Play aria-hidden="true" className="h-4 w-4" style={{ color: ink }} />
                  Try the live demo
                </Link>
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
                {["Building is free", "Prices in ₹", "HTTPS and your own domain", "Hosted in India"].map((t) => (
                  <li key={t} className="inline-flex items-center gap-1.5">
                    <Check aria-hidden="true" className="h-4 w-4" style={{ color: ink }} />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="relative pb-8 lg:pb-10">
              <Window className="rounded-xl border border-line shadow-[0_40px_80px_-40px_rgb(22_25_29/0.45)]" bar="h-7">
                <DesignShot design={lead} sections={2} label={`${lead.name}: the front page on a computer`} />
              </Window>
              {lead.studio && (
                <PhoneFrame className="absolute -right-1 bottom-0 w-[24%] min-w-20 sm:-right-3">
                  <DesignShot design={lead} phone sections={1} label={`${lead.name}: the front page on a phone`} />
                </PhoneFrame>
              )}
            </div>
          </div>
        </Container>
      </section>

      {/* The designs, and two side by side. */}
      <section id="designs" className="scroll-mt-16 py-16 sm:py-24">
        <Container>
          <div className="max-w-3xl space-y-4">
            <h2 className={heading}>{designs.length === 1 ? `A design for ${p.name.toLowerCase()}` : `${counted(designs.length)} designs for ${p.name.toLowerCase()}`}</h2>
            <p className="text-base leading-7 text-muted sm:text-lg">Each is a complete website with sample content. Open one, click through its pages, then make it yours.</p>
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {designs.map((d) => (
              <DesignCard key={d.key} design={d} />
            ))}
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

      {/* What the industry's customers look for, on the design's own pages. */}
      <section className="border-y border-line bg-surface-sunken py-16 sm:py-24">
        <Container className="space-y-16 sm:space-y-24">
          <div className="max-w-3xl space-y-4">
            <h2 className={heading}>{p.showcaseHeading}</h2>
            <p className="text-base leading-7 text-muted sm:text-lg">{p.showcaseIntro}</p>
          </div>
          {showcase.map((s, i) => {
            const Icon = ICONS[s.icon];
            const design = s.kind === "page" ? byKey.get(s.design)! : null;
            return (
              <div key={s.heading} className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
                <div className="space-y-4">
                  <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${s.kind === "enquiries" ? "var(--brand)" : p.accent} 12%, var(--surface))`, color: s.kind === "enquiries" ? "var(--brand)" : ink }}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="text-2xl font-semibold tracking-tight text-text sm:text-[1.75rem]">{s.heading}</h3>
                  <p className="text-base leading-7 text-muted sm:text-[17px]">{s.text}</p>
                  {s.points.length > 0 && (
                    <ul className="space-y-2.5">
                      {s.points.map((point) => (
                        <li key={point} className="flex gap-2.5 text-[15px] leading-6 text-text">
                          <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" style={{ color: s.kind === "enquiries" ? "var(--brand)" : ink }} />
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
                  {design && (
                    <Link href={previewHref(design.key, s.kind === "page" ? s.page : "")} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-brand hover:underline">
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
                    <EnquiriesPicture />
                  )}
                </div>
              </div>
            );
          })}
        </Container>
      </section>

      {/* Three steps. */}
      <section className="py-16 sm:py-24">
        <Container>
          <h2 className={cn(heading, "max-w-3xl")}>{p.stepsHeading}</h2>
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {p.steps.map(([title, text], i) => (
              <li key={title} className="space-y-2.5 rounded-2xl border border-line bg-surface p-6">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand font-semibold text-brand-contrast">{i + 1}</span>
                <h3 className="pt-1.5 text-lg font-semibold text-text">{title}</h3>
                <p className="text-[15px] leading-6 text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* Questions, answered with only what is true today. */}
      <section className="border-y border-line bg-surface-sunken py-16 sm:py-24">
        <Container className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
          <div className="space-y-4">
            <h2 className={heading}>{p.faqHeading}</h2>
            <p className="text-muted">
              Something else?{" "}
              <Link href="/contact?topic=sales" className="font-medium text-brand hover:underline">
                Talk to us
              </Link>
              .
            </p>
          </div>
          <div className="border-t border-line">
            {p.faq.map((f, i) => (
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

      {/* The other industries. */}
      {others.length > 0 && (
        <section className="py-16 sm:py-24">
          <Container>
            <h2 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Websites for other businesses</h2>
            <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {others.map(({ i, designs: theirs }) => {
                const d = theirs.find((x) => x.studio) ?? theirs[0]!;
                // The design's picture has links of its own (it is the website, drawn), so it can't sit inside a link: the card's one
                // link is its name, stretched over the whole card, as on /sites' design cards.
                return (
                  <li key={i.category} className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-shadow hover:shadow-md">
                    <div className="px-5 pt-5" style={{ background: `color-mix(in srgb, ${d.accent} 10%, var(--surface))` }}>
                      <Window className="rounded-t-lg">
                        <DesignShot design={d} sections={1} label={`${d.name}, a design for ${i.name.toLowerCase()}`} />
                      </Window>
                    </div>
                    <div className="flex flex-col gap-1 p-5">
                      <h3>
                        <Link href={industryHref(i)} className="inline-flex items-center gap-1.5 text-[17px] font-semibold text-text after:absolute after:inset-0 after:rounded-2xl group-hover:text-brand">
                          {i.name}
                          <ArrowRight aria-hidden="true" className="h-4 w-4" />
                        </Link>
                      </h3>
                      <p className="text-sm text-muted">{i.line}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Container>
        </section>
      )}

      {/* The last call to action: a dark band, like /sites'. */}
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
                <h2 className="text-4xl font-semibold leading-[1.04] tracking-[-0.04em] text-white text-balance sm:text-6xl">{p.cta.heading}</h2>
                <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/70 sm:text-xl">{p.cta.text}</p>
                <div className="mt-10 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                  <PillLink href="#designs" label="See the designs" tone="light" />
                  <PillLink href="/contact?topic=sales" label="Talk to us" tone="glass" />
                </div>
              </div>
            </div>
          </Reveal>
        </Container>
      </section>

      <JsonLdScript data={ld} />
    </>
  );
}
