"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search, Settings2 } from "lucide-react";
import {
  retryIntegration,
  setIntegrationEnabled,
  type IntegrationCard,
  type IntegrationState,
} from "@/actions/integrations";
import {
  INTEGRATION_CATEGORIES,
  type IntegrationCategoryKey,
} from "@/lib/integrations/catalogue";
import { Badge, Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { confirmAction } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/**
 * Settings › Integrations: every outside service Deskzo connects to, as cards — a category rail on the left with its
 * counts, a search above, and on each card what it does, whether it is in use here, its switch, and the way to its own
 * settings (src/lib/integrations/catalogue.ts).
 */

type Filter = "all" | "in-use" | IntegrationCategoryKey;

const STATE_BADGE: Record<
  IntegrationState,
  { label: string; tone: "green" | "default" | "amber" | "brand" | "blue" }
> = {
  connected: { label: "Connected", tone: "green" },
  ready: { label: "Not set up", tone: "blue" },
  paused: { label: "Paused", tone: "amber" },
  off: { label: "Switched off", tone: "default" },
  withdrawn: { label: "Off for now", tone: "default" },
  "not-in-plan": { label: "Not in your plan", tone: "amber" },
  soon: { label: "Coming soon", tone: "brand" },
};

const TILE: Record<number, string> = {
  1: "bg-chart-1",
  2: "bg-chart-2",
  3: "bg-chart-3",
  4: "bg-chart-4",
  5: "bg-chart-5",
  6: "bg-chart-6",
};

export function IntegrationsMarketplace({
  cards,
}: {
  cards: IntegrationCard[];
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const byCategory = new Map<string, number>();
    for (const c of cards)
      byCategory.set(c.category, (byCategory.get(c.category) ?? 0) + 1);
    return {
      all: cards.length,
      inUse: cards.filter((c) => c.state === "connected" || c.state === "paused").length,
      byCategory,
    };
  }, [cards]);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return cards.filter((c) => {
      if (filter === "in-use" && c.state !== "connected" && c.state !== "paused") return false;
      if (filter !== "all" && filter !== "in-use" && c.category !== filter)
        return false;
      if (!words.length) return true;
      const haystack = [
        c.name,
        c.summary,
        ...c.keywords,
        INTEGRATION_CATEGORIES.find((k) => k.key === c.category)?.label ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }, [cards, filter, query]);

  const rail: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "All integrations", count: counts.all },
    { key: "in-use", label: "In use here", count: counts.inUse },
  ];
  const categories = INTEGRATION_CATEGORIES.filter((c) =>
    counts.byCategory.has(c.key),
  ).map((c) => ({
    key: c.key as Filter,
    label: c.label,
    count: counts.byCategory.get(c.key) ?? 0,
  }));

  return (
    // Container queries, not the window's width: beside the app's sidebar and the settings menu, a wide window can still
    // leave the cards little room — the rail and the columns follow the room they actually have.
    <div className="@container">
      <div className="flex flex-col gap-6 @3xl:flex-row">
        <nav aria-label="Integration categories" className="shrink-0 @3xl:w-56">
          <RailGroup items={rail} filter={filter} onPick={setFilter} />
          <p className="mt-5 mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-subtle uppercase">
            Categories
          </p>
          <RailGroup items={categories} filter={filter} onPick={setFilter} />
        </nav>

        <div className="@container/cards min-w-0 flex-1">
          <div className="relative max-w-md">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search integrations — calling, IndiaMART, SMS…"
              aria-label="Search integrations"
              className="pl-9"
            />
          </div>

          {shown.length === 0 ? (
            <p className="mt-10 text-center text-sm text-muted">
              No integration matches that. Try another word, or pick All
              integrations.
            </p>
          ) : (
            <ul className="mt-4 grid grid-cols-1 gap-4 @xl/cards:grid-cols-2 @5xl/cards:grid-cols-3">
              {shown.map((c) => (
                <li key={c.key}>
                  <IntegrationTile card={c} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function RailGroup({
  items,
  filter,
  onPick,
}: {
  items: { key: Filter; label: string; count: number }[];
  filter: Filter;
  onPick: (f: Filter) => void;
}) {
  return (
    <ul className="flex flex-wrap gap-1 @3xl:flex-col @3xl:gap-0.5">
      {items.map((item) => (
        <li key={item.key}>
          <button
            type="button"
            onClick={() => onPick(item.key)}
            aria-pressed={filter === item.key}
            className={cn(
              "flex w-full items-center justify-between gap-3 rounded-base px-3 py-1.5 text-left text-sm transition-colors",
              filter === item.key
                ? "bg-brand-subtle font-medium text-brand"
                : "text-muted hover:bg-surface-sunken hover:text-text",
            )}
          >
            <span>{item.label}</span>
            <span className="text-xs tabular-nums text-subtle">
              {item.count}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function IntegrationTile({ card }: { card: IntegrationCard }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const badge = STATE_BADGE[card.state];
  const switchable =
    card.state === "connected" ||
    card.state === "ready" ||
    card.state === "paused" ||
    card.state === "off";
  const on = card.state === "connected" || card.state === "ready" || card.state === "paused";

  function tryNow() {
    startTransition(async () => {
      const result = await retryIntegration(card.key);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${card.name} will be tried again straight away.`);
      router.refresh();
    });
  }

  async function flip(next: boolean) {
    if (!next) {
      const yes = await confirmAction({
        title: `Switch ${card.name} off?`,
        message: `${card.offEffect} Its settings are kept, so switching it back on picks up where it left off.`,
        confirmLabel: "Switch off",
        danger: true,
      });
      if (!yes) return;
    }
    startTransition(async () => {
      const result = await setIntegrationEnabled(card.key, next);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${card.name} switched ${next ? "on" : "off"}.`);
      router.refresh();
    });
  }

  return (
    <Card
      className={cn(
        "flex h-full flex-col p-4",
        (card.state === "soon" || card.state === "not-in-plan" || card.state === "withdrawn") &&
          "bg-surface-sunken/40",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white",
            TILE[card.tone],
          )}
        >
          {card.mark}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-[15px] font-semibold text-text">{card.name}</h2>
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-subtle">
            {INTEGRATION_CATEGORIES.find((k) => k.key === card.category)?.label}
          </p>
        </div>
      </div>

      <p className="mt-3 flex-1 text-sm text-muted">{card.summary}</p>
      {card.note && <p className="mt-2 text-xs text-subtle">{card.note}</p>}
      {card.warning && <p className="mt-2 text-xs text-warning">{card.warning}</p>}
      {card.state === "paused" && card.mayChange && (
        <button
          type="button"
          onClick={tryNow}
          disabled={pending}
          className="mt-2 self-start text-xs font-medium text-brand hover:underline disabled:opacity-50"
        >
          Try it now
        </button>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
        {switchable ? (
          <label className="flex items-center gap-2 text-sm text-muted">
            <Switch
              checked={on}
              disabled={pending || !card.mayChange}
              onChange={flip}
              aria-label={`${card.name}: ${on ? "on" : "off"}`}
              size="sm"
            />
            {on ? "On" : "Off"}
          </label>
        ) : (
          <span className="text-xs text-subtle">
            {card.state === "soon"
              ? "On the way — no switch yet"
              : card.state === "withdrawn"
                ? "Switched off by Deskzo for now"
                : "Ask the workspace owner to add it to the plan"}
          </span>
        )}
        {card.settingsHref &&
          card.state !== "soon" &&
          card.state !== "not-in-plan" &&
          card.state !== "withdrawn" && (
            <Link
              href={card.settingsHref}
              className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line-strong bg-surface px-3 text-[13px] font-medium text-text shadow-sm transition-colors hover:bg-surface-sunken"
            >
              <Settings2 aria-hidden="true" className="h-3.5 w-3.5" />
              {card.state === "ready" ? "Set up" : "Settings"}
            </Link>
          )}
      </div>
    </Card>
  );
}
