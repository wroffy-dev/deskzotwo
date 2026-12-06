import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Container, Eyebrow } from "@/components/site/ui";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { catalogueCards, type CatalogueCard } from "@/lib/sites/catalogue";
import { configureHref } from "@/lib/sites/configurator";
import { cn } from "@/lib/utils";

/**
 * deskzo.com/sites — Deskzo Sites' marketplace (owner, 4 Dec 2026 — docs/notes/sites-plan-review.md): the designs
 * on sale, by industry (`?category=dental`), read live from the catalogue in the control plane. Each card opens its
 * preview (/sites/<design>); "Use this design" (or, for a premium design, "Get an estimate") opens the configurator
 * (/sites/configure/<design>), which ends in an estimate to sign up with (src/actions/platform/sites-configure.ts).
 */

export const metadata: Metadata = {
  title: "Deskzo Sites: websites for clinics, salons and small businesses",
  description: "Pick a website design made for your kind of business. Your bookings and enquiries land in your Deskzo workspace.",
};

function Thumbnail({ card }: { card: CatalogueCard }) {
  return (
    <div aria-hidden="true" className="relative flex h-48 flex-col gap-2 overflow-hidden p-5" style={{ background: `color-mix(in srgb, ${card.accent} 12%, white)` }}>
      <span className="max-w-[80%] text-lg font-bold leading-tight" style={{ color: card.accent }}>
        {card.headline}
      </span>
      {card.action && (
        <span className="self-start rounded-md px-2.5 py-1 text-xs font-semibold text-white" style={{ background: card.accent }}>
          {card.action}
        </span>
      )}
      <div className="mt-auto grid grid-cols-3 gap-2">
        {(card.highlights.length ? card.highlights : ["", "", ""]).map((h, i) => (
          <span key={i} className="truncate rounded-md bg-white/80 px-2 py-2 text-[11px] text-neutral-700">
            {h}
          </span>
        ))}
      </div>
    </div>
  );
}

export default async function SitesMarketplace({ searchParams }: PageProps<"/platform-site/sites">) {
  const query = await searchParams;
  const categories = controlConfigured() ? await catalogueCards(controlDb()).catch(() => []) : [];
  const withDesigns = categories.filter((c) => c.templates.length);
  const wanted = typeof query.category === "string" ? query.category : "";
  const current = withDesigns.find((c) => c.key === wanted) ?? withDesigns[0] ?? null;
  const free = current?.templates.filter((t) => t.tier === "FREE").length ?? 0;
  return (
    <>
      <section className="border-b border-line bg-surface-sunken">
        <Container className="py-16 sm:py-20">
          <div className="max-w-3xl space-y-5">
            <Eyebrow>Deskzo Sites</Eyebrow>
            <h1 className="text-4xl font-semibold tracking-tight text-text text-balance sm:text-5xl">A website for your business, made for your industry</h1>
            <p className="text-lg text-muted">
              Pick a design made for your kind of business and make it yours: your services, hours, photos and colours. Bookings and enquiries from your
              website land straight in your Deskzo workspace.
            </p>
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-text">
              <li>✓ HTTPS included</li>
              <li>✓ Your own domain</li>
              <li>✓ Edit it yourself, publish when ready</li>
              <li>✓ Hosted in India</li>
            </ul>
          </div>
        </Container>
      </section>

      <Container className="space-y-8 py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-3xl font-semibold tracking-tight text-text">Designs for your industry</h2>
            <p className="text-muted">Each design is a complete website — pages, sample content and the buttons your customers need.</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            <Link href="/sites/templates" className="text-brand hover:underline">
              Browse every template
            </Link>
            <Link href="/contact?topic=sales" className="text-brand hover:underline">
              Can&apos;t find your business? Ask us
            </Link>
          </div>
        </div>

        {withDesigns.length > 0 && (
          <nav aria-label="Industries" className="flex flex-wrap gap-2">
            {withDesigns.map((c) => (
              <Link
                key={c.key}
                href={`/sites?category=${c.key}`}
                aria-current={c.key === current?.key ? "page" : undefined}
                className={cn("inline-flex min-h-11 items-center rounded-full border px-4 text-sm", c.key === current?.key ? "border-text bg-text text-bg" : "border-line-strong text-text hover:bg-surface-sunken")}
              >
                {c.name}
              </Link>
            ))}
          </nav>
        )}

        {!current ? (
          <p className="rounded-xl border border-line p-8 text-center text-muted">New designs are on their way. Write to us and we&apos;ll set your website up with you.</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              {current.templates.length} design{current.templates.length === 1 ? "" : "s"} · {free} free, {current.templates.length - free} premium
            </p>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {current.templates.map((t) => (
                <article key={t.key} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
                  <Thumbnail card={t} />
                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-lg font-semibold text-text">{t.name}</h3>
                      <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", t.tier === "FREE" ? "bg-success-bg text-success" : "bg-warning-bg text-warning")}>
                        {t.tier === "FREE" ? "Free" : "Premium"}
                      </span>
                    </div>
                    {t.summary && <p className="text-sm text-muted">{t.summary}</p>}
                    <p className="text-xs text-muted">
                      {t.pages} page{t.pages === 1 ? "" : "s"} · version {t.version}
                    </p>
                    <div className="mt-auto flex gap-2 pt-3">
                      <ButtonLink href={`/sites/${t.key}`} label="Preview" tone="secondary" size="lg" className="flex-1 justify-center" />
                      <ButtonLink href={configureHref(t.key)} label={t.tier === "FREE" ? "Use this design" : "Get an estimate"} size="lg" className="flex-1 justify-center" />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </Container>

      <section className="border-t border-line bg-surface-sunken">
        <Container className="grid gap-6 py-14 sm:grid-cols-4">
          {[
            ["1", "Pick a design", "Made for your industry, with the pages and buttons your customers need."],
            ["2", "Sign up", "Your workspace starts with your website already made from the design."],
            ["3", "Make it yours", "Your words, services, hours and colours. See it on a phone as you go."],
            ["4", "Publish", "Live on your Deskzo address at once; connect your own domain when you like."],
          ].map(([n, title, text]) => (
            <div key={n} className="space-y-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand font-semibold text-brand-contrast">{n}</span>
              <h3 className="font-semibold text-text">{title}</h3>
              <p className="text-sm text-muted">{text}</p>
            </div>
          ))}
        </Container>
      </section>
    </>
  );
}
