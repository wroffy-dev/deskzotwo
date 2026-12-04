"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BedDouble, CalendarCheck, CalendarClock, Gift, GraduationCap, LayoutGrid, Receipt, Search, ShoppingBag, Ticket, UtensilsCrossed, Wrench, type LucideIcon } from "lucide-react";
import { installIndustry, installModule, uninstallModule, type MarketplaceModule, type MarketplaceState, type MarketplaceView } from "@/actions/marketplace";
import { getModuleDefinition, navGroupRank } from "@/lib/modules";
import type { SoonModule, SoonModuleKey } from "@/lib/marketplace/catalogue";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmAction } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/**
 * Settings › Marketplace: every module as a card — a rail on the left (all, installed, on the way, then by industry and
 * by category, with counts), a search above, and on each card what it does, whether it's here, what it costs in plan
 * terms, and the one thing to do about it (src/actions/marketplace.ts). Picking an industry shows what that business
 * starts with, and installs it in one go. Laid out as Settings › Integrations is, so the two read as one place.
 */

type Filter = "all" | "installed" | "soon" | `industry:${string}` | `group:${string}`;

const STATE_BADGE: Record<MarketplaceState | "soon", { label: string; tone: "green" | "default" | "amber" | "brand" | "blue" }> = {
  installed: { label: "Installed", tone: "green" },
  available: { label: "Not installed", tone: "default" },
  "not-in-plan": { label: "Not in your plan", tone: "amber" },
  core: { label: "Always on", tone: "blue" },
  soon: { label: "Coming soon", tone: "brand" },
};

const SOON_ICONS: Record<SoonModuleKey, LucideIcon> = {
  service_bookings: CalendarClock,
  reservations: CalendarCheck,
  packages: Ticket,
  loyalty: Gift,
  menu_ordering: UtensilsCrossed,
  online_store: ShoppingBag,
  counter_sale: Receipt,
  service_requests: Wrench,
  rooms: BedDouble,
  courses: GraduationCap,
};

const TILES = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5", "bg-chart-6"];
const tileOf = (group: string) => TILES[navGroupRank(group) % TILES.length]!;

type Entry = { kind: "module"; module: MarketplaceModule } | { kind: "soon"; module: SoonModule };

export function Marketplace({ view }: { view: MarketplaceView }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const industryLabels = useMemo(() => new Map(view.industries.map((i) => [i.key as string, i.label])), [view.industries]);
  const industry = filter.startsWith("industry:") ? (view.industries.find((i) => `industry:${i.key}` === filter) ?? null) : null;

  const entries = useMemo((): Entry[] => {
    if (industry) {
      const byKey = new Map(view.modules.map((m) => [m.key, m]));
      return [
        ...industry.modules.flatMap((k): Entry[] => (byKey.has(k) ? [{ kind: "module", module: byKey.get(k)! }] : [])),
        ...industry.soon.flatMap((k): Entry[] => {
          const s = view.soon.find((x) => x.key === k);
          return s ? [{ kind: "soon", module: s }] : [];
        }),
      ];
    }
    const modules = view.modules.map((m): Entry => ({ kind: "module", module: m }));
    const soon = view.soon.map((s): Entry => ({ kind: "soon", module: s }));
    if (filter === "installed") return modules.filter((e) => e.kind === "module" && (e.module.state === "installed" || e.module.state === "core"));
    if (filter === "soon") return soon;
    if (filter.startsWith("group:")) {
      const group = filter.slice("group:".length);
      return [...modules, ...soon].filter((e) => e.module.group === group);
    }
    return [...modules, ...soon];
  }, [filter, industry, view.modules, view.soon]);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return entries;
    return entries.filter((e) => {
      const industries = e.kind === "module" ? e.module.industries : view.industries.filter((i) => i.soon.includes(e.module.key)).map((i) => i.key);
      const haystack = [e.module.label, e.module.description, e.module.group, ...industries.map((k) => industryLabels.get(k) ?? "")].join(" ").toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }, [entries, query, industryLabels, view.industries]);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of [...view.modules, ...view.soon]) counts.set(m.group, (counts.get(m.group) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => navGroupRank(a[0]) - navGroupRank(b[0])).map(([g, count]) => ({ key: `group:${g}` as Filter, label: g, count }));
  }, [view.modules, view.soon]);

  const top: RailItem[] = [
    { key: "all", label: "All modules", count: view.modules.length + view.soon.length },
    { key: "installed", label: "Installed here", count: view.modules.filter((m) => m.state === "installed" || m.state === "core").length },
    { key: "soon", label: "Coming soon", count: view.soon.length },
  ];
  const industries: RailItem[] = view.industries.map((i) => ({ key: `industry:${i.key}`, label: i.label, count: i.modules.length + i.soon.length }));

  return (
    // Container queries, as Settings › Integrations: beside the app's sidebar and the settings menu, the rail and the
    // columns follow the room they actually have, not the window's width.
    <div className="@container">
      <div className="flex flex-col gap-6 @3xl:flex-row">
        <nav aria-label="Marketplace filters" className="shrink-0 @3xl:w-60">
          <RailGroup items={top} filter={filter} onPick={setFilter} />
          <RailHeading>Industries</RailHeading>
          <RailGroup items={industries} filter={filter} onPick={setFilter} />
          <RailHeading>Categories</RailHeading>
          <RailGroup items={groups} filter={filter} onPick={setFilter} />
        </nav>

        <div className="@container/cards min-w-0 flex-1">
          <div className="relative max-w-md">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search modules — bookings, invoices, salons…" aria-label="Search modules" className="pl-9" />
          </div>

          {industry && <IndustryPanel industry={industry} modules={view.modules} mayChange={view.mayChange} />}

          {shown.length === 0 ? (
            <p className="mt-10 text-center text-sm text-muted">No module matches that. Try another word, or pick All modules.</p>
          ) : (
            <ul className="mt-4 grid grid-cols-1 gap-4 @xl/cards:grid-cols-2 @5xl/cards:grid-cols-3">
              {shown.map((e) => (
                <li key={`${e.kind}:${e.module.key}`}>
                  {e.kind === "module" ? <ModuleTile module={e.module} mayChange={view.mayChange} mayBuy={view.mayBuy} /> : <SoonTile module={e.module} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

type RailItem = { key: Filter; label: string; count: number };

function RailHeading({ children }: { children: React.ReactNode }) {
  return <p className="mt-5 mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-subtle uppercase">{children}</p>;
}

function RailGroup({ items, filter, onPick }: { items: RailItem[]; filter: Filter; onPick: (f: Filter) => void }) {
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
              filter === item.key ? "bg-brand-subtle font-medium text-brand" : "text-muted hover:bg-surface-sunken hover:text-text",
            )}
          >
            <span>{item.label}</span>
            <span className="text-xs tabular-nums text-subtle">{item.count}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const listOf = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

function IndustryPanel({ industry, modules, mayChange }: { industry: MarketplaceView["industries"][number]; modules: MarketplaceModule[]; mayChange: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const mine = modules.filter((m) => industry.modules.includes(m.key));
  const toInstall = mine.filter((m) => m.state === "available");
  const notInPlan = mine.filter((m) => m.state === "not-in-plan");

  async function installAll() {
    const yes = await confirmAction({
      title: `Install what ${industry.label.toLowerCase()} businesses start with?`,
      message: `${listOf(toInstall.map((m) => m.label))} will be added to the menu for everybody who may use them.${notInPlan.length ? ` ${listOf(notInPlan.map((m) => m.label))} ${notInPlan.length === 1 ? "isn't" : "aren't"} in your plan, so ${notInPlan.length === 1 ? "it's" : "they're"} left out.` : ""}`,
      confirmLabel: "Install",
    });
    if (!yes) return;
    startTransition(async () => {
      const result = await installIndustry(industry.key);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.data.installed.length ? `Installed ${listOf(result.data.installed.map((m) => m.label))}.` : "Everything it starts with is already here.");
      router.refresh();
    });
  }

  return (
    <Card className="mt-4 p-4">
      <div className="flex flex-col gap-3 @2xl/cards:flex-row @2xl/cards:items-start @2xl/cards:justify-between">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-text">{industry.label}</h2>
          <p className="mt-0.5 text-sm text-muted">{industry.examples}</p>
          <p className="mt-2 text-sm text-text">
            <span className="text-muted">What their customers come to do: </span>
            {industry.conversion}
          </p>
          {industry.templates.length > 0 && (
            <p className="mt-2 text-sm text-muted">
              Industry {industry.templates.length === 1 ? "template" : "templates"} for its pipeline, words and fields: {listOf(industry.templates.map((t) => t.name))}.{" "}
              <Link href="/settings/industry-templates" className="font-medium text-brand hover:underline">
                Apply one
              </Link>
            </p>
          )}
        </div>
        {mayChange && toInstall.length > 0 && (
          <Button size="sm" onClick={installAll} disabled={pending} className="shrink-0">
            Install {toInstall.length} {toInstall.length === 1 ? "module" : "modules"}
          </Button>
        )}
      </div>
      {toInstall.length === 0 && (
        <p className="mt-3 text-xs text-subtle">
          Everything it starts with that your plan has is already installed.{notInPlan.length ? ` ${notInPlan.length} more ${notInPlan.length === 1 ? "comes" : "come"} with another plan.` : ""}
        </p>
      )}
    </Card>
  );
}

function Tile({ icon: Icon, group }: { icon: LucideIcon; group: string }) {
  return (
    <span aria-hidden="true" className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white", tileOf(group))}>
      <Icon className="h-5 w-5" />
    </span>
  );
}

function priceLine(m: MarketplaceModule): string {
  switch (m.price) {
    case "core":
      return "Part of every workspace";
    case "free":
      return "Free with every plan";
    case "in-plan":
      return "In your plan";
    case "paid":
      return m.comesWith.length ? `Comes with ${listOf(m.comesWith.slice(0, 3))}` : "Not sold on its own yet";
  }
}

function ModuleTile({ module: m, mayChange, mayBuy }: { module: MarketplaceModule; mayChange: boolean; mayBuy: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const badge = STATE_BADGE[m.state];
  const icon = getModuleDefinition(m.key)?.navItems[0]?.icon ?? LayoutGrid;

  async function install() {
    if (m.installsWith.length) {
      const yes = await confirmAction({
        title: `Install ${m.label}?`,
        message: `It needs ${listOf(m.installsWith.map((x) => x.label))}, so ${m.installsWith.length === 1 ? "that is" : "those are"} installed too.`,
        confirmLabel: "Install",
      });
      if (!yes) return;
    }
    startTransition(async () => {
      const result = await installModule(m.key);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const also = result.data.installed.filter((x) => x.key !== m.key);
      toast.success(`${m.label} installed${also.length ? `, with ${listOf(also.map((x) => x.label))}` : ""}.`);
      router.refresh();
    });
  }

  async function remove() {
    const yes = await confirmAction({
      title: `Remove ${m.label}?`,
      message: `Its pages and menu links go for everybody.${m.takesWith.length ? ` ${listOf(m.takesWith.map((x) => x.label))} ${m.takesWith.length === 1 ? "needs" : "need"} it and ${m.takesWith.length === 1 ? "goes" : "go"} too.` : ""} Everything recorded in it is kept — installing it again brings it back.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!yes) return;
    startTransition(async () => {
      const result = await uninstallModule(m.key);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${listOf(result.data.removed.map((x) => x.label)) || m.label} removed.`);
      router.refresh();
    });
  }

  return (
    <Card className={cn("flex h-full flex-col p-4", m.state === "not-in-plan" && "bg-surface-sunken/40")}>
      <div className="flex items-start gap-3">
        <Tile icon={icon} group={m.group} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[15px] font-semibold text-text">{m.label}</h3>
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-subtle">{m.group}</p>
        </div>
      </div>

      <p className="mt-3 flex-1 text-sm text-muted">{m.description}</p>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className="min-w-0 text-xs text-subtle">{priceLine(m)}</span>
        <div className="flex shrink-0 items-center gap-2">
          {m.state === "available" &&
            (mayChange ? (
              <Button size="sm" onClick={install} disabled={pending}>
                Install
              </Button>
            ) : (
              <span className="text-xs text-subtle">Ask an admin to install it</span>
            ))}
          {m.state === "installed" && mayChange && (
            <Button size="sm" variant="ghost" onClick={remove} disabled={pending}>
              Remove
            </Button>
          )}
          {(m.state === "installed" || m.state === "core") && m.href && (
            <Link
              href={m.href}
              className="inline-flex h-8 items-center rounded-base border border-line-strong bg-surface px-3 text-[13px] font-medium text-text shadow-sm transition-colors hover:bg-surface-sunken"
            >
              Open
            </Link>
          )}
          {m.state === "not-in-plan" &&
            (mayBuy ? (
              <Link href="/settings/billing#choose-plan" className="text-[13px] font-medium text-brand hover:underline">
                See plans
              </Link>
            ) : (
              <span className="text-xs text-subtle">Ask whoever manages billing</span>
            ))}
        </div>
      </div>
    </Card>
  );
}

function SoonTile({ module: m }: { module: SoonModule }) {
  return (
    <Card className="flex h-full flex-col bg-surface-sunken/40 p-4">
      <div className="flex items-start gap-3">
        <Tile icon={SOON_ICONS[m.key]} group={m.group} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[15px] font-semibold text-text">{m.label}</h3>
            <Badge tone={STATE_BADGE.soon.tone}>{STATE_BADGE.soon.label}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-subtle">{m.group}</p>
        </div>
      </div>
      <p className="mt-3 flex-1 text-sm text-muted">{m.description}</p>
      <div className="mt-4 border-t border-line pt-3">
        <span className="text-xs text-subtle">On the way — it can&apos;t be installed yet</span>
      </div>
    </Card>
  );
}
