import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Layers } from "lucide-react";
import { Banner } from "@/components/console/kit/banner";
import { EmptyState } from "@/components/console/kit/empty-state";
import { PageHeader } from "@/components/console/kit/page-header";
import { DefinitionList, Panel } from "@/components/console/kit/panel";
import { StatusPill } from "@/components/console/kit/status";
import { DesignPriceButton, DesignSaleButton, EditDesignButton, NewVersionButton, VersionTable } from "@/components/console/sites/sites-panels";
import { formatMoney } from "@/lib/billing/money";
import { PAGE_ROLES } from "@/lib/console-shared/nav";
import { capsFor } from "@/lib/console-shared/roles";
import { DESIGN_STATE, PREMIUM_NOTE, TIER_LABEL } from "@/lib/console-shared/sites";
import { consoleStaff } from "@/lib/platform/console-page";
import { siteDesignDetail } from "@/lib/sites/console-data";

/** From the address only — a title never carries data past the sign-in gate. */
export async function generateMetadata({ params }: PageProps<"/platform-console/sites/[key]">): Promise<Metadata> {
  const { key } = await params;
  return { title: `${String(key).slice(0, 60)} · Sites catalogue` };
}

/**
 * One Deskzo Sites design: what deskzo.com/sites says about it, whether a new customer can have it, and its
 * versions — the one on offer, the ones retired (kept for the sites made from them) and drafts. Every staff
 * member may look; owners and admins change it, add versions and publish them.
 */
export default async function ConsoleSiteDesignPage({ params }: PageProps<"/platform-console/sites/[key]">) {
  const staff = await consoleStaff(PAGE_ROLES.sites);
  const caps = capsFor(staff.role);
  const { key } = await params;
  const detail = await siteDesignDetail(String(key));
  if (!detail) notFound();
  const { design, categories, versions } = detail;
  const state = DESIGN_STATE[design.state];

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Sites catalogue", href: "/sites" }, { label: design.name }]}
        title={design.name}
        chips={
          <>
            <StatusPill tone={state.tone}>{state.label}</StatusPill>
            <StatusPill tone={design.tier === "PREMIUM" ? "brand" : "neutral"}>{TIER_LABEL[design.tier]}</StatusPill>
          </>
        }
        subtitle={<span className="font-mono text-xs text-text">deskzo.com/sites/{design.key}</span>}
        actions={
          caps.manage ? (
            <>
              <EditDesignButton design={design} categories={categories} />
              <DesignPriceButton design={design} />
              <DesignSaleButton design={design} />
            </>
          ) : undefined
        }
      />

      <div className="space-y-6">
        <Banner tone={state.tone === "success" ? "success" : state.tone === "warning" ? "warning" : "neutral"} title={state.meaning}>
          {design.offeredVersion !== null ? `New sites get version ${design.offeredVersion}.` : "Publish a version to offer it."}
          {design.tier === "PREMIUM" ? ` ${PREMIUM_NOTE}` : ""}
        </Banner>

        <Panel title="As deskzo.com/sites lists it">
          <DefinitionList
            items={[
              { term: "Name", value: design.name },
              { term: "Category", value: `${design.category.name}${design.category.active ? "" : " (off sale)"}` },
              { term: "Summary", value: design.summary || "—", wide: true },
              { term: "Tier", value: TIER_LABEL[design.tier] },
              ...(design.tier === "PREMIUM"
                ? [{ term: "Price", value: design.price !== null ? `${formatMoney(design.price, "INR")} once, before GST` : "None: priced on request" }]
                : []),
              { term: "Place in its category", value: String(design.sortOrder) },
            ]}
          />
        </Panel>

        <Panel
          title="Versions"
          description="Newest first. A draft is staff's alone until it is published; then it never changes, and the version before it is retired."
          actions={caps.manage ? <NewVersionButton designId={design.id} versions={versions.map((v) => ({ id: v.id, version: v.version, status: v.status }))} /> : undefined}
          padded={false}
        >
          {versions.length > 0 ? (
            <VersionTable designKey={design.key} designId={design.id} designName={design.name} rows={versions} manage={caps.manage} />
          ) : (
            <EmptyState
              icon={<Layers className="h-5 w-5" />}
              title="No versions yet."
              body="Add the first one by pasting its website as JSON, then publish it."
              action={caps.manage ? <NewVersionButton designId={design.id} versions={[]} /> : undefined}
            />
          )}
        </Panel>
      </div>
    </>
  );
}
