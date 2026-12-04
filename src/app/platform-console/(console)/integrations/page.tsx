import type { Metadata } from "next";
import { Plug, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { IntegrationsTable, OverridesTable, TroublesTable } from "@/components/console/integrations/integrations-panels";
import { Banner } from "@/components/console/kit/banner";
import { EmptyState } from "@/components/console/kit/empty-state";
import { PageHeader } from "@/components/console/kit/page-header";
import { Panel } from "@/components/console/kit/panel";
import { plural } from "@/lib/console-shared/format";
import { PAGE_ROLES } from "@/lib/console-shared/nav";
import { capsFor } from "@/lib/console-shared/roles";
import { consoleStaff } from "@/lib/platform/console-page";
import { integrationsBoard } from "@/lib/platform/integrations-console";

export const metadata: Metadata = { title: "Integrations" };

/**
 * Integrations (owner, 4 Dec 2026 — "console admin should have control over integration which to keep and which to turn
 * off … if any issue with one plugin it should have no effect on workspace"): every integration in the marketplace, and
 * the three things staff decide about each — whether it's on for anybody at all, which plans keep it, and which
 * workspaces have it given or taken away by hand — with the workspaces where it keeps failing.
 *
 * Every staff member reads it. Managers switch one off for everyone and change overrides (on Workspace 360 › Plan);
 * sellers choose the plans; those who enter workspaces "Try it now" on a paused one. The gate all of it feeds:
 * src/lib/integrations/switches.ts.
 */
export default async function ConsoleIntegrationsPage() {
  const staff = await consoleStaff(PAGE_ROLES.integrations);
  const caps = capsFor(staff.role);
  const board = await integrationsBoard();
  const c = board.counts;

  return (
    <>
      <PageHeader
        title="Integrations"
        subtitle={`${plural(c.live, "integration")} built${c.soon ? ` · ${c.soon} coming` : ""} · ${c.withdrawn} off for everyone · ${plural(c.paused, "pause")} now`}
      />

      <div className="space-y-6">
        {!board.migrated && (
          <Banner tone="warning" title="The control plane hasn't had this release's migration yet.">
            Run the control plane&apos;s migrations. Until then every integration is on wherever its plan&apos;s module is, as before, and nothing here can be changed.
          </Banner>
        )}

        <Banner tone="info" icon={<ShieldCheck className="h-4 w-4" />} title="An integration works for a workspace only when all four agree.">
          Deskzo hasn&apos;t switched it off for everyone · its plans keep it, or staff gave it by hand · its company hasn&apos;t switched it off in Settings ›
          Integrations · it isn&apos;t paused. One that fails five times in a row in a workspace pauses there for fifteen minutes, then longer each time, up to six
          hours — and is listed below. An integration that&apos;s off loads none of its code; one that fails or hangs never holds up the rest of the workspace.
        </Banner>

        {board.troubles.length > 0 && (
          <Panel title="Failing in workspaces" description="Each workspace's own count of failures in a row, and its pause. One success clears it; “Try it now” clears it at once." padded={false}>
            <TroublesTable rows={board.troubles} canRetry={caps.enter} />
          </Panel>
        )}

        <Panel title="Catalogue" description="The marketplace every workspace sees in Settings › Integrations." padded={false}>
          {board.rows.length > 0 ? (
            <IntegrationsTable rows={board.rows} plans={board.plans} manage={caps.manage && board.migrated} sell={caps.sell && board.migrated} />
          ) : (
            <EmptyState icon={<Plug className="h-5 w-5" />} title="No integrations yet." body="The catalogue is src/lib/integrations/catalogue.ts." />
          )}
        </Panel>

        <Panel title="Workspace overrides" description="Integrations given to a workspace, or taken from it, whatever its plans say. Add one from the workspace's Plan tab." padded={false}>
          {board.overrides.length > 0 ? (
            <OverridesTable rows={board.overrides.map((o) => ({ ...o, name: o.integrationName }))} manage={caps.manage} />
          ) : (
            <EmptyState icon={<SlidersHorizontal className="h-5 w-5" />} title="No overrides" body="Every workspace's integrations are exactly what its plans say." />
          )}
        </Panel>
      </div>
    </>
  );
}
