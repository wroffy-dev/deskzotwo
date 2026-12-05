"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Search, Trash2 } from "lucide-react";
import { addToMenu, findMenuCandidates, removeFromMenu, updateMenuItem, type DigitalMenuView, type MenuCandidate } from "@/actions/digital-menu";
import { NO_CATEGORY, type MenuRow } from "@/lib/digital-menu/menu";
import { DIET_LABEL, type MenuDiet } from "@/lib/sites/block-modules";
import { formatMoney } from "@/lib/currency";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";

/**
 * The Menu page (Digital menu — src/lib/digital-menu): the items on the menu by category, each marked veg, non-veg or
 * egg and sold out or not, and a search to put more items on it. What a dish is called, says and costs is the item's own,
 * changed on the item. The website's menu section shows this list as it is.
 */

const DIET_COLOUR: Record<MenuDiet, string> = { VEG: "#15803d", NON_VEG: "#b91c1c", EGG: "#ca8a04" };

export function MenuManager({ initial }: { initial: DigitalMenuView }) {
  const [view, setView] = useState(initial);
  const [pending, start] = useTransition();
  const money = (n: number) => formatMoney(n, view.currency);

  const groups = useMemo(() => {
    const out = new Map<string, MenuRow[]>();
    for (const r of view.rows) {
      const key = r.category ?? NO_CATEGORY;
      out.set(key, [...(out.get(key) ?? []), r]);
    }
    return [...out];
  }, [view.rows]);

  const run = (work: () => Promise<{ ok: true; data: DigitalMenuView } | { ok: false; error: string }>, done?: string) =>
    start(async () => {
      const out = await work();
      if (!out.ok) return void toast.error(out.error);
      setView(out.data);
      if (done) toast.success(done);
    });

  return (
    <div className="space-y-4">
      <AddItems pending={pending} money={money} onAdd={(ids, diet) => run(() => addToMenu({ itemIds: ids, diet }), ids.length === 1 ? "Put on the menu" : `${ids.length} items put on the menu`)} />
      {view.rows.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted">
            Nothing is on the menu yet. Search your items above and put them on it — or add the dishes in{" "}
            <Link href="/items" className="text-brand hover:underline">
              Items
            </Link>{" "}
            first.
          </CardContent>
        </Card>
      ) : (
        groups.map(([category, rows]) => (
          <Card key={category}>
            <CardHeader className="text-sm font-semibold text-text">
              {category} <span className="font-normal text-muted">· {rows.length}</span>
            </CardHeader>
            <CardContent className="divide-y divide-line p-0">
              {rows.map((r) => (
                <div key={r.id} className={`flex flex-wrap items-center gap-3 px-5 py-3 text-sm ${r.active ? "" : "opacity-60"}`}>
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border-2" style={{ borderColor: r.diet ? DIET_COLOUR[r.diet] : "var(--color-line, #ccc)" }} aria-hidden="true">
                    {r.diet && <span className="h-1.5 w-1.5 rounded-full" style={{ background: DIET_COLOUR[r.diet] }} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/items/${r.itemId}`} className="font-medium text-text hover:underline">
                      {r.name}
                    </Link>
                    {!r.active && <span className="ml-2 text-xs text-warning">Not shown: the item is no longer in use</span>}
                    {r.description && <p className="truncate text-xs text-muted">{r.description}</p>}
                  </div>
                  <span className="w-24 text-right tabular-nums text-text">{r.price > 0 ? money(r.price) : "—"}</span>
                  <Select
                    aria-label={`Veg, non-veg or egg: ${r.name}`}
                    className="w-36"
                    value={r.diet ?? ""}
                    disabled={pending}
                    onChange={(e) => run(() => updateMenuItem({ id: r.id, diet: e.target.value || null }))}
                  >
                    <option value="">Not marked</option>
                    {(Object.keys(DIET_LABEL) as MenuDiet[]).map((d) => (
                      <option key={d} value={d}>
                        {DIET_LABEL[d]}
                      </option>
                    ))}
                  </Select>
                  <label className="flex items-center gap-2 text-text">
                    <input type="checkbox" className="h-4 w-4" checked={r.soldOut} disabled={pending} onChange={(e) => run(() => updateMenuItem({ id: r.id, soldOut: e.target.checked }), e.target.checked ? `${r.name}: sold out` : `${r.name}: back on`)} />
                    Sold out
                  </label>
                  <Button variant="ghost" size="icon" aria-label={`Take ${r.name} off the menu`} disabled={pending} onClick={() => run(() => removeFromMenu(r.id), "Taken off the menu")}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}
      <p className="text-xs text-subtle">
        Show it on your website with a Menu section, in{" "}
        <Link href="/site" className="text-brand hover:underline">
          Website
        </Link>
        . A dish&apos;s name, words, category and price are the item&apos;s own: change them on the item.
      </p>
    </div>
  );
}

function AddItems({ pending, money, onAdd }: { pending: boolean; money: (n: number) => string; onAdd: (ids: string[], diet: MenuDiet | null) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<MenuCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [diet, setDiet] = useState<MenuDiet | "">("");
  const [searching, startSearch] = useTransition();

  const search = () =>
    startSearch(async () => {
      setFound(await findMenuCandidates(query));
      setPicked(new Set());
    });

  return (
    <Card>
      <CardHeader className="text-sm font-semibold text-text">Put items on the menu</CardHeader>
      <CardContent className="space-y-3">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <Input aria-label="Search items by name or category" placeholder="Search items by name or category" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-sm" />
          <Button type="submit" variant="secondary" size="sm" disabled={searching}>
            <Search className="mr-1 h-4 w-4" /> Search
          </Button>
        </form>
        {found && found.length === 0 && <p className="text-sm text-muted">No item in use that isn&apos;t on the menu already matches that.</p>}
        {found && found.length > 0 && (
          <>
            <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">
              {found.map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-3 px-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={picked.has(c.id)}
                      onChange={(e) =>
                        setPicked((was) => {
                          const next = new Set(was);
                          if (e.target.checked) next.add(c.id);
                          else next.delete(c.id);
                          return next;
                        })
                      }
                    />
                    <span className="flex-1 text-text">{c.name}</span>
                    <span className="text-xs text-muted">{c.category ?? NO_CATEGORY}</span>
                    <span className="w-24 text-right tabular-nums text-muted">{c.price > 0 ? money(c.price) : "—"}</span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Mark the items added" className="w-40" value={diet} onChange={(e) => setDiet(e.target.value as MenuDiet | "")}>
                <option value="">Not marked</option>
                {(Object.keys(DIET_LABEL) as MenuDiet[]).map((d) => (
                  <option key={d} value={d}>
                    {DIET_LABEL[d]}
                  </option>
                ))}
              </Select>
              <Button
                size="sm"
                disabled={pending || picked.size === 0}
                onClick={() => {
                  onAdd([...picked], diet || null);
                  setFound((was) => was?.filter((c) => !picked.has(c.id)) ?? null);
                  setPicked(new Set());
                }}
              >
                Put {picked.size || ""} on the menu
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
