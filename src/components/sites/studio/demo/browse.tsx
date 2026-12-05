"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { rupees, type Product } from "@/lib/sites/studio/data";
import { Picture } from "@/components/sites/studio/art";
import { useDemo } from "@/components/sites/studio/demo/store";
import { productHref, ProductCard, type Ctx } from "@/components/sites/studio/ui";

/**
 * Browsing a shop or a bakery's menu in the visitor's browser: category chips, sorting, and Add for things that need
 * no choices. The address keeps the chosen category (?c=), so it can be shared and Back works; the editor's canvas
 * never touches the address.
 */

type Sort = "featured" | "low" | "high";

function useCategory(c: Ctx, valid: string[]) {
  const [cat, setCat] = useState("");
  useEffect(() => {
    if (c.editing) return;
    const want = new URLSearchParams(window.location.search).get("c") ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the category comes from the address, readable only in the browser
    if (valid.includes(want)) setCat(want);
  }, [c.editing, valid]);
  function choose(next: string) {
    setCat(next);
    if (c.editing) return;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("c", next);
    else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  }
  return [cat, choose] as const;
}

function Chips({ label, options, value, onChange }: { label: string; options: { id: string; name: string }[]; value: string; onChange: (v: string) => void }) {
  const uid = useId();
  return (
    <fieldset className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none] @3xl:mx-0 @3xl:px-0">
      <legend className="sr-only">{label}</legend>
      <div className="flex w-max gap-2 @3xl:w-auto @3xl:flex-wrap">
        {[{ id: "", name: "All" }, ...options].map((o) => (
          <label key={o.id || "all"} className={`studio-chip whitespace-nowrap ${value === o.id ? "studio-chip-on" : ""}`}>
            <input type="radio" className="sr-only" name={uid} checked={value === o.id} onChange={() => onChange(o.id)} />
            {o.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A shop's products with category chips and a sort. */
export function ProductBrowser({ c, products, columns }: { c: Ctx; products: Product[]; columns: string }) {
  const collections = useMemo(() => c.data.collections.filter((col) => products.some((p) => p.collections.includes(col.id))), [c.data.collections, products]);
  const ids = useMemo(() => collections.map((col) => col.id), [collections]);
  const [cat, setCat] = useCategory(c, ids);
  const [sort, setSort] = useState<Sort>("featured");
  const sortId = useId();
  const shown = useMemo(() => {
    const list = products.filter((p) => !cat || p.collections.includes(cat));
    if (sort === "low") return [...list].sort((a, b) => a.price - b.price);
    if (sort === "high") return [...list].sort((a, b) => b.price - a.price);
    return [...list].sort((a, b) => Number(b.available) - Number(a.available));
  }, [products, cat, sort]);
  const blurb = collections.find((col) => col.id === cat)?.blurb ?? "";
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-y border-[var(--s-line)] py-4 @3xl:flex-row @3xl:items-center @3xl:justify-between">
        <Chips label="Show" options={collections} value={cat} onChange={setCat} />
        <div className="flex items-center gap-3 text-sm">
          <span aria-live="polite" className="text-[var(--s-muted)]">
            {shown.length} product{shown.length === 1 ? "" : "s"}
          </span>
          <label htmlFor={sortId} className="sr-only">
            Sort by
          </label>
          <select id={sortId} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="studio-input !min-h-11 !w-auto !py-0 pr-8">
            <option value="featured">Featured</option>
            <option value="low">Price, low to high</option>
            <option value="high">Price, high to low</option>
          </select>
        </div>
      </div>
      {blurb && <p className="max-w-2xl text-[var(--s-muted)]">{blurb}</p>}
      <div className={`grid grid-cols-2 gap-x-4 gap-y-10 @3xl:grid-cols-3 @3xl:gap-x-6 ${columns === "4" ? "@5xl:grid-cols-4" : ""}`}>
        {shown.map((p) => (
          <ProductCard key={p.id} c={c} p={p} />
        ))}
      </div>
    </div>
  );
}

/** Add one to the order, for something with no choices to make; otherwise a link to choose them. */
export function QuickAdd({ c, p }: { c: Ctx; p: Product }) {
  const demo = useDemo();
  const needsChoice = p.options.some((o) => o.kind !== "text");
  if (!p.available) return <span className="relative z-10 text-sm text-[var(--s-muted)]">Back soon</span>;
  if (needsChoice)
    return (
      <a href={productHref(c, p)} className="studio-btn-2 relative z-10 !min-h-10 !px-4 text-sm">
        Choose
      </a>
    );
  return (
    <button
      type="button"
      className="studio-btn relative z-10 !min-h-10 !px-4 text-sm"
      aria-label={`Add ${p.name}, ${rupees(p.price)}`}
      onClick={() => demo.mode !== "edit" && demo.add({ key: p.id, productId: p.id, slug: p.slug, name: p.name, image: p.image, summary: "", choices: {}, unit: p.price, noticeHours: p.noticeHours }, 1)}
    >
      <Plus className="h-4 w-4" aria-hidden="true" /> Add
    </button>
  );
}

function MenuItem({ c, p, layout }: { c: Ctx; p: Product; layout: string }) {
  if (layout === "list")
    return (
      <li className="relative flex items-center gap-4 border-b border-[var(--s-line)] py-4">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)]">
          <Picture image={p.image} className="h-full w-full" decorative />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="studio-h text-lg leading-snug">
            <a href={productHref(c, p)} className="after:absolute after:inset-0 after:content-['']">
              {p.name}
            </a>
          </h3>
          <p className="text-sm text-[var(--s-muted)]">{p.tagline}</p>
          <p className="mt-1 text-sm tabular-nums">
            {rupees(p.price)}
            {p.size && <span className="text-[var(--s-muted)]"> · {p.size}</span>}
            {p.noticeHours >= 24 && <span className="text-[var(--s-muted)]"> · order {p.noticeHours / 24 === 1 ? "a day" : `${p.noticeHours / 24} days`} ahead</span>}
          </p>
        </div>
        <QuickAdd c={c} p={p} />
      </li>
    );
  return (
    <li>
      <ProductCard
        c={c}
        p={p}
        shape="aspect-square"
        extra={
          <div className="flex items-center justify-between gap-2 text-sm text-[var(--s-muted)]">
            <span>{p.noticeHours >= 24 ? `Order ${p.noticeHours / 24 === 1 ? "a day" : `${p.noticeHours / 24} days`} ahead` : p.size || "Baked today"}</span>
            <QuickAdd c={c} p={p} />
          </div>
        }
      />
    </li>
  );
}

/** A bakery's menu, with category chips when the section asks for them. */
export function MenuBrowser({ c, products, layout, chips }: { c: Ctx; products: Product[]; layout: string; chips: boolean }) {
  const collections = useMemo(() => c.data.collections.filter((col) => products.some((p) => p.collections.includes(col.id))), [c.data.collections, products]);
  const ids = useMemo(() => collections.map((col) => col.id), [collections]);
  const [cat, setCat] = useCategory(c, chips ? ids : []);
  const shown = products.filter((p) => !cat || p.collections.includes(cat));
  return (
    <div className="space-y-6">
      {chips && collections.length > 1 && <Chips label="Category" options={collections} value={cat} onChange={setCat} />}
      <p className="sr-only" aria-live="polite">
        {shown.length} item{shown.length === 1 ? "" : "s"}
      </p>
      <ul className={layout === "list" ? "grid gap-x-10 @5xl:grid-cols-2" : "grid grid-cols-2 gap-x-4 gap-y-10 @3xl:grid-cols-3 @3xl:gap-x-6 @5xl:grid-cols-4"}>
        {shown.map((p) => (
          <MenuItem key={p.id} c={c} p={p} layout={layout} />
        ))}
      </ul>
    </div>
  );
}
