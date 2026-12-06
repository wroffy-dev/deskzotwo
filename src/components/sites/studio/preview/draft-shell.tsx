"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import type { Device } from "@/lib/sites/studio/schema";
import { DeviceStage, DeviceSwitch } from "@/components/sites/studio/preview/shell";

/**
 * The owner's private preview of the draft (/site/preview): the site as saved, at a desktop's, tablet's or phone's
 * width, under a bar that says it is private and not published. Only people who can open the editor see it.
 */

const KEY = "deskzo-preview-device";

export function DraftPreviewShell({ name, live, editorHref = "/site/editor", children }: { name: string; live: number | null; editorHref?: string; children: ReactNode }) {
  const [device, setDevice] = useState<Device>("desktop");
  useEffect(() => {
    const saved = window.sessionStorage.getItem(KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the screen chosen earlier in this tab, readable only in the browser
    if (saved === "tablet" || saved === "mobile" || saved === "desktop") setDevice(saved);
  }, []);
  function choose(d: Device) {
    setDevice(d);
    try {
      window.sessionStorage.setItem(KEY, d);
    } catch {
      /* storage blocked: the choice lasts for this page */
    }
  }
  return (
    <div className="fixed inset-0 flex flex-col bg-neutral-200 text-text">
      <header className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-3 py-2 sm:px-4">
        <a href={editorHref} className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus)]">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Back to the editor</span>
          <span className="sr-only sm:hidden">Back to the editor</span>
        </a>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
            <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" /> {name}: private preview of your draft
          </p>
          <p className="hidden truncate text-xs text-muted sm:block">Only your team can see this. {live ? `Visitors see published version ${live} until you publish again.` : "Nothing is published yet."} The bag, checkout and bookings here are demos.</p>
        </div>
        <DeviceSwitch device={device} onChange={choose} className="hidden md:inline-flex" />
      </header>
      <div className="min-h-0 flex-1">
        <DeviceStage device={device} label={`${name}, draft preview`}>
          {children}
        </DeviceStage>
      </div>
    </div>
  );
}
