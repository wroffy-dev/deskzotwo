"use client";

import { useId } from "react";
import { LoaderCircle } from "lucide-react";
import { consoleSetWorkspaceMcp } from "@/actions/platform/console-mcp";
import { Panel } from "@/components/console/kit/panel";
import { StatusPill } from "@/components/console/kit/status";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { ActionNoticeRegion } from "@/components/ui/action-notice";
import type { WorkspaceMcpAccess } from "@/lib/platform/mcp-access-console";
import { cn } from "@/lib/utils";

/**
 * Workspace 360 › Plan › MCP server (owner, 4 Dec 2026; src/lib/platform/mcp-access.ts): whether this workspace may
 * let AI assistants in at its address's /api/mcp — the platform's default (Settings › MCP server), or on or off for
 * it alone. Owners and admins change it (`canChange`); everybody else reads it.
 */

type Choice = "default" | "on" | "off";

export function McpAccessPanel({ tenantId, name, access, canChange }: { tenantId: string; name: string; access: WorkspaceMcpAccess; canChange: boolean }) {
  const id = useId();
  const action = useConsoleAction<unknown>();
  const current: Choice = access.own === null ? "default" : access.own ? "on" : "off";
  const choices: { key: Choice; label: string }[] = [
    { key: "default", label: `Default (${access.default ? "on" : "off"})` },
    { key: "on", label: "On" },
    { key: "off", label: "Off" },
  ];

  function choose(next: Choice) {
    if (action.pending || next === current) return;
    const on = next === "default" ? null : next === "on";
    action.run(() => consoleSetWorkspaceMcp({ workspace: tenantId, on }), {
      success: next === "default" ? `${name} follows the default again.` : next === "on" ? `${name} may use the MCP server.` : `${name} may no longer use the MCP server.`,
    });
  }

  return (
    <Panel
      title="MCP server"
      description="AI assistants — Claude, ChatGPT, Cursor — working in this workspace's records with an API key, as the key's person, at its address with /api/mcp after it."
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm text-text">
          <StatusPill tone={access.on ? "success" : "neutral"}>{access.on ? "On" : "Off"}</StatusPill>
          <span className="text-muted">{access.own === null ? "Follows the platform's default." : "Set for this workspace."}</span>
        </span>
        {canChange && (
          <div className="flex items-center gap-2">
            {action.pending && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin text-subtle" />}
            <div role="radiogroup" aria-labelledby={`${id}-label`} className="inline-flex overflow-hidden rounded-base border border-line-strong">
              <span id={`${id}-label`} className="sr-only">
                MCP server for this workspace
              </span>
              {choices.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={current === c.key}
                  disabled={action.pending}
                  onClick={() => choose(c.key)}
                  className={cn(
                    "h-8 border-l border-line-strong px-3 text-[13px] font-medium first:border-l-0 disabled:opacity-60",
                    current === c.key ? "bg-brand text-brand-contrast" : "bg-surface text-text hover:bg-surface-sunken",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} className="mt-3 empty:hidden" />
    </Panel>
  );
}
