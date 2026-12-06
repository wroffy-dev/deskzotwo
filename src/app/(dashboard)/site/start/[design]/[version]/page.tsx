import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { checkStudioStart } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { StartFromDesign } from "@/components/sites/studio/start-button";
import { sitesDomain } from "@/lib/sites/host";

/**
 * "Build a website like this", inside the workspace (/site/start/<design>/<version>): the design and its exact version
 * come in the address, so they are still there after signing in (the sign-in keeps the path it was sent from). The
 * person confirms, and the workspace's website is made from that version as a private draft — its first, or, when it
 * has one and its plan allows more, another under a name of its own (src/lib/sites/keys.ts).
 */

type Params = { design: string; version: string };

export const metadata: Metadata = { title: "Build your website" };

export default async function StartFromDesignPage({ params }: { params: Promise<Params> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const { design, version } = await params;
  const check = await checkStudioStart(decodeURIComponent(design), decodeURIComponent(version));
  if (check.state === "not-allowed") notFound();

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-6">
      <div>
        <h1 className="text-xl font-semibold text-text">Build your website</h1>
        <p className="mt-1 text-sm text-muted">From the design you picked on Deskzo.</p>
      </div>
      {check.state === "ready" && (
        <section className="space-y-4 rounded-xl border border-line bg-surface p-6">
          <div className="space-y-1">
            <p className="text-sm text-muted">
              {check.design.category} · version {check.design.version} · {check.design.tier === "PREMIUM" ? "premium design" : "free design"}
            </p>
            <h2 className="text-lg font-semibold text-text">{check.design.name}</h2>
            <p className="text-sm text-muted">{check.design.summary}</p>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-text">
            <li>Your website starts as a private draft with the design&apos;s sample content, to replace with your own.</li>
            <li>Nothing is published and nothing is charged.</li>
            {check.design.tier === "PREMIUM" && <li>It&apos;s a premium design: you can build and edit it now, and choose a plan for it when you want to publish.</li>}
          </ul>
          <StartFromDesign design={check.design.key} versionId={check.design.versionId} name={check.design.name} />
        </section>
      )}
      {check.state === "add" && (
        <section className="space-y-4 rounded-xl border border-line bg-surface p-6">
          <div className="space-y-1">
            <p className="text-sm text-muted">
              {check.design.category} · version {check.design.version} · {check.design.tier === "PREMIUM" ? "premium design" : "free design"}
            </p>
            <h2 className="text-lg font-semibold text-text">Add a website: {check.design.name}</h2>
            <p className="text-sm text-muted">{check.design.summary}</p>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-text">
            <li>
              This workspace has {check.count === 1 ? "a website" : `${check.count} websites`}; your plan includes {check.allowed === null ? "as many as you need" : check.allowed}. This one is
              added beside {check.count === 1 ? "it" : "them"}, which stay as they are.
            </li>
            <li>It starts as a private draft with the design&apos;s sample content. Nothing is published and nothing is charged.</li>
            {check.design.tier === "PREMIUM" && <li>It&apos;s a premium design: you can build and edit it now, and choose a plan for it when you want to publish.</li>}
          </ul>
          <StartFromDesign design={check.design.key} versionId={check.design.versionId} name={check.design.name} another={{ workspaceSlug: check.workspaceSlug, sitesDomain: sitesDomain() }} />
        </section>
      )}
      {check.state === "has-site" && (
        <section className="space-y-3 rounded-xl border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold text-text">This workspace has {check.allowed === 1 ? "its website" : "all its websites"} already</h2>
          <p className="text-sm text-muted">
            {check.allowed === 1 ? "Your plan includes one website" : `Your plan includes ${check.allowed} websites, and they are all made`}. Yours stay as they are; open one to
            change it, or choose a plan with more websites to add this design as another.
          </p>
          <Link href={check.studio ? "/site/editor" : "/site"} className="inline-flex h-9 items-center rounded-md bg-brand px-3 text-sm font-semibold text-brand-contrast">
            {check.studio ? "Open the editor" : "Open the Website page"}
          </Link>
        </section>
      )}
      {check.state === "gone" && (
        <section className="space-y-3 rounded-xl border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold text-text">That design can&apos;t be used</h2>
          <p className="text-sm text-muted">{check.error}</p>
          <Link href="/site" className="text-sm font-medium text-brand hover:underline">
            Go to the Website page
          </Link>
        </section>
      )}
    </div>
  );
}
