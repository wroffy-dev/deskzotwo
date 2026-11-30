"use client";

import { useState } from "react";
import { Globe, Plus } from "lucide-react";
import { consoleAddPlatformDomain, consoleCheckPlatformDomain, consoleMakePlatformDomainPrimary, consoleRemovePlatformDomain } from "@/actions/platform/console-platform-domains";
import { ActionButton } from "@/components/console/kit/action-button";
import { StatusPill } from "@/components/console/kit/status";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { RelativeTime } from "@/components/console/kit/relative-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Settings › Domains: the platform's domains (src/lib/platform/platform-domains-console.ts). Each row says
 * whether its last check found it working, the DNS records it needs, and what an owner may do with it:
 * check it, make it primary once working, take it off unless it is the primary.
 */

export type PlatformDomainItem = {
  domain: string;
  primary: boolean;
  addedAt: string;
  checkedAt: string | null;
  working: boolean;
  checkNote: string | null;
  records: { name: string; type: "A"; note: string }[];
};

export function PlatformDomains({ rows, canEdit }: { rows: PlatformDomainItem[]; canEdit: boolean }) {
  return (
    <div className="space-y-4">
      {canEdit && <AddDomain />}
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.domain} className="rounded-xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Globe className="h-4 w-4 text-muted" aria-hidden />
              <span className="font-mono text-sm font-medium text-text">{row.domain}</span>
              {row.primary && <StatusPill tone="brand">Primary</StatusPill>}
              {row.checkedAt ? (
                row.working ? (
                  <StatusPill tone="success">Working</StatusPill>
                ) : (
                  <StatusPill tone="warning">Not working yet</StatusPill>
                )
              ) : (
                <StatusPill tone="neutral">Not checked</StatusPill>
              )}
              {canEdit && (
                <div className="ml-auto flex flex-wrap gap-2">
                  <ActionButton label="Check now" action={() => consoleCheckPlatformDomain(row.domain)} success={`Checked ${row.domain}.`} />
                  {!row.primary && (
                    <ActionButton
                      label="Make primary"
                      variant="primary"
                      disabledReason={row.working ? undefined : "Check it first: only a working domain can be primary."}
                      action={() => consoleMakePlatformDomainPrimary(row.domain)}
                      success={`${row.domain} is the primary now.`}
                      confirm={{
                        title: `Make ${row.domain} primary`,
                        body: "New workspace addresses, links in mail, the site and signup use it from now on. The old primary keeps answering until you take it off, so nobody is cut off.",
                        confirmLabel: "Make primary",
                      }}
                    />
                  )}
                  {!row.primary && (
                    <ActionButton
                      label="Remove"
                      variant="danger"
                      action={() => consoleRemovePlatformDomain(row.domain)}
                      success={`${row.domain} is off the list.`}
                      confirm={{
                        title: `Remove ${row.domain}`,
                        body: `Every address under ${row.domain} stops answering within a minute — workspaces stay at their addresses under the primary.`,
                        confirmLabel: "Remove",
                        tone: "danger",
                        typed: row.domain,
                      }}
                    />
                  )}
                </div>
              )}
            </div>
            {row.checkNote && <p className="mt-2 text-[13px] text-muted">{row.checkNote}</p>}
            <p className="mt-1 text-xs text-subtle">
              Added <RelativeTime at={new Date(row.addedAt)} />
              {row.checkedAt && (
                <>
                  {" · checked "}
                  <RelativeTime at={new Date(row.checkedAt)} />
                </>
              )}
            </p>
            <div className="mt-3 rounded-lg bg-surface-sunken px-3 py-2 text-xs">
              <div className="mb-1 font-medium text-text">DNS records — both pointing at this server&apos;s public IP</div>
              <ul className="space-y-0.5 font-mono text-muted">
                {row.records.map((r) => (
                  <li key={r.name}>
                    {r.type} {r.name} <span className="font-sans text-subtle">— {r.note}</span>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AddDomain() {
  const [domain, setDomain] = useState("");
  const action = useConsoleAction<unknown>();
  return (
    <form
      className="flex flex-wrap items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        action.run(() => consoleAddPlatformDomain(domain), { success: "Added. Set its two DNS records, then check it.", onDone: () => setDomain("") });
      }}
    >
      <div className="min-w-[16rem] flex-1">
        <Input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="deskzo.com" aria-label="New domain" autoCapitalize="none" spellCheck={false} />
        {action.error && <p className="mt-1 text-xs text-danger">{action.error}</p>}
      </div>
      <Button type="submit" size="sm" disabled={!domain.trim() || action.pending}>
        <Plus className="h-4 w-4" aria-hidden /> Add domain
      </Button>
    </form>
  );
}
