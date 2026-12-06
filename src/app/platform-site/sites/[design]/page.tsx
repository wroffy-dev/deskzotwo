import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Eye, Hammer, Rocket, Sparkles } from "lucide-react";
import { ButtonLink, Container } from "@/components/site/ui";
import { DesignPicture } from "@/components/sites/gallery/design-picture";
import { SiteView } from "@/components/sites/render";
import { ScaledSite } from "@/components/sites/studio/preview/scaled";
import { StudioSite, studioPage } from "@/components/sites/studio/site";
import { studioAbilities } from "@/lib/sites/catalogue";
import { configureHref } from "@/lib/sites/configurator";
import { picturesOn } from "@/lib/sites/design-pictures";
import { buildHref, designHref, offeredDesign, previewHref } from "@/lib/sites/gallery";
import { pageAt } from "@/lib/sites/spec";

/**
 * A design's details on deskzo.com/sites/<design>: what it looks like on a desktop and a phone, its pages, what it
 * lets visitors do, and the ways on — the interactive preview, "Build a website like this" (a private draft to edit
 * before paying anything), and "Configure and buy" (the configurator's estimate). The version shown is the one on
 * offer now, the one a new site gets.
 */

type Params = { design: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { design } = await params;
  const t = await offeredDesign(design);
  if (!t) return { title: "Design not found" };
  return {
    title: `${t.name}: a website template for ${t.category.name.toLowerCase()}`,
    description: `${t.summary} See it on a desktop and a phone, try its demo, and build your own from it.`,
    alternates: { canonical: designHref(t.key) },
  };
}

const EDITOR_POINTS = [
  "Click any heading, picture or button on the page to change it",
  "Add, move, duplicate and hide sections; hide one on phones only",
  "Set your colours, fonts, corners and button style once for every page",
  "See it as a desktop, tablet and phone while you edit",
  "Ask Deskzo AI for a change, see it before and after, then apply or reject it",
  "Every change saves itself; undo, redo and go back to an earlier copy",
];

export default async function DesignDetails({ params }: { params: Promise<Params> }) {
  const { design } = await params;
  const t = await offeredDesign(design);
  if (!t) notFound();
  const studio = t.studio;
  const home = studio ? studioPage(studio.doc, studio.data, "") : null;
  const v1Home = studio ? null : pageAt(t.spec, "");
  const pages = studio
    ? studio.doc.pages.filter((p) => p.kind === "standard").map((p) => ({ slug: p.slug, title: p.title, about: p.seo.description, sections: p.sections.filter((s) => !s.hidden).length }))
    : t.spec.pages.map((p) => ({ slug: p.slug, title: p.doc.title, about: p.doc.seo.description, sections: p.doc.blocks.length }));
  const productPage = studio?.doc.pages.find((p) => p.kind === "product");
  const firstProduct = studio?.data.products[0];
  const abilities = studio ? studioAbilities(studio.doc) : [];
  const premium = t.tier === "PREMIUM";
  // Pictures of the front page where this server has a browser to take them (src/lib/sites/design-pictures.ts), so the
  // design's sample words aren't this page's. Drawn instead, the links point into the design's preview (`base`), a
  // real page kept out of search: on deskzo.com the design's own paths, such as /shop, are no page at all.
  const pictures = picturesOn() && Boolean(home ?? v1Home);
  const site = (mode: "desktop" | "mobile") =>
    studio && home ? (
      <StudioSite doc={studio.doc} data={studio.data} at={home} mode="demo" base={previewHref(t.key)} storeKey={`deskzo-thumb:${t.key}:${mode}`} />
    ) : v1Home ? (
      <SiteView spec={t.spec} page={v1Home} base={previewHref(t.key)} />
    ) : null;

  return (
    <>
      <section className="border-b border-line bg-surface">
        <Container className="py-10 lg:py-14">
          <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted">
            <Link href="/sites" className="hover:text-text hover:underline">
              Website designs
            </Link>
            <span aria-hidden="true"> / </span>
            <Link href={`/sites?category=${t.category.key}`} className="hover:text-text hover:underline">
              {t.category.name}
            </Link>
          </nav>
          <div className="grid items-center gap-10 lg:grid-cols-[2fr_3fr]">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={premium ? "rounded-full bg-warning-bg px-2.5 py-0.5 text-xs font-semibold text-warning" : "rounded-full bg-success-bg px-2.5 py-0.5 text-xs font-semibold text-success"}>{premium ? "Premium" : "Free"}</span>
                <span className="text-sm text-muted">
                  For {t.category.name.toLowerCase()} · version {t.version}
                </span>
              </div>
              <h1 className="text-4xl font-semibold tracking-tight text-text lg:text-5xl">{t.name}</h1>
              <p className="text-lg text-muted">{t.summary}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <ButtonLink href={buildHref(t.key)} label="Build a website like this" />
                <ButtonLink href={previewHref(t.key)} label="Live preview" tone="secondary" />
              </div>
              <p className="text-sm text-muted">
                Building is free: you get a private draft to make your own. {premium ? "Choose a plan when you want to publish it. " : ""}
                <Link href={configureHref(t.key)} className="font-medium text-brand hover:underline">
                  Configure and buy
                </Link>{" "}
                if you&apos;d rather have an estimate first.
              </p>
            </div>
            <div className="relative pb-10 lg:pb-0">
              <div className="overflow-hidden rounded-xl border border-line bg-white shadow-lg">
                <div className="flex items-center gap-1.5 border-b border-line bg-surface-sunken px-3 py-2" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                  <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                  <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                </div>
                {pictures ? (
                  <DesignPicture design={t} device="desktop" label={`${t.name} on a desktop screen: its home page`} sizes="(min-width: 1024px) 55vw, 100vw" eager />
                ) : (
                  <ScaledSite width={1280} height={800} label={`${t.name} on a desktop screen: its home page`}>
                    {site("desktop")}
                  </ScaledSite>
                )}
              </div>
              <div className="absolute -bottom-2 right-4 w-[26%] min-w-[110px] overflow-hidden rounded-[1.4rem] border-[6px] border-neutral-900 bg-white shadow-xl lg:-bottom-8 lg:-right-4">
                {pictures ? (
                  <DesignPicture design={t} device="phone" label={`${t.name} on a phone: its home page`} sizes="(min-width: 1024px) 180px, 26vw" eager />
                ) : (
                  <ScaledSite width={390} height={800} label={`${t.name} on a phone: its home page`}>
                    {site("mobile")}
                  </ScaledSite>
                )}
              </div>
            </div>
          </div>
        </Container>
      </section>

      <Container className="space-y-16 py-14 lg:py-20">
        {abilities.length > 0 && (
          <section aria-labelledby="can-do" className="space-y-5">
            <h2 id="can-do" className="text-2xl font-semibold text-text">
              What your visitors can do
            </h2>
            <ul className="flex flex-wrap gap-2">
              {abilities.map((a) => (
                <li key={a} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm">
                  <Check className="h-4 w-4 text-success" aria-hidden="true" /> {a}
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted">In the preview these are demos with sample data: nothing is charged, booked or sent.</p>
          </section>
        )}

        <section aria-labelledby="pages" className="space-y-5">
          <h2 id="pages" className="text-2xl font-semibold text-text">
            Its pages
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pages.map((p) => (
              <li key={p.slug} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
                <p className="font-semibold text-text">{p.title}</p>
                {p.about && <p className="flex-1 text-sm text-muted">{p.about}</p>}
                <Link href={previewHref(t.key, p.slug)} className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
                  <Eye className="h-4 w-4" aria-hidden="true" /> Preview {p.title.toLowerCase()}
                </Link>
              </li>
            ))}
            {productPage && firstProduct && (
              <li className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
                <p className="font-semibold text-text">{productPage.title}</p>
                <p className="flex-1 text-sm text-muted">One design for every product: pictures, options, price and add to {studio?.doc.vertical === "bakery" ? "order" : "bag"}.</p>
                <Link href={previewHref(t.key, `${productPage.slug}/${firstProduct.slug}`)} className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
                  <Eye className="h-4 w-4" aria-hidden="true" /> Preview a product
                </Link>
              </li>
            )}
          </ul>
        </section>

        {studio && (
          <section aria-labelledby="edit" className="grid gap-8 rounded-xl border border-line bg-surface p-6 lg:grid-cols-[1fr_2fr] lg:p-10">
            <div className="space-y-3">
              <Sparkles className="h-6 w-6 text-brand" aria-hidden="true" />
              <h2 id="edit" className="text-2xl font-semibold text-text">
                Make it yours in the editor
              </h2>
              <p className="text-muted">Change the words, pictures, colours and order of everything, on every screen size, without breaking the layout.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {EDITOR_POINTS.map((p) => (
                <li key={p} className="flex gap-2 text-sm text-text">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> {p}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="how" className="space-y-6">
          <h2 id="how" className="text-2xl font-semibold text-text">
            How it works
          </h2>
          <ol className="grid gap-4 md:grid-cols-3">
            {[
              { icon: Hammer, title: "Build", text: "Start a private draft from this design. Only you and your team can see it." },
              { icon: Sparkles, title: "Make it yours", text: "Put in your business, your products or services and your pictures. The sample content is there to be replaced." },
              { icon: Rocket, title: "Publish", text: premium ? "Choose a plan for the design, then publish when you're ready. Nothing goes live until you say so." : "Publish when you're ready. Nothing goes live until you say so." },
            ].map((s, i) => (
              <li key={s.title} className="space-y-2 rounded-lg border border-line bg-surface p-5">
                <s.icon className="h-5 w-5 text-brand" aria-hidden="true" />
                <p className="font-semibold text-text">
                  {i + 1}. {s.title}
                </p>
                <p className="text-sm text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={buildHref(t.key)} label="Build a website like this" />
            <ButtonLink href={configureHref(t.key)} label="Configure and buy" tone="secondary" />
          </div>
          <p className="text-sm text-muted">The business, people, products and prices in this design are made up, to show how it works. Pictures are Deskzo&apos;s own drawings; put in your own photographs.</p>
        </section>
      </Container>
    </>
  );
}
