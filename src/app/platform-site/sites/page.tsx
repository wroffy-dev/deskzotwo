import type { Metadata } from "next";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDown,
  ArrowRight,
  Check,
  Globe,
  Inbox,
  LayoutPanelTop,
  Lock,
  MapPin,
  MessageSquare,
  Play,
  Search,
  Sparkles,
} from "lucide-react";
import { JsonLdScript } from "@/components/site/page-view";
import { Reveal } from "@/components/site/motion";
import { ButtonLink, Container, PillLink } from "@/components/site/ui";
import { DesignCard, TierBadge, Window } from "@/components/sites/gallery/design-card";
import { DesignShot } from "@/components/sites/gallery/design-shot";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { catalogueCards } from "@/lib/sites/catalogue";
import { plansHref } from "@/lib/sites/configurator";
import { previewHref } from "@/lib/sites/gallery";
import type { HubDesign } from "@/lib/sites/template-hub";
import { cn } from "@/lib/utils";

/**
 * deskzo.com/sites — Deskzo Sites' marketplace (owner, 4 Dec 2026 — docs/notes/sites-plan-review.md; redesigned 6 Dec
 * 2026 from a mock the owner approved, after a hosting company's AI website builder page): the designs on sale, read
 * live from the catalogue in the control plane, with what they do and how buying one works.
 *
 *   – A dark top, like the home page's, with a fan of real designs under it and a way straight to each industry.
 *   – Every design at once, filtered by `?category=<industry>` and `?tier=free|premium` (links, so the address keeps
 *     the filter and it works without JavaScript). Each card's thumbnail is the design's real front page, shrunk
 *     (`DesignShot`, as on /sites/templates), on a computer and, for a version-2 design, on a phone. Thumbnails draw
 *     two sections (one on a phone): the designs' drawings are large, and this page draws eleven. It opens the design's own page
 *     (/sites/<design>); "Preview" opens its live preview, and "Use this design" (or "Get an estimate" for a premium
 *     design) the configurator (/sites/configure/<design>), which ends in an estimate to sign up with.
 *   – What every website comes with, the four steps, free against premium, and questions answered with only what is
 *     true today. Prices aren't set (/sites/plans says so), so none are shown here.
 */

export const metadata: Metadata = {
  title: "Deskzo Sites: websites for clinics, salons and small businesses",
  description: "Pick a website design made for your kind of business, make it yours and publish it. Enquiries from your website land in your Deskzo workspace.",
  alternates: { canonical: "/sites" },
};

type Design = HubDesign;
type Tier = "FREE" | "PREMIUM";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? (v[0] ?? "") : "");

/** This page's address with these filters, opened at the designs. */
function sitesHref(f: { category?: string | null; tier?: Tier | null }): string {
  const p = new URLSearchParams();
  if (f.category) p.set("category", f.category);
  if (f.tier) p.set("tier", f.tier.toLowerCase());
  const s = p.toString();
  return `/sites${s ? `?${s}` : ""}#designs`;
}

/** The designs the top of the page shows: one from each industry in turn, so every industry is in it. */
function featured(designs: Design[], n: number): Design[] {
  const queues = new Map<string, Design[]>();
  for (const d of designs) queues.set(d.category.key, [...(queues.get(d.category.key) ?? []), d]);
  const lists = [...queues.values()].map((q) => [...q.filter((d) => d.studio), ...q.filter((d) => !d.studio)]);
  const out: Design[] = [];
  for (let round = 0; out.length < n && lists.some((q) => q.length > round); round++) {
    for (const q of lists) if (q[round] && out.length < n) out.push(q[round]);
  }
  return out;
}

/** What every website comes with: the editor, Deskzo AI, search, the workspace, the address and where it is hosted. Each has an id: the Sites header's Features menu links to it. */
const COMES_WITH: { id: string; icon: LucideIcon; title: string; text: string }[] = [
  { id: "page-builder", icon: LayoutPanelTop, title: "Edit it like a page builder", text: "Change words, photos and colours, move or add sections, and check it on a phone as you go." },
  { id: "deskzo-ai", icon: Sparkles, title: "Ask Deskzo AI for changes", text: "Say what you want in plain words. You see it before and after, and nothing goes live until you publish." },
  { id: "search", icon: Search, title: "Ready for Google and AI search", text: "A sitemap, search data and an llms.txt file are made from your content. Sample content stays out of search." },
  { id: "enquiries", icon: Inbox, title: "Enquiries land in your workspace", text: "Add an enquiry form, and each enquiry goes straight to your Deskzo workspace, next to your customers." },
  { id: "domain", icon: Lock, title: "Your web address, HTTPS included", text: "Live on your Deskzo address the moment you publish, with HTTPS. Using your own domain isn't available yet." },
  { id: "hosting", icon: MapPin, title: "Hosted in India", text: "Your website is served from India, close to the people who visit it." },
];

const STEPS: [string, string][] = [
  ["Pick a design", "Made for your industry, with the pages and buttons your customers need."],
  ["Sign up", "Your workspace starts with your website already made from the design."],
  ["Make it yours", "Your words, services, hours and colours. See it on a phone as you go."],
  ["Publish", "Live on your Deskzo address at once, with HTTPS, hosted in India."],
];

/** Questions people ask before they pick one. Every answer is what the Sites pages already promise; the FAQPage data says the same. */
const FAQ: { q: string; a: string }[] = [
  { q: "Can I try a design before I sign up?", a: "Yes. Every design has a live preview with sample content: click through its pages, book a demo appointment or fill a demo bag. Nothing you do in a preview is saved or sent." },
  { q: "Is it free to start?", a: "Yes. Building from any design is free: you get a private draft that only you and your team can see. A premium design asks you to choose a plan when you want to publish it." },
  { q: "What's the difference between free and premium designs?", a: "Free designs are complete websites you can make your own and publish. Premium designs have more pages and the screens for appointment booking, a shop or cake orders, which you can try in the preview. You see an estimate before you pay." },
  { q: "Can I use my own domain?", a: "Not yet. Your website is live on your Deskzo address as soon as you publish it, with HTTPS, hosted in India. Using your own domain, such as www.yourbusiness.com, isn't available yet." },
  { q: "Will my website show up on Google?", a: "Every website gets a sitemap, search data for its pages and an llms.txt file for AI search, all made from your content. Pages with sample content are kept out of search until you replace it." },
  { q: "Does Deskzo AI change my website on its own?", a: "No. It suggests a change and shows it to you before and after. You apply it or not, you can undo it, and nothing goes live until you publish." },
  { q: "Where do enquiries from my website go?", a: "Straight into your Deskzo workspace, so your team answers them where your customers already are." },
  { q: "Can my website take bookings and orders?", a: "Some designs can add a booking button that opens your workspace's reservation page, and each booking lands in your Deskzo workspace. Designs with their own booking, shop and cake-order screens let you try them in any preview; on a published website those screens aren't open yet and ask visitors to call you." },
];

/** An illustration of the editor around a real design: the site, the section being edited and a Deskzo AI suggestion. */
function EditorPicture({ design }: { design: Design }) {
  return (
    <figure className="min-w-0 space-y-3">
      <div className="relative">
        <div className="overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[0_30px_60px_-30px_rgb(22_25_29/0.35)]">
          <div aria-hidden="true" className="flex h-10 items-center gap-1.5 border-b border-line bg-surface-sunken px-3.5">
            <span className="h-2 w-2 rounded-full bg-line-strong" />
            <span className="h-2 w-2 rounded-full bg-line-strong" />
            <span className="h-2 w-2 rounded-full bg-line-strong" />
            <span className="ml-3 truncate text-xs font-medium text-muted">Editor · {design.name}</span>
            <span className="ml-auto rounded-md bg-brand px-2.5 py-1 text-[11px] font-semibold text-brand-contrast">Publish</span>
          </div>
          <div className="relative p-3 sm:p-4">
            <div className="overflow-hidden rounded-lg ring-2 ring-brand ring-offset-2 ring-offset-surface">
              <DesignShot design={design} sections={2} label={`${design.name} open in the editor`} eager />
            </div>
            <span aria-hidden="true" className="absolute left-5 top-1 rounded-md bg-brand px-2 py-0.5 text-[11px] font-semibold text-brand-contrast sm:left-6 sm:top-2">
              Editing the front page
            </span>
          </div>
        </div>
        <div aria-hidden="true" className="absolute -bottom-6 right-3 w-64 max-w-[75%] rounded-xl border border-line bg-surface p-4 shadow-[0_18px_40px_-18px_rgb(22_25_29/0.45)] sm:right-6">
          <p className="flex items-center gap-2 text-sm font-semibold text-text">
            <Sparkles className="h-4 w-4 text-brand" />
            Deskzo AI
          </p>
          <p className="mt-2 rounded-lg bg-surface-sunken px-3 py-2 text-[13px] text-text">Make the heading warmer</p>
          <p className="mt-2 text-xs text-muted">Suggested change, shown before and after</p>
          <div className="mt-3 flex gap-2">
            <span className="rounded-md bg-brand px-2.5 py-1 text-xs font-semibold text-brand-contrast">Apply</span>
            <span className="rounded-md border border-line-strong px-2.5 py-1 text-xs font-medium text-text">Reject</span>
          </div>
        </div>
      </div>
      <figcaption className="pt-6 text-sm text-muted">An illustration of the editor: the design you picked, and a Deskzo AI suggestion waiting for you to apply or reject it.</figcaption>
    </figure>
  );
}

export default async function SitesMarketplace({ searchParams }: PageProps<"/platform-site/sites">) {
  const query = await searchParams;
  const categories = controlConfigured() ? await catalogueCards(controlDb()).catch(() => []) : [];
  const industries = categories.filter((c) => c.templates.length);
  const all: Design[] = industries.flatMap((c) => c.templates.map((t) => ({ ...t, category: { key: c.key, name: c.name } })));

  const wanted = one(query.category);
  const category = industries.some((c) => c.key === wanted) ? wanted : null;
  const tierWord = one(query.tier).toLowerCase();
  const tier: Tier | null = tierWord === "free" ? "FREE" : tierWord === "premium" ? "PREMIUM" : null;
  const tierOk = (d: Design) => !tier || d.tier === tier;
  const shown = all.filter((d) => (!category || d.category.key === category) && tierOk(d));

  // The fan under the heading: the middle one first, the rest either side of it.
  const fan = featured(all, all.length >= 5 ? 5 : 3);
  const fanOrder = fan.length === 5 ? [fan[3], fan[1], fan[0], fan[2], fan[4]] : fan.length === 3 ? [fan[1], fan[0], fan[2]] : fan;
  const demo = fan[0] ?? null;
  const editorDesign = all.find((d) => d.studio) ?? all[0] ?? null;

  const pill = "inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[15px] font-medium transition-colors";
  const count = "rounded-full px-2 py-0.5 text-xs font-semibold";

  return (
    <>
      {/* The top: dark, like the home page's, with the designs fanned out under it. */}
      <section className="site-night relative isolate overflow-hidden">
        <div aria-hidden="true" className="site-aurora">
          <i />
          <i />
          <i />
        </div>
        <div aria-hidden="true" className="site-grid" />
        <Container className="relative pt-16 sm:pt-24">
          <div className="mx-auto max-w-4xl text-center">
            <Reveal>
              <p className="inline-flex max-w-full items-center gap-2.5 rounded-full border border-white/15 bg-white/[0.06] py-1.5 pr-4 text-xs font-medium text-white/85 backdrop-blur sm:text-sm">
                <span aria-hidden="true" className="ml-2.5 h-2 w-2 shrink-0 rounded-full bg-[#c6f432] shadow-[0_0_0_4px_rgb(198_244_50/0.18)]" />
                Deskzo Sites
              </p>
            </Reveal>
            <Reveal delay={80}>
              <h1 className="mt-7 text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.04em] text-white text-balance sm:text-6xl lg:text-7xl">Pick a design. Make it yours. Go live.</h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="mx-auto mt-7 max-w-3xl text-base leading-7 text-white/70 text-pretty sm:text-xl sm:leading-8">
                Websites made for your kind of business. Edit it yourself or ask Deskzo AI, and get enquiries straight into your Deskzo workspace.
              </p>
            </Reveal>
            <Reveal delay={240}>
              <div className="mt-10 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <PillLink href="#designs" label="Browse designs" tone="light" />
                {demo && (
                  <Link
                    href={previewHref(demo.key)}
                    className="inline-flex items-center justify-center gap-2.5 rounded-full border border-white/20 bg-white/10 px-5 py-3 text-[15px] font-semibold text-white backdrop-blur transition-colors hover:bg-white/15"
                  >
                    <Play aria-hidden="true" className="h-4 w-4 fill-current" />
                    Try a live demo
                  </Link>
                )}
              </div>
            </Reveal>
            {industries.length > 0 && (
              <Reveal delay={320}>
                <nav aria-label="Designs for your industry" className="mt-8 flex flex-wrap items-center justify-center gap-2">
                  <span className="mr-1 text-sm text-white/60">Designs for</span>
                  {industries.map((c) => (
                    <Link key={c.key} href={sitesHref({ category: c.key })} className="inline-flex min-h-11 items-center rounded-full border border-white/15 bg-white/[0.06] px-4 text-sm font-medium text-white transition-colors hover:bg-white/[0.12]">
                      {c.name}
                    </Link>
                  ))}
                  <Link href="#more" className="inline-flex min-h-11 items-center rounded-full border border-white/15 bg-white/[0.06] px-4 text-sm font-medium text-white transition-colors hover:bg-white/[0.12]">
                    Something else
                  </Link>
                </nav>
              </Reveal>
            )}
          </div>
        </Container>
        {fanOrder.length > 0 ? (
          <div aria-hidden="true" className="relative mt-12 flex items-start justify-center gap-3 pb-20 sm:mt-16 sm:gap-5 sm:pb-24">
            {fanOrder.map((d, i) => {
              const middle = i === Math.floor(fanOrder.length / 2);
              const away = Math.abs(i - Math.floor(fanOrder.length / 2));
              return (
                <div
                  key={d.key}
                  className={cn(
                    "shrink-0 overflow-hidden rounded-xl border border-white/15 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.65)]",
                    middle ? "w-[min(34rem,78vw)]" : "w-[min(24rem,58vw)]",
                    away === 1 && "mt-8 sm:mt-10",
                    away === 2 && "mt-16 sm:mt-20",
                  )}
                >
                  <Window bar="h-6">
                    <DesignShot design={d} sections={2} label={d.name} />
                  </Window>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="pb-20 sm:pb-24" />
        )}
      </section>

      {/* What is true of every website, straight under the top. */}
      <Container className="relative z-10 -mt-10 max-w-5xl">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface p-3.5 shadow-[0_20px_40px_-24px_rgb(22_25_29/0.35)] sm:p-4 lg:grid-cols-4">
          {(
            [
              [Lock, "HTTPS included"],
              [Globe, "Your Deskzo address"],
              [MapPin, "Hosted in India"],
              [Inbox, "Enquiries into your workspace"],
            ] as const
          ).map(([Icon, text]) => (
            <li key={text} className="flex min-h-12 items-center gap-3 text-sm font-medium text-text sm:text-[15px]">
              <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-brand">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </Container>

      {/* The designs: every industry at once, filters that stay in view. */}
      <section id="designs" className="scroll-mt-16 py-16 sm:py-24">
        <Container>
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl">Start with a design made for your business</h2>
            <p className="mt-5 text-base leading-7 text-muted text-pretty sm:text-lg">
              Each design is a complete website: pages, sample content and the buttons your customers need. Open any design to try it with sample data before you sign up.
            </p>
            <p className="mt-4">
              <Link href="/sites/templates" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-brand hover:underline">
                Browse every template
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </p>
          </div>

          {industries.length === 0 ? (
            <p className="mt-10 rounded-2xl border border-line p-8 text-center text-muted">New designs are on their way. Write to us and we&apos;ll set your website up with you.</p>
          ) : (
            <>
              <div className="sticky top-16 z-30 mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 border-b border-line bg-bg/95 py-3 backdrop-blur">
                <nav aria-label="Industries" className="flex min-w-0 max-w-full gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {[{ key: null as string | null, name: "All designs" }, ...industries.map((c) => ({ key: c.key as string | null, name: c.name }))].map((c) => {
                    const on = c.key === category;
                    const n = all.filter((d) => (!c.key || d.category.key === c.key) && tierOk(d)).length;
                    return (
                      <Link
                        key={c.key ?? "all"}
                        href={sitesHref({ category: c.key, tier })}
                        aria-current={on ? "page" : undefined}
                        className={cn(pill, on ? "border-text bg-text text-bg" : "border-line-strong bg-surface text-text hover:bg-surface-sunken")}
                      >
                        {c.name}
                        <span className={cn(count, on ? "bg-bg/20 text-bg" : "bg-surface-sunken text-muted")}>{n}</span>
                      </Link>
                    );
                  })}
                </nav>
                <nav aria-label="Price" className="inline-flex shrink-0 rounded-xl border border-line bg-surface-sunken p-1">
                  {(
                    [
                      [null, "Any price"],
                      ["FREE", "Free"],
                      ["PREMIUM", "Premium"],
                    ] as const
                  ).map(([value, label]) => {
                    const on = value === tier;
                    return (
                      <Link
                        key={label}
                        href={sitesHref({ category, tier: value })}
                        aria-current={on ? "page" : undefined}
                        className={cn("inline-flex min-h-10 items-center rounded-lg px-3.5 text-sm transition-colors", on ? "bg-surface font-semibold text-text shadow-sm" : "font-medium text-muted hover:text-text")}
                      >
                        {label}
                      </Link>
                    );
                  })}
                </nav>
              </div>

              <p className="mt-5 text-center text-sm text-muted">Showing {plural(shown.length, "design")}</p>

              {shown.length > 0 ? (
                <div className="mt-6 grid gap-6 md:grid-cols-2 lg:gap-8">
                  {shown.map((t) => (
                    <DesignCard key={t.key} design={t} />
                  ))}
                </div>
              ) : (
                <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-line p-10 text-center">
                  <p className="text-lg font-semibold text-text">No designs match both filters yet</p>
                  <p className="text-muted">Try another industry or price, or ask us for the design you need.</p>
                  <ButtonLink href={sitesHref({})} label="Show all designs" tone="secondary" size="lg" className="mt-2" />
                </div>
              )}
            </>
          )}

          <div id="more" className="mt-10 flex scroll-mt-32 flex-wrap items-center gap-x-8 gap-y-5 rounded-2xl border border-line bg-surface-sunken p-6 sm:p-8">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line bg-surface text-brand">
              <MessageSquare className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1 basis-80 space-y-1">
              <p className="text-lg font-semibold text-text">Don&apos;t see your kind of business?</p>
              <p className="text-[15px] leading-6 text-muted">New designs are on their way, industry by industry. Write to us and we&apos;ll set your website up with you.</p>
            </div>
            <ButtonLink href="/contact?topic=sales" label="Ask us for a design" tone="secondary" size="lg" />
          </div>
        </Container>
      </section>

      {/* How it works. */}
      <section id="how" className="scroll-mt-16 border-y border-line bg-surface-sunken py-16 sm:py-24">
        <Container>
          <h2 className="max-w-3xl text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl">From design to live website in four steps</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="space-y-2.5 rounded-2xl border border-line bg-surface p-6">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand font-semibold text-brand-contrast">{i + 1}</span>
                <h3 className="pt-1.5 text-lg font-semibold text-text">{title}</h3>
                <p className="text-[15px] leading-6 text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* What every website comes with. */}
      <section className="py-16 sm:py-24">
        <Container>
          <div className="max-w-3xl">
            <h2 className="text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl">Make it yours, without a developer</h2>
            <p className="mt-5 text-base leading-7 text-muted sm:text-lg">Every website comes with an editor, Deskzo AI and search set up for you.</p>
          </div>
          <div className="mt-12 grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-14">
            <ul className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
              {COMES_WITH.map(({ id, icon: Icon, title, text }) => (
                <li key={title} id={id} className="scroll-mt-24 space-y-2">
                  <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-brand">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="pt-1 text-[17px] font-semibold text-text">{title}</h3>
                  <p className="text-[15px] leading-6 text-muted">{text}</p>
                </li>
              ))}
            </ul>
            {editorDesign && <EditorPicture design={editorDesign} />}
          </div>
        </Container>
      </section>

      {/* Free against premium. Prices aren't set yet, so none are shown: the plans page has them once they are. */}
      <section className="border-y border-line bg-surface-sunken py-16 sm:py-24">
        <Container className="max-w-6xl">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl">Free and premium designs</h2>
            <p className="mt-5 text-base leading-7 text-muted sm:text-lg">Building from any design is free. Start with a free design, or pick a premium one with the full journey your customers expect.</p>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {(
              [
                {
                  tier: "FREE" as const,
                  title: "Free designs",
                  line: "Make it yours and publish it, at no charge for the design.",
                  points: ["A complete website made for your industry", "Edit words, photos, colours and sections yourself", "Live on your Deskzo address, HTTPS included", "Hosted in India"],
                  cta: "See free designs",
                },
                {
                  tier: "PREMIUM" as const,
                  title: "Premium designs",
                  line: "Build it for free; choose a plan when you want to publish it.",
                  points: ["Everything in free designs", "Screens for appointment booking, a shop and pickup orders (taking them online opens later)", "More pages: treatment prices, team profiles, product pages, menus", "See your estimate before you pay"],
                  cta: "See premium designs",
                },
              ] as const
            ).map((p) => (
              <div key={p.tier} className={cn("flex flex-col gap-5 rounded-2xl bg-surface p-6 sm:p-8", p.tier === "PREMIUM" ? "border-2 border-brand" : "border border-line")}>
                <div className="space-y-2.5">
                  <TierBadge tier={p.tier} />
                  <h3 className="text-2xl font-semibold tracking-tight text-text">{p.title}</h3>
                  <p className="text-[15px] text-muted">{p.line}</p>
                </div>
                <ul className="space-y-3">
                  {p.points.map((point) => (
                    <li key={point} className="flex gap-2.5 text-[15px] leading-6 text-text">
                      <Check aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0 text-success" />
                      {point}
                    </li>
                  ))}
                </ul>
                <ButtonLink href={sitesHref({ tier: p.tier })} label={p.cta} tone={p.tier === "PREMIUM" ? "primary" : "secondary"} size="lg" className="mt-auto w-full" />
              </div>
            ))}
          </div>
          <div className="mt-5 rounded-2xl border border-line bg-surface p-6 sm:p-8">
            <h3 className="font-semibold text-text">Included with every website</h3>
            <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {["HTTPS on every page", "Hosted in India", "Your Deskzo address", "Made for phones", "The section editor", "Sitemap and search data", "Enquiries into your workspace", "A live preview before you sign up"].map((item) => (
                <li key={item} className="flex items-center gap-2.5 text-[15px] text-text">
                  <Check aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-success" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-6 text-center">
            <Link href={plansHref()} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-brand hover:underline">
              See plans and prices
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </p>
        </Container>
      </section>

      {/* Questions, answered with only what is true today. */}
      <section className="py-16 sm:py-24">
        <Container className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
          <div className="space-y-4">
            <h2 className="text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-text text-balance sm:text-5xl">Questions before you start</h2>
            <p className="text-muted">
              Something else on your mind?{" "}
              <Link href="/contact?topic=sales" className="font-medium text-brand hover:underline">
                Ask us
              </Link>
              .
            </p>
          </div>
          <div className="border-t border-line">
            {FAQ.map((f, i) => (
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

      {/* The last call to action: a dark band, like the home page's. */}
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
                <h2 className="text-4xl font-semibold leading-[1.04] tracking-[-0.04em] text-white text-balance sm:text-6xl">Pick a design and make it yours today</h2>
                <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-white/70 sm:text-xl">Not sure which one fits? Tell us about your business and we&apos;ll help you pick, or set your website up with you.</p>
                <div className="mt-10 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                  <PillLink href="#designs" label="Browse designs" tone="light" />
                  <PillLink href="/contact?topic=sales" label="Talk to us" tone="glass" />
                </div>
              </div>
            </div>
          </Reveal>
        </Container>
      </section>

      <JsonLdScript data={[{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }]} />
    </>
  );
}
