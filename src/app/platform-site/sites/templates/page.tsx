import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Check, Search } from "lucide-react";
import { JsonLdScript } from "@/components/site/page-view";
import { buttonClasses, ButtonLink, Container, Eyebrow } from "@/components/site/ui";
import { Carousel } from "@/components/sites/gallery/carousel";
import { DesignShot } from "@/components/sites/gallery/design-shot";
import { configureHref, plansHref } from "@/lib/sites/configurator";
import { designHref, previewHref } from "@/lib/sites/gallery";
import { featuredDesigns, filterDesigns, HUB_QUERY_MAX, hubFilter, hubHref, templateHub, type HubDesign, type HubFilter, type HubTier } from "@/lib/sites/template-hub";
import { cn } from "@/lib/utils";

/**
 * deskzo.com/sites/templates — every Deskzo Sites design in one gallery (the owner, 6 Dec 2026): a search, the
 * featured designs to step through, filters by industry and by free or premium, and a row of designs for each
 * industry. Every thumbnail is the design's real front page, shrunk. A card opens the design's own page
 * (/sites/<design>), its live preview, or the configurator, as deskzo.com/sites does. `?q=`, `?category=` and
 * `?tier=free|premium` filter it; with any of them the page is one list of what matches.
 */

export const metadata: Metadata = {
  title: "Website templates for your business",
  description: "Browse every Deskzo Sites template by industry: complete websites for clinics, salons, cafés and more. Preview any of them, build yours for free and publish when it's ready.",
  alternates: { canonical: "/sites/templates" },
};

/** Designs a row shows for an industry before "See all". */
const PER_ROW = 3;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Questions people ask before they pick one. Every answer is what the Sites pages already promise; the FAQPage data says the same. */
const FAQ: { q: string; a: string }[] = [
  {
    q: "What is a Deskzo website template?",
    a: "A complete website made for one kind of business: its pages, sample content, and the buttons its customers need to book, order or send an enquiry. The business, people and prices in it are made up to show how it works; you put in your own.",
  },
  {
    q: "Is it free to start?",
    a: "Yes. Building from any template is free: you get a private draft that only you and your team can see. A premium template asks you to choose a plan when you want to publish it.",
  },
  {
    q: "Do I need to know how to code?",
    a: "No. You change the words, pictures, services, hours and colours yourself, and see the website on a desktop and a phone as you go.",
  },
  {
    q: "Where do enquiries from my website go?",
    a: "Straight into your Deskzo workspace, so your team answers them where your customers already are. Online booking and ordering on a published website are coming; until then, those pages ask visitors to call you.",
  },
  {
    q: "Can I use my own domain?",
    a: "Not yet. Your website is live on your Deskzo address as soon as you publish it, with HTTPS, hosted in India. Using your own domain, such as www.yourbusiness.com, isn't available yet.",
  },
  {
    q: "Can I change my website after it is published?",
    a: "Yes. Edit it whenever you like. Nothing goes live until you publish again.",
  },
];

function TierBadge({ tier, className }: { tier: HubTier; className?: string }) {
  return (
    <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", tier === "FREE" ? "bg-success-bg text-success" : "bg-warning-bg text-warning", className)}>
      {tier === "FREE" ? "Free" : "Premium"}
    </span>
  );
}

/** A design's tags under its name: its industry, then what it lets visitors do (or, for an older design, its pages). */
function tagsOf(d: HubDesign): string {
  return [d.category.name, ...(d.studio ? d.studio.abilities.slice(0, 2) : [plural(d.pages, "page")])].join(" · ");
}

const useLabel = (d: HubDesign) => (d.tier === "FREE" ? "Use this design" : "Get an estimate");

/**
 * The thumbnail's click: a link laid over it, not around it, because the thumbnail is a real website with links of its
 * own and a link can't hold a link. Out of the keyboard's way: the design's name under it is the same link.
 */
function ShotLink({ design }: { design: HubDesign }) {
  return (
    <Link href={designHref(design.key)} tabIndex={-1} aria-hidden="true" className="absolute inset-0">
      <span className="sr-only">{design.name}</span>
    </Link>
  );
}

function TemplateCard({ design }: { design: HubDesign }) {
  return (
    <article className="group flex flex-col">
      <div className="relative overflow-hidden rounded-xl border border-line bg-white shadow-sm transition-[box-shadow,transform] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg motion-reduce:transition-none motion-reduce:group-hover:translate-y-0">
        <DesignShot design={design} label={`${design.name}: its front page`} />
        <ShotLink design={design} />
      </div>
      <div className="flex flex-1 flex-col gap-1 pt-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-text">
            <Link href={designHref(design.key)} className="hover:underline">
              {design.name}
            </Link>
          </h3>
          <TierBadge tier={design.tier} />
        </div>
        <p className="text-sm text-muted">{tagsOf(design)}</p>
        <div className="mt-auto flex gap-2 pt-3">
          <ButtonLink href={previewHref(design.key)} label="Preview" tone="secondary" className="flex-1" />
          <ButtonLink href={configureHref(design.key)} label={useLabel(design)} className="flex-1" />
        </div>
      </div>
    </article>
  );
}

function FeaturedSlide({ design }: { design: HubDesign }) {
  const abilities = design.studio?.abilities ?? design.highlights;
  return (
    <div className="grid items-center gap-6 rounded-2xl border border-line bg-surface p-4 sm:p-6 lg:grid-cols-[3fr_2fr] lg:gap-10 lg:p-8">
      <div className="relative overflow-hidden rounded-xl border border-line bg-white shadow-lg">
        <div className="flex items-center gap-1.5 border-b border-line bg-surface-sunken px-3 py-2" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        </div>
        <DesignShot design={design} label={`${design.name} on a desktop screen: its front page`} />
        <ShotLink design={design} />
      </div>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-brand">{design.category.name}</span>
          <TierBadge tier={design.tier} />
        </div>
        <h3 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          <Link href={designHref(design.key)} className="hover:underline">
            {design.name}
          </Link>
        </h3>
        {design.summary && <p className="text-muted">{design.summary}</p>}
        {abilities.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2">
            {abilities.slice(0, 4).map((a) => (
              <li key={a} className="flex gap-2 text-sm text-text">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> {a}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-3 pt-1">
          <ButtonLink href={previewHref(design.key)} label="Live preview" tone="secondary" size="lg" />
          <ButtonLink href={configureHref(design.key)} label={useLabel(design)} size="lg" />
        </div>
        <p className="text-xs text-muted">{plural(design.pages, "page")}, ready to make your own</p>
      </div>
    </div>
  );
}

function Chip({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-sm", current ? "border-text bg-text text-bg" : "border-line-strong bg-surface text-text hover:bg-surface-sunken")}
    >
      {children}
    </Link>
  );
}

function Filters({ filter, industries, total }: { filter: HubFilter; industries: Awaited<ReturnType<typeof templateHub>>; total: number }) {
  const tiers: { tier: HubTier | null; label: string }[] = [
    { tier: null, label: "All" },
    { tier: "FREE", label: "Free" },
    { tier: "PREMIUM", label: "Premium" },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <nav aria-label="Industries">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Chip href={hubHref({ q: filter.q, tier: filter.tier })} current={!filter.industry}>
              All templates <span className="opacity-70">{total}</span>
            </Chip>
          </li>
          {industries.map((i) => (
            <li key={i.key}>
              <Chip href={hubHref({ q: filter.q, tier: filter.tier, industry: i.key })} current={filter.industry === i.key}>
                {i.name} <span className="opacity-70">{i.designs.length}</span>
              </Chip>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Price">
        <ul className="flex rounded-full border border-line-strong bg-surface p-1">
          {tiers.map((t) => (
            <li key={t.label}>
              <Link
                href={hubHref({ q: filter.q, industry: filter.industry, tier: t.tier })}
                aria-current={filter.tier === t.tier ? "page" : undefined}
                className={cn("inline-flex min-h-8 items-center rounded-full px-3.5 text-sm", filter.tier === t.tier ? "bg-text text-bg" : "text-muted hover:text-text")}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export default async function TemplateGallery({ searchParams }: PageProps<"/platform-site/sites/templates">) {
  const industries = await templateHub();
  const filter = hubFilter(await searchParams, industries);
  const all = industries.flatMap((i) => i.designs);
  const free = all.filter((d) => d.tier === "FREE").length;
  const filtering = Boolean(filter.q || filter.industry || filter.tier);
  const found = filtering ? filterDesigns(industries, filter) : [];
  const featured = filtering ? [] : featuredDesigns(industries);
  const industry = industries.find((i) => i.key === filter.industry) ?? null;
  const heading = filter.q ? `Templates for “${filter.q}”` : industry ? `${industry.name} templates` : filter.tier === "FREE" ? "Free templates" : "Premium templates";

  return (
    <>
      <section className="border-b border-line bg-surface-sunken">
        <Container className="py-14 sm:py-20">
          <div className="mx-auto max-w-3xl space-y-6 text-center">
            <Eyebrow>Deskzo Sites</Eyebrow>
            <h1 className="text-4xl font-semibold tracking-tight text-text text-balance sm:text-5xl">Website templates for your business</h1>
            <p className="text-lg text-muted text-pretty">
              Complete websites, each made for one kind of business. Preview any of them, build yours for free, and publish when it&apos;s ready. Enquiries from your
              website land in your Deskzo workspace.
            </p>
            <form action="/sites/templates" method="get" role="search" className="mx-auto flex max-w-xl gap-2">
              <label htmlFor="template-search" className="sr-only">
                Search templates
              </label>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="template-search"
                  name="q"
                  type="search"
                  defaultValue={filter.q}
                  maxLength={HUB_QUERY_MAX}
                  placeholder="Dental, bakery, online booking…"
                  className="h-11 w-full rounded-base border border-line-strong bg-surface pl-9 pr-3 text-[15px] text-text placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
              <button type="submit" className={buttonClasses("primary", "lg")}>
                Search
              </button>
            </form>
            {all.length > 0 && (
              <p className="text-sm text-muted">
                {plural(all.length, "template")} for {industries.length} {industries.length === 1 ? "industry" : "industries"} · {free} free
              </p>
            )}
          </div>
        </Container>
      </section>

      {all.length === 0 ? (
        <Container className="py-14">
          <p className="rounded-xl border border-line p-8 text-center text-muted">
            New templates are on their way.{" "}
            <Link href="/contact?topic=sales" className="font-medium text-brand hover:underline">
              Write to us
            </Link>{" "}
            and we&apos;ll set your website up with you.
          </p>
        </Container>
      ) : (
        <Container className="space-y-12 py-12 sm:py-14">
          {featured.length > 0 && (
            <Carousel label="Featured templates" title={<h2 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Featured</h2>}>
              {featured.map((d) => (
                <FeaturedSlide key={d.key} design={d} />
              ))}
            </Carousel>
          )}

          <div className="space-y-10">
            <Filters filter={filter} industries={industries} total={all.length} />

            {filtering ? (
              <section aria-labelledby="results" className="space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 id="results" className="text-2xl font-semibold tracking-tight text-text">
                    {heading}
                  </h2>
                  <p className="text-sm text-muted">
                    {plural(found.length, "template")}
                    {" · "}
                    <Link href={hubHref()} className="font-medium text-brand hover:underline">
                      Clear filters
                    </Link>
                  </p>
                </div>
                {found.length > 0 ? (
                  <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                    {found.map((d) => (
                      <TemplateCard key={d.key} design={d} />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-line p-8 text-center">
                    <p className="font-medium text-text">No template matches that yet.</p>
                    <p className="text-sm text-muted">
                      Try another word, or{" "}
                      <Link href={hubHref()} className="font-medium text-brand hover:underline">
                        see every template
                      </Link>
                      . The closest design can be changed to fit your business.
                    </p>
                  </div>
                )}
              </section>
            ) : (
              industries.map((i) => (
                <section key={i.key} aria-labelledby={`industry-${i.key}`} className="space-y-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h2 id={`industry-${i.key}`} className="text-2xl font-semibold tracking-tight text-text">
                      {i.name}
                    </h2>
                    {i.designs.length > PER_ROW && (
                      <Link href={hubHref({ industry: i.key })} className="text-sm font-medium text-brand hover:underline">
                        See all {i.designs.length}
                      </Link>
                    )}
                  </div>
                  <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                    {i.designs.slice(0, PER_ROW).map((d) => (
                      <TemplateCard key={d.key} design={d} />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </Container>
      )}

      <section className="bg-text text-bg">
        <Container className="flex flex-col items-start justify-between gap-6 py-12 sm:py-14 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Don&apos;t see your kind of business?</h2>
            <p className="opacity-80">Tell us what you do and we&apos;ll set your website up with you, or start from the closest template and change everything in it.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/contact?topic=sales" className={buttonClasses("primary", "lg")}>
              Ask us
            </Link>
            <Link href={plansHref()} className="inline-flex h-11 items-center justify-center rounded-base border border-bg/30 px-5 text-[15px] font-medium hover:bg-bg/10">
              See plans and prices
            </Link>
          </div>
        </Container>
      </section>

      <Container className="grid gap-10 py-14 sm:py-16 lg:grid-cols-[1fr_2fr]">
        <div className="space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Questions about templates</h2>
          <p className="text-muted">What people ask before they pick one.</p>
        </div>
        <div className="divide-y divide-line border-y border-line">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-text [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden="true" className="text-xl leading-none text-muted transition-transform group-open:rotate-45 motion-reduce:transition-none">
                  +
                </span>
              </summary>
              <p className="pt-3 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>

      <JsonLdScript data={[{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }]} />
    </>
  );
}
