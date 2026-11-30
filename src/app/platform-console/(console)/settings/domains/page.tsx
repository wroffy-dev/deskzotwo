import type { Metadata } from "next";
import Link from "next/link";
import { Banner } from "@/components/console/kit/banner";
import { PageHeader } from "@/components/console/kit/page-header";
import { Panel } from "@/components/console/kit/panel";
import { StatusPill } from "@/components/console/kit/status";
import { PlatformDomains } from "@/components/console/settings/platform-domains";
import { PAGE_ROLES } from "@/lib/console-shared/nav";
import { OWNERS, hasRole } from "@/lib/console-shared/roles";
import { consoleStaff } from "@/lib/platform/console-page";
import { platformDomainsList } from "@/lib/platform/platform-domains-console";

export const metadata: Metadata = { title: "Domains" };

/**
 * Settings › Domains (owner, 30 Nov 2026): the domains the platform answers on — workspaces at
 * <name>.<domain>, the site and signup at www.<domain> — and which one is primary. Owners change it;
 * everybody with Settings reads it. See src/lib/platform/platform-domains-console.ts for the rules.
 */
export default async function ConsoleDomainsPage() {
  const staff = await consoleStaff(PAGE_ROLES.settings);
  const canEdit = hasRole(staff.role, OWNERS);
  const rows = await platformDomainsList();
  const primary = rows.find((r) => r.primary)?.domain ?? "";

  return (
    <>
      <PageHeader
        title="Domains"
        chips={canEdit ? undefined : <StatusPill tone="neutral">View only</StatusPill>}
        subtitle={`Workspaces live at <name>.${primary}; the site and signup at www.${primary}.`}
        actions={
          <Link href="/settings" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline">
            All settings
          </Link>
        }
      />
      <Banner tone="info" title="Moving to a new domain">
        Add it, set its two DNS records, and check it. Once it works, make it primary — the old one keeps answering, so nobody is cut off. Then
        remove the old one. The primary can&apos;t be removed.
      </Banner>
      <Panel title="Platform domains" description="Every domain here is served at once; links, mail and new workspaces use the primary.">
        <PlatformDomains rows={rows} canEdit={canEdit} />
      </Panel>
    </>
  );
}
