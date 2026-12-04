"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { revokeApiHook, type ApiHookRow } from "@/actions/api-hooks";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { useClock } from "@/components/time/clock-provider";
import { confirmAction } from "@/components/ui/confirm";

/**
 * Settings › Developers & API › Webhook subscriptions (owner, 4 Dec 2026 — src/actions/api-hooks.ts): Zapier's instant
 * triggers and any other app's REST hooks, each with the event, where it posts, the key that made it, its last post and
 * the week's, and Revoke. Made by the apps themselves with an API key — nothing to add here.
 */
export function ApiHooksCard({ hooks, everyone, switchedOn }: { hooks: ApiHookRow[]; everyone: boolean; switchedOn: boolean }) {
  const router = useRouter();
  const clock = useClock();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function revoke(h: ApiHookRow) {
    if (!(await confirmAction(`Revoke the ${h.eventLabel.toLowerCase()} subscription to ${h.host}? Nothing more is posted to it. A Zap subscribes again when it's next turned on.`))) return;
    start(async () => {
      const r = await revokeApiHook(h.id);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  }

  const active = hooks.filter((h) => h.status === "active").length;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 text-sm font-medium text-text">
        <span>{everyone ? "Webhook subscriptions in this workspace" : "Your webhook subscriptions"}</span>
        {!switchedOn ? <Badge tone="amber">Zapier switched off</Badge> : active ? <Badge tone="green">{active} active</Badge> : null}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted">
          Zapier&apos;s instant triggers, and any app that subscribes with an API key, are told the moment something happens — a new lead, a lead won, a new contact, company or ticket, an invoice
          paid. Each post is only what the key&apos;s person can see.
          {!switchedOn && " Zapier is switched off in Settings › Integrations, so nothing is being posted and no new subscriptions are taken."}
        </p>
        {error && <p className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}
        {hooks.length === 0 ? (
          <p className="text-muted">None yet. Turn on a Zap with a Deskzo trigger, or POST to /api/v1/hooks with a key, and it shows here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-2 pr-4">Event</th>
                  <th className="py-2 pr-4">Posts to</th>
                  <th className="py-2 pr-4">Key</th>
                  <th className="py-2 pr-4">Last post</th>
                  <th className="py-2 pr-4">Last 7 days</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {hooks.map((h) => (
                  <tr key={h.id} className="border-b border-line align-top last:border-0">
                    <td className="py-2 pr-4">
                      <div className="font-medium text-text">{h.eventLabel}</div>
                      <div className="font-mono text-xs text-subtle">{h.event}</div>
                    </td>
                    <td className="py-2 pr-4">
                      <div className="flex items-center gap-1.5 text-text">
                        {h.source === "zapier" ? "Zapier" : h.host}
                        {h.status === "active" ? <Badge tone="green">Active</Badge> : <Badge tone="red">Stopped</Badge>}
                      </div>
                      <div className="break-all font-mono text-xs text-subtle">{h.address}</div>
                      {h.disabledReason && <div className="mt-1 max-w-xs text-xs text-danger">{h.disabledReason}</div>}
                    </td>
                    <td className="py-2 pr-4 text-muted">
                      <div>{h.key.name}</div>
                      <div className="text-xs text-subtle">{everyone && !h.mine ? `Acts as ${h.owner.name}` : "Acts as you"}</div>
                    </td>
                    <td className="py-2 pr-4 text-muted">
                      {h.last ? (
                        <>
                          <div>{clock.dateTimeShort(new Date(h.last.at))}</div>
                          <div className={`text-xs ${h.last.ok ? "text-success" : "text-danger"}`}>{h.last.ok ? `Delivered${h.last.status ? ` (${h.last.status})` : ""}` : `Failed${h.last.status ? ` (${h.last.status})` : ""}`}</div>
                          {!h.last.ok && h.last.error && <div className="max-w-xs truncate text-xs text-subtle" title={h.last.error}>{h.last.error}</div>}
                        </>
                      ) : (
                        "Nothing yet"
                      )}
                    </td>
                    <td className="py-2 pr-4 text-muted">
                      {h.week.sent} delivered{h.week.failed ? `, ${h.week.failed} failed` : ""}
                      {h.week.waiting ? `, ${h.week.waiting} waiting` : ""}
                    </td>
                    <td className="py-2 text-right">
                      <Button type="button" variant="ghost" size="sm" onClick={() => revoke(h)} disabled={pending}>
                        {h.status === "active" ? "Revoke" : "Remove"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
