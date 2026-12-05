"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Monitor, Smartphone, Tablet } from "lucide-react";
import type { Device } from "@/lib/sites/studio/schema";

/**
 * The frame a version-2 website is previewed in: a Deskzo bar on top (back, the design's name, desktop / tablet /
 * phone, and the two ways on — build, or configure and buy) and the site below at the chosen width. It covers the
 * whole window, like a website builder's preview, and the site scrolls inside it.
 *
 * The site's box is the width that matters: the site reads its own width (container queries), so the phone frame
 * shows the phone layout on a wide screen. The frame is a containing block for the site's overlays (the bag, the
 * phone menu), so they open inside the frame and not across the window. The chosen screen is remembered for the
 * tab, so it stays as the visitor moves between the site's pages.
 */

const KEY = "deskzo-preview-device";
const WIDTH: Record<Device, string> = { desktop: "100%", tablet: "834px", mobile: "390px" };
const ICONS = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;
const NAMES: Record<Device, string> = { desktop: "Desktop", tablet: "Tablet", mobile: "Phone" };

export function DeviceSwitch({ device, onChange, className = "" }: { device: Device; onChange: (d: Device) => void; className?: string }) {
  return (
    <div role="group" aria-label="Screen size" className={`inline-flex rounded-lg border border-line bg-surface-sunken p-0.5 ${className}`}>
      {(["desktop", "tablet", "mobile"] as const).map((d) => {
        const Icon = ICONS[d];
        return (
          <button
            key={d}
            type="button"
            aria-pressed={device === d}
            onClick={() => onChange(d)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] ${device === d ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text"}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">{NAMES[d]}</span>
            <span className="sr-only lg:hidden">{NAMES[d]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The site at a screen's width, in a box its overlays stay inside. */
export function DeviceStage({ device, children, label }: { device: Device; children: ReactNode; label: string }) {
  const framed = device !== "desktop";
  return (
    <div className={`flex h-full min-h-0 justify-center ${framed ? "overflow-auto px-4 py-6" : ""}`}>
      <div
        className={`relative h-full max-w-full shrink-0 overflow-hidden bg-white [transform:translateZ(0)] ${framed ? "rounded-[2rem] border-[10px] border-neutral-900 shadow-2xl" : ""} ${device === "mobile" ? "max-h-[860px]" : ""}`}
        style={{ width: WIDTH[device] }}
      >
        <div className={`h-full overflow-y-auto overscroll-contain ${framed ? "[scrollbar-width:none]" : ""}`} role="region" aria-label={label} tabIndex={-1}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function PreviewShell({ name, category, version, tier, backHref, buildHref, configureHref, children }: { name: string; category: string; version: number; tier: "FREE" | "PREMIUM"; backHref: string; buildHref: string; configureHref: string; children: ReactNode }) {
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
    <div className="fixed inset-0 z-[80] flex flex-col bg-neutral-200 text-text">
      <header className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-3 py-2 sm:px-4">
        <a href={backHref} className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus)]">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Design details</span>
          <span className="sr-only sm:hidden">Design details</span>
        </a>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">
            {name} <span className="font-normal text-muted">· {category}</span>
          </p>
          <p className="hidden truncate text-xs text-muted sm:block">
            {tier === "PREMIUM" ? "Premium design" : "Free design"} · version {version} · sample business and content · the bag, checkout and bookings are demos
          </p>
        </div>
        <DeviceSwitch device={device} onChange={choose} className="hidden md:inline-flex" />
        <div className="flex items-center gap-2">
          <a href={configureHref} className="hidden min-h-10 items-center rounded-lg border border-line px-3 text-sm font-medium hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus)] lg:inline-flex">
            Configure and buy
          </a>
          <a href={buildHref} className="inline-flex min-h-10 items-center rounded-lg bg-brand px-3 text-sm font-semibold text-brand-contrast hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] sm:px-4">
            <span className="sm:hidden">Build this</span>
            <span className="hidden sm:inline">Build a website like this</span>
          </a>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <DeviceStage device={device} label={`${name}, ${NAMES[device].toLowerCase()} preview`}>
          {children}
        </DeviceStage>
      </div>
    </div>
  );
}
