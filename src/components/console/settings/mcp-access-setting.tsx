"use client";

import { useId } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { consoleSetMcpDefault, consoleSetWorkspaceMcp } from "@/actions/platform/console-mcp";
import { StatusPill } from "@/components/console/kit/status";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { ChangedBy, SettingSwitch, type SettingChange } from "@/components/console/settings/signup-settings";
import { ActionNoticeRegion } from "@/components/ui/action-notice";
import type { McpAccessView } from "@/lib/platform/mcp-access-console";

/**
 * Settings › MCP server (owner, 4 Dec 2026; src/lib/platform/mcp-access.ts): whether workspaces may let AI
 * assistants in at `/api/mcp`, by default — and the workspaces with their own word, each of which can be sent back
 * to the default here. One workspace is switched on or off from its page › Plan. `canDefault`: owners; `canEach`:
 * owners and admins.
 */

const ON = "Workspaces without their own setting can connect AI assistants (Claude, ChatGPT, Cursor…) with an API key, at their address with /api/mcp after it.";
const OFF = "Workspaces without their own setting can't — /api/mcp refuses them. Switch one on from its page › Plan.";

export function McpAccessSetting({ view, change, canDefault, canEach }: { view: McpAccessView; change: SettingChange | null; canDefault: boolean; canEach: boolean }) {
  const id = useId();
  const action = useConsoleAction<unknown>();
  const labelId = `${id}-label`;
  const helpId = `${id}-help`;

  function setDefault(next: boolean) {
    if (action.pending) return;
    action.run(() => consoleSetMcpDefault(next), { success: next ? "The MCP server is on by default." : "The MCP server is off by default." });
  }

  function backToDefault(workspace: string, name: string) {
    if (action.pending) return;
    action.run(() => consoleSetWorkspaceMcp({ workspace, on: null }), { success: `${name} follows the default again.` });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <span id={labelId} className="text-sm font-medium text-text">
            On by default for every workspace
          </span>
          <p id={helpId} className="mt-0.5 text-xs text-muted">
            {view.default ? ON : OFF}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          {action.pending && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin text-subtle" />}
          {canDefault ? (
            <SettingSwitch checked={view.default} onChange={setDefault} labelledBy={labelId} describedBy={helpId} disabled={action.pending} />
          ) : (
            <StatusPill tone={view.default ? "success" : "neutral"}>{view.default ? "On" : "Off"}</StatusPill>
          )}
        </div>
      </div>

      <div className="border-t border-line pt-4">
        <p className="text-sm font-medium text-text">Workspaces with their own setting</p>
        {view.workspaces.length === 0 ? (
          <p className="mt-1 text-xs text-muted">None — every workspace follows the default.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line rounded-base border border-line">
            {view.workspaces.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Link href={`/workspaces/${encodeURIComponent(w.slug)}?tab=plan`} className="truncate text-sm font-medium text-text hover:underline">
                    {w.name}
                  </Link>
                  <StatusPill tone={w.on ? "success" : "neutral"}>{w.on ? "On" : "Off"}</StatusPill>
                </span>
                {canEach && (
                  <button
                    type="button"
                    onClick={() => backToDefault(w.id, w.name)}
                    disabled={action.pending}
                    className="inline-flex h-7 items-center rounded-base border border-line-strong bg-surface px-2.5 text-xs font-medium text-text hover:bg-surface-sunken disabled:opacity-60"
                  >
                    Use the default
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <ChangedBy change={change} never="Never changed — off by default" className="border-t border-line pt-3" />
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} className="empty:hidden" />
    </div>
  );
}
