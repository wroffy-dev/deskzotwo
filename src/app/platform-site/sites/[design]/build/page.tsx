import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Building2, UserPlus } from "lucide-react";
import { buttonClasses, Container } from "@/components/site/ui";
import { designHref, offeredDesign, previewHref } from "@/lib/sites/gallery";
import { configureHref } from "@/lib/sites/configurator";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";

/**
 * "Build a website like this" (deskzo.com/sites/<design>/build): the design becomes a private draft in a workspace,
 * to edit before anything is bought or published. Two ways:
 *
 *   · new to Deskzo — signing up with the design and the exact version shown (/signup?design=…&version=…); the
 *     workspace is made with the site already in it;
 *   · a workspace already — its address, then its own Website page (/site/start/<design>/<version>) there, behind
 *     its sign-in; the design and version are in the path, which signing in keeps, so they are still there after.
 *
 * The version is the one on offer when this page was drawn. If staff publish a newer one in between, the workspace
 * says so rather than quietly using another.
 */

type Params = { design: string };
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?$/;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { design } = await params;
  const t = await offeredDesign(design);
  return t ? { title: `Build a website like ${t.name}`, robots: { index: false } } : { title: "Design not found" };
}

function workspaceStart(slug: string, design: string, versionId: string): string {
  const port = process.env.PLATFORM_PORT?.trim();
  const host = `${slug}.${platformDomain()}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}/site/start/${encodeURIComponent(design)}/${encodeURIComponent(versionId)}`;
}

export default async function BuildFromDesign({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { design } = await params;
  const t = await offeredDesign(design);
  if (!t) notFound();
  const query = await searchParams;
  const typed = typeof query.workspace === "string" ? query.workspace.trim().toLowerCase().replace(/\..*$/, "") : "";
  if (typed && SLUG.test(typed)) redirect(workspaceStart(typed, t.key, t.versionId));
  const port = process.env.PLATFORM_PORT?.trim();
  const suffix = `.${platformDomain()}${port ? `:${port}` : ""}`;
  const signup = `/signup?product=sites&design=${encodeURIComponent(t.key)}&version=${encodeURIComponent(t.versionId)}`;

  return (
    <Container className="max-w-4xl space-y-10 py-12 lg:py-16">
      <div className="space-y-3">
        <Link href={designHref(t.key)} className="text-sm font-medium text-brand hover:underline">
          ← {t.name}
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight text-text lg:text-4xl">Build a website like {t.name}</h1>
        <p className="text-lg text-muted">
          You get a private draft of {t.name} (version {t.version}) with its sample content, to make your own in the editor. Nobody else sees it, nothing is charged, and nothing is published until you say so.
          {t.tier === "PREMIUM" ? " It's a premium design: you choose a plan for it before publishing." : ""}
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <section aria-labelledby="new" className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-6">
          <UserPlus className="h-6 w-6 text-brand" aria-hidden="true" />
          <h2 id="new" className="text-xl font-semibold text-text">
            New to Deskzo
          </h2>
          <p className="flex-1 text-sm text-muted">Create your workspace. It opens with this design as your website&apos;s draft.</p>
          <a href={signup} className={buttonClasses("primary")}>
            Create my workspace
          </a>
        </section>
        <section aria-labelledby="have" className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-6">
          <Building2 className="h-6 w-6 text-brand" aria-hidden="true" />
          <h2 id="have" className="text-xl font-semibold text-text">
            Already on Deskzo
          </h2>
          <form method="get" className="flex flex-1 flex-col gap-3">
            <label htmlFor="workspace" className="text-sm font-medium text-text">
              Your workspace address
            </label>
            <div className="flex items-center rounded-lg border border-line-strong bg-bg focus-within:outline focus-within:outline-2 focus-within:outline-[var(--focus)]">
              <input id="workspace" name="workspace" required pattern="\s*[A-Za-z0-9](?:[A-Za-z0-9\-]{0,40}[A-Za-z0-9])?(?:\..*)?\s*" title="Your workspace's address: letters, digits and hyphens, like acme" autoComplete="off" spellCheck={false} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-text outline-none" aria-describedby="workspace-help" />
              <span className="pr-3 text-sm text-muted">{suffix}</span>
            </div>
            <p id="workspace-help" className="text-sm text-muted">
              You&apos;ll sign in there if you aren&apos;t already, then confirm. The design comes with you.
            </p>
            <button type="submit" className={`${buttonClasses("secondary")} mt-auto`}>
              Continue to my workspace
            </button>
          </form>
        </section>
      </div>

      <p className="text-sm text-muted">
        Want a price first?{" "}
        <Link href={configureHref(t.key)} className="font-medium text-brand hover:underline">
          Configure and buy
        </Link>{" "}
        gives you an estimate for {t.name} with the features you choose. Or{" "}
        <Link href={previewHref(t.key)} className="font-medium text-brand hover:underline">
          try the preview again
        </Link>
        .
      </p>
    </Container>
  );
}
