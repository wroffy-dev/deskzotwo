"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveSiteFeatures } from "@/actions/site-admin";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import type { FeatureGroup, FeatureRow } from "@/lib/sites/studio/features";

/**
 * Website › Features (owner, 6 Dec 2026): each feature with whether the website uses it, and where, so what to keep
 * is easy to decide. Filters for in use, not used and switched off; "Switch off everything not used" for a quick
 * tidy-up. Saved together. Switching off something in use says that it stays where it is.
 */

type Filter = "all" | "used" | "unused" | "off";

const GROUP_ORDER: FeatureGroup[] = ["Site-wide", "Section effects", "Intro", "Basic", "More", "Shop", "Clinic", "Bakery", "Story", "Help", "Action", "Your modules"];
const GROUP_TITLE: Partial<Record<FeatureGroup, string>> = {
  "Site-wide": "Site-wide",
  "Section effects": "Section effects",
  Intro: "Sections: page openings",
  Basic: "Sections: basic elements",
  More: "Sections: more elements",
  Shop: "Sections: shop",
  Clinic: "Sections: clinic",
  Bakery: "Sections: bakery and café",
  Story: "Sections: your story",
  Help: "Sections: help",
  Action: "Sections: calls to action",
  "Your modules": "Sections: from your Deskzo modules",
};

const listed = (names: string[]) => (names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`);

export function SiteFeatures({ siteKey, rows, editorHref }: { siteKey: string; rows: FeatureRow[]; editorHref: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const saved = rows.filter((r) => r.off).map((r) => r.key);
  const [off, setOff] = useState<string[]>(saved);
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  const isOff = (k: string) => off.includes(k);
  const changed = off.length !== saved.length || off.some((k) => !saved.includes(k));

  const used = rows.filter((r) => r.usedOn.length > 0);
  const unusedOn = rows.filter((r) => r.usedOn.length === 0 && !isOff(r.key));
  const counts = { all: rows.length, used: used.length, unused: rows.length - used.length, off: off.length };
  const shown = rows.filter((r) => (filter === "used" ? r.usedOn.length > 0 : filter === "unused" ? r.usedOn.length === 0 : filter === "off" ? isOff(r.key) : true));

  const toggle = (k: string, on: boolean) => setOff((now) => (on ? now.filter((x) => x !== k) : [...now, k]));
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveSiteFeatures(siteKey, off);
      if (!r.ok) return setError(r.error);
      toast.success("Features saved. The editor offers what is switched on.");
      router.refresh();
    });

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All"],
              ["used", "In use"],
              ["unused", "Not used"],
              ["off", "Switched off"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filter === value}
              onClick={() => setFilter(value)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm ${filter === value ? "border-brand bg-brand/10 font-semibold text-text" : "border-line-strong text-muted hover:bg-surface-sunken hover:text-text"}`}
            >
              {label} <span className="tabular-nums text-xs text-subtle">{counts[value]}</span>
            </button>
          ))}
        </div>
        <Button variant="secondary" disabled={pending || unusedOn.length === 0} onClick={() => setOff((now) => [...new Set([...now, ...unusedOn.map((r) => r.key)])])}>
          Switch off everything not used{unusedOn.length > 0 ? ` (${unusedOn.length})` : ""}
        </Button>
      </div>

      {GROUP_ORDER.map((g) => {
        const list = shown.filter((r) => r.group === g);
        if (list.length === 0) return null;
        return (
          <section key={g} aria-labelledby={`features-${g}`} className="overflow-hidden rounded-xl border border-line bg-surface">
            <h2 id={`features-${g}`} className="border-b border-line bg-surface-sunken px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted">
              {GROUP_TITLE[g] ?? g}
            </h2>
            <ul className="divide-y divide-line">
              {list.map((r) => {
                const on = !isOff(r.key);
                const inUse = r.usedOn.length > 0;
                const id = `feature-${r.key}`;
                return (
                  <li key={r.key} className={`flex items-start gap-4 px-4 py-3 ${on ? "" : "bg-surface-sunken/50"}`}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span id={`${id}-label`} className={`text-sm font-medium ${on ? "text-text" : "text-muted"}`}>
                          {r.label}
                        </span>
                        {inUse ? (
                          <span className="inline-flex items-center rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success" title={r.usedOn.join(", ")}>
                            In use · {listed(r.usedOn)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-surface-sunken px-2 py-0.5 text-xs text-muted">Not used</span>
                        )}
                      </div>
                      <p id={`${id}-help`} className="text-xs text-muted">
                        {r.description}
                      </p>
                      {!on && inUse && <p className="text-xs text-warning">Switched off, but it stays on {r.usedOn.includes("Whole site") ? "the website" : listed(r.usedOn)} until you take it away in the editor.</p>}
                    </div>
                    <Switch checked={on} disabled={pending} onChange={(v) => toggle(r.key, v)} aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`} />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {shown.length === 0 && <p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">Nothing here.</p>}

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-line bg-bg/95 px-1 py-3 backdrop-blur">
        <Button disabled={pending || !changed} onClick={save}>
          {pending ? "Saving…" : "Save features"}
        </Button>
        {changed && (
          <Button variant="ghost" disabled={pending} onClick={() => setOff(saved)}>
            Undo changes
          </Button>
        )}
        <span className="text-sm text-muted">
          {off.length === 0 ? "Everything is switched on." : `${off.length} switched off.`}{" "}
          <a href={editorHref} className="font-medium text-brand hover:underline">
            Open the editor
          </a>
        </span>
        {error && (
          <p role="alert" className="w-full text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
