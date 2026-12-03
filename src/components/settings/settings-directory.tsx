"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { settingsForKeys } from "@/lib/settings/catalogue";
import { firstMatch, searchSettings } from "@/lib/settings/search";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * All settings, as cards under their sections — with a search that narrows them as you type (owner,
 * 16 Oct 2026; src/lib/settings/search.ts). Enter opens the first match. Given the keys the viewer may
 * open; the entries themselves are rebuilt here, as an icon can't cross from a server component.
 */
export function SettingsDirectory({ visibleKeys }: { visibleKeys: string[] }) {
  const router = useRouter();
  const [term, setTerm] = useState("");
  const sections = searchSettings(settingsForKeys(visibleKeys), term);
  // On a phone (owner, 29 Nov 2026: 9,311 px of settings), each group folds to one line with its count; a search opens them all.
  const [opened, setOpened] = useState<string[]>([]);
  const searching = term.trim().length > 0;
  const toggle = (key: string) => setOpened((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));

  return (
    <div className="space-y-8 max-md:space-y-2">
      {/* On a phone the search stays in reach under the top bar. */}
      <div className="relative max-w-md max-md:sticky max-md:top-14 max-md:z-10 max-md:-mx-4 max-md:max-w-none max-md:bg-bg max-md:px-4 max-md:py-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle max-md:left-7" aria-hidden />
        <input
          type="search"
          value={term}
          autoFocus
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setTerm("");
            if (e.key === "Enter") {
              const first = firstMatch(sections);
              if (first && term.trim()) router.push(first.href);
            }
          }}
          placeholder="Search settings — mail, GST, roles, branding…"
          aria-label="Search settings"
          className="h-10 w-full rounded-base border border-line bg-surface pl-9 pr-9 text-sm text-text placeholder:text-subtle focus:border-brand focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {term && (
          <button
            type="button"
            onClick={() => setTerm("")}
            className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-subtle hover:text-text max-md:right-6"
            aria-label="Clear the search"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {sections.length === 0 && <p className="text-sm text-muted">No setting matches &ldquo;{term.trim()}&rdquo;.</p>}

      {sections.map((section) => (
        <section key={section.key} className="max-md:pt-3">
          <div className="mb-3 max-md:mb-2">
            <h2 className="text-base font-semibold text-text max-md:text-sm">{section.label}</h2>
            <p className="mt-0.5 text-sm text-muted max-md:hidden">{section.description}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 max-md:gap-2">
            {section.groups.map((group) => {
              const key = `${section.key}:${group.key}`;
              const open = searching || opened.includes(key);
              return (
              <Card key={group.key} className="p-4 max-md:p-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-subtle max-md:hidden">{group.label}</p>
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  aria-expanded={open}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium text-text md:hidden"
                >
                  <span>
                    {group.label} <span className="font-normal text-subtle">· {group.items.length}</span>
                  </span>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 text-subtle transition-transform", open && "rotate-180")} aria-hidden />
                </button>
                <ul className={cn("mt-3 space-y-3 max-md:mt-0 max-md:space-y-0 max-md:divide-y max-md:divide-line max-md:border-t max-md:border-line max-md:px-4", !open && "max-md:hidden")}>
                  {group.items.map((item) => (
                    <li key={item.key}>
                      <Link href={item.href} className="group flex gap-2.5 max-md:items-center max-md:py-2.5">
                        <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-brand max-md:mt-0" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 text-sm font-medium text-text group-hover:text-brand">
                            {item.label}
                            {/* Says that following it leaves Settings, before you follow it. */}
                            {item.external && <ArrowUpRight className="h-3 w-3 text-subtle" />}
                          </span>
                          {/* On a phone a setting is one line; the search still reads the descriptions. */}
                          <span className="mt-0.5 block text-xs leading-relaxed text-muted max-md:hidden">{item.description}</span>
                        </span>
                        <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-subtle md:hidden" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
