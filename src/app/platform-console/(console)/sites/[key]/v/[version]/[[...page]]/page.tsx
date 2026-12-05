import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Banner } from "@/components/console/kit/banner";
import { PageHeader } from "@/components/console/kit/page-header";
import { Panel } from "@/components/console/kit/panel";
import { RelativeTime } from "@/components/console/kit/relative-time";
import { StatusPill } from "@/components/console/kit/status";
import { SiteView } from "@/components/sites/render";
import { plural } from "@/lib/console-shared/format";
import { PAGE_ROLES } from "@/lib/console-shared/nav";
import { VERSION_STATUS } from "@/lib/console-shared/sites";
import { consoleStaff } from "@/lib/platform/console-page";
import { siteVersionView } from "@/lib/sites/console-data";
import { pageAt } from "@/lib/sites/spec";

/** From the address only — a title never carries data past the sign-in gate. */
export async function generateMetadata({ params }: PageProps<"/platform-console/sites/[key]/v/[version]/[[...page]]">): Promise<Metadata> {
  const { key, version } = await params;
  return { title: `${String(key).slice(0, 60)} v${String(version).slice(0, 6)} · Sites catalogue` };
}

/**
 * One version of a Deskzo Sites design, as a website — drafts too, which nothing else shows — drawn by the same
 * renderer as a customer's site and the deskzo.com/sites preview (src/components/sites/render.tsx), its links
 * kept inside this page. Above it, what it still lacks to be published; below it, its website as JSON, to copy
 * into a new version. Every staff member may look; nothing here changes anything.
 */
export default async function ConsoleSiteVersionPage({ params }: PageProps<"/platform-console/sites/[key]/v/[version]/[[...page]]">) {
  await consoleStaff(PAGE_ROLES.sites);
  const { key, version, page } = await params;
  const view = await siteVersionView(String(key), Number(version));
  if (!view) notFound();
  const slug = (Array.isArray(page) ? page : []).join("/");
  const shown = view.spec ? pageAt(view.spec, slug) : null;
  if (view.spec && !shown) notFound();
  const status = VERSION_STATUS[view.version.status];
  const base = `/sites/${view.design.key}/v/${view.version.version}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Sites catalogue", href: "/sites" }, { label: view.design.name, href: `/sites/${view.design.key}` }, { label: `Version ${view.version.version}` }]}
        title={`${view.design.name} — version ${view.version.version}`}
        chips={<StatusPill tone={status.tone}>{status.label}</StatusPill>}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{view.version.createdByName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {view.version.publishedAt ? "published " : "made "}
              <RelativeTime at={view.version.publishedAt ?? view.version.createdAt} absolute="date" />
            </span>
            {view.version.note && (
              <>
                <span aria-hidden="true">·</span>
                <span>{view.version.note}</span>
              </>
            )}
          </span>
        }
      />

      <div className="space-y-6">
        {view.issueCount > 0 && (
          <Banner tone={view.version.status === "DRAFT" ? "warning" : "danger"} title={view.version.status === "DRAFT" ? `Not ready to publish: ${plural(view.issueCount, "problem")}` : `It no longer passes its checks: ${plural(view.issueCount, "problem")}`}>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {view.issues.map((i, n) => (
                <li key={n}>
                  <span className="font-mono text-xs">{i.path || "the website"}</span> — {i.message}
                </li>
              ))}
              {view.issueCount > view.issues.length && <li>and {view.issueCount - view.issues.length} more</li>}
            </ul>
          </Banner>
        )}

        {view.spec && shown ? (
          <div className="overflow-hidden rounded-xl border border-line shadow-sm">
            <SiteView spec={view.spec} page={shown} base={base} />
          </div>
        ) : (
          <Banner tone="danger" title="It can't be drawn.">
            Its website doesn&apos;t pass even a draft&apos;s checks. Replace it with one that does, or delete the draft.
          </Banner>
        )}

        <Panel title="Its website, as JSON" description={`${status.meaning} Copy this into a new version to change it.`}>
          <details>
            <summary className="cursor-pointer text-sm font-medium text-brand">Show the JSON</summary>
            <pre className="mt-3 max-h-[32rem] overflow-auto rounded-lg border border-line bg-surface-sunken p-3 font-mono text-[11px] leading-relaxed text-text">{view.json}</pre>
          </details>
        </Panel>
      </div>
    </>
  );
}
