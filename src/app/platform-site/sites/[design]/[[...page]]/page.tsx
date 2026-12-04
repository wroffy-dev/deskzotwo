import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ButtonLink, Container } from "@/components/site/ui";
import { SiteView } from "@/components/sites/render";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { TEMPLATE_KEY, templateForNewSite, TemplateUnavailable } from "@/lib/sites/catalogue";
import { configureHref } from "@/lib/sites/configurator";
import { pageAt } from "@/lib/sites/spec";

/**
 * A design's live preview on deskzo.com/sites/<design>[/<page>]: the template's newest published version rendered
 * exactly as a customer's site renders (src/components/sites/render.tsx), its own links kept inside the preview.
 * Sample content, and said so. "Build a website like this" (for a premium design, "Get an estimate") opens the
 * configurator with this design (/sites/configure/<design>).
 */

const load = cache(async (design: string, page: string[] | undefined) => {
  if (!TEMPLATE_KEY.test(design) || !controlConfigured()) return null;
  try {
    const template = await templateForNewSite(controlDb(), design);
    const shown = pageAt(template.spec, (page ?? []).join("/"));
    return shown ? { template, page: shown } : null;
  } catch (err) {
    if (err instanceof TemplateUnavailable) return null;
    throw err;
  }
});

type Params = { design: string; page?: string[] };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { design, page } = await params;
  const found = await load(design, page);
  if (!found) return { title: "Design not found" };
  return {
    title: `${found.template.name}: a website design for ${found.template.category.name.toLowerCase()}`,
    description: `Preview ${found.template.name}, a website design for ${found.template.category.name.toLowerCase()}, with sample content.`,
  };
}

export default async function DesignPreview({ params }: { params: Promise<Params> }) {
  const { design, page } = await params;
  const found = await load(design, page);
  if (!found) notFound();
  const { template } = found;
  const free = template.tier === "FREE";
  return (
    <>
      <div className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <Container className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Link href={`/sites?category=${template.category.key}`} className="font-medium text-brand hover:underline">
              ← All designs for {template.category.name.toLowerCase()}
            </Link>
            <span className="font-semibold text-text">{template.name}</span>
            <span className={free ? "rounded-full bg-success-bg px-2.5 py-0.5 text-xs font-semibold text-success" : "rounded-full bg-warning-bg px-2.5 py-0.5 text-xs font-semibold text-warning"}>{free ? "Free" : "Premium"}</span>
            <span className="text-muted">Example business · sample content · version {template.version}</span>
          </div>
          <div className="flex gap-2">
            <ButtonLink href="/contact?topic=sales" label="Chat with Deskzo Sales" tone="secondary" />
            <ButtonLink href={configureHref(template.key)} label={free ? "Build a website like this" : "Get an estimate"} />
          </div>
        </Container>
      </div>
      <div className="bg-surface-sunken py-6">
        <div className="mx-auto max-w-6xl overflow-hidden rounded-xl border border-line shadow-sm">
          <SiteView spec={template.spec} page={found.page} base={`/sites/${template.key}`} />
        </div>
      </div>
    </>
  );
}
