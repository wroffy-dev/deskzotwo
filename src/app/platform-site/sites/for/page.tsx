import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Breadcrumbs, Container } from "@/components/site/ui";
import { INDUSTRY_PAGES, pagesShown, type IndustryPage } from "@/lib/sites/industry-pages";
import { templateHub } from "@/lib/sites/template-hub";

/**
 * deskzo.com/sites/for — every page for one kind of business (src/lib/sites/industry-pages), in three groups: designs made
 * for it, a close design made for another business, and no design made for it yet. Only pages a visitor can open now.
 */

export const metadata: Metadata = {
  title: "Websites for every kind of business in India",
  description: "Website designs and guides for clinics, shops, bakeries, kitchens, hotels, garages and more. Build it free, hosted in India.",
  alternates: { canonical: "/sites/for" },
};

function Group({ title, intro, pages }: { title: string; intro: string; pages: IndustryPage[] }) {
  if (!pages.length) return null;
  return (
    <section className="space-y-6">
      <div className="max-w-3xl space-y-2">
        <h2 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">{title}</h2>
        <p className="text-muted">{intro}</p>
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {pages.map((p) => (
          <li key={p.slug} className="group relative flex h-full flex-col gap-2 overflow-hidden rounded-2xl border border-line bg-surface p-5 pt-6 transition-shadow hover:shadow-md">
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5" style={{ background: p.accent }} />
            <h3>
              <Link href={`/sites/for/${p.slug}`} className="inline-flex items-center gap-1.5 text-[17px] font-semibold text-text after:absolute after:inset-0 after:rounded-2xl group-hover:text-brand">
                {p.name}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </h3>
            <p className="text-sm text-muted">{p.line}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function EveryBusiness() {
  const shown = pagesShown(new Set((await templateHub()).flatMap((i) => i.designs.map((d) => d.key))));
  if (!shown.size) notFound();
  const pages = INDUSTRY_PAGES.filter((p) => shown.has(p.slug));
  return (
    <Container className="space-y-14 pb-20 pt-6 sm:space-y-20 sm:pb-28">
      <div className="space-y-5">
        <Breadcrumbs trail={[{ name: "Deskzo Sites", href: "/sites" }]} current="Websites for" />
        <h1 className="max-w-3xl text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-text text-balance sm:text-5xl">Websites for every kind of business</h1>
        <p className="max-w-2xl text-lg leading-8 text-muted">What a website for your business needs, and the design to start from. Building is free, and nothing goes live until you publish.</p>
      </div>
      <Group title="Designs made for you" intro="A complete website made for your kind of business, with sample content to replace." pages={pages.filter((p) => p.kind === "designed" && !p.borrowed)} />
      <Group title="Start from a close design" intro="No design is made for these yet; one made for another business fits, and the page says how." pages={pages.filter((p) => p.kind === "designed" && !!p.borrowed)} />
      <Group title="No design made for you yet" intro="What your website needs, what a Deskzo website does for it today, and where to start." pages={pages.filter((p) => p.kind === "planned")} />
    </Container>
  );
}
