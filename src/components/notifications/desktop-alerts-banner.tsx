"use client";

import Link from "next/link";
import { BellOff, X } from "lucide-react";
import { turnOnDesktopAlerts, useDesktopBanner } from "@/components/notifications/desktop-alerts";
import { cn } from "@/lib/utils";

/**
 * "Desktop notifications are off — Turn on" (owner, 2 Dec 2026, from WhatsApp's): at the top of the chat list and in
 * the bell's panel, while this browser doesn't show them — or says how to allow them, where they were blocked. Closing
 * it keeps it away for a week here.
 */
export function DesktopAlertsBanner({ className }: { className?: string }) {
  const { show, state, close } = useDesktopBanner();
  const blocked = state === "blocked";
  if (!show) return null;
  return (
    <div role="region" aria-label="Desktop notifications" className={cn("flex gap-3 rounded-card bg-brand-subtle px-3 py-2.5 text-brand", className)}>
      <BellOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text">{blocked ? "Desktop notifications are blocked" : "Desktop notifications are off"}</p>
        <p className="mt-0.5 text-xs text-muted">
          {blocked
            ? "This browser was told not to show Deskzo's. To get them, allow notifications in the site settings — the icon beside the address."
            : "Get messages, tasks, leads and approvals while Deskzo is behind other windows."}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
          {!blocked && (
            <button type="button" onClick={() => void turnOnDesktopAlerts()} className="text-brand hover:underline">
              Turn on
            </button>
          )}
          <Link href="/notifications?view=preferences#desktop" className="text-muted hover:text-text hover:underline">
            Choose which
          </Link>
        </div>
      </div>
      <button type="button" onClick={close} aria-label="Not now" title="Not now" className="-mr-1 -mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-base text-muted hover:bg-surface hover:text-text">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
