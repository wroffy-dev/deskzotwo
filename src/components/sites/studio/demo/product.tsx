"use client";

import { useId, useMemo, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { priceWith, rupees, type Product } from "@/lib/sites/studio/data";
import type { ImageRef } from "@/lib/sites/studio/schema";
import { Picture } from "@/components/sites/studio/art";
import { siteHref } from "@/components/sites/studio/href";
import { useDemo } from "@/components/sites/studio/demo/store";

/**
 * A product page's pictures and purchase panel: options as buttons a keyboard can reach, the price with them, a
 * quantity, and Add. An option that's sold out stays visible and says so; nothing is swapped for another silently.
 * On a phone a bar with the price and Add stays at the bottom while the details scroll.
 */

export function ProductGallery({ images, name }: { images: ImageRef[]; name: string }) {
  const [at, setAt] = useState(0);
  const shown = images[at] ?? images[0];
  return (
    <div className="space-y-3">
      <div className="aspect-[4/5] overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)]">
        <Picture image={shown} className="h-full w-full" eager />
      </div>
      {images.length > 1 && (
        <div className="flex gap-2" role="group" aria-label={`Pictures of ${name}`}>
          {images.map((img, i) => (
            <button key={i} type="button" onClick={() => setAt(i)} aria-pressed={i === at} aria-label={`Picture ${i + 1}: ${img.alt}`} className={`studio-focus h-20 w-16 overflow-hidden rounded-[var(--r-img)] border-2 ${i === at ? "border-[var(--s-fg)]" : "border-transparent"}`}>
              <Picture image={img} className="h-full w-full" decorative />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProductBuy({ product, addLabel, note, showDetails, noticeText }: { product: Product; addLabel: string; note: string; showDetails: boolean; noticeText: string | null }) {
  const demo = useDemo();
  const uid = useId();
  const firstChoices = useMemo(() => {
    const c: Record<string, string | boolean> = {};
    for (const o of product.options) {
      if (o.kind === "choice") c[o.id] = o.values.find((v) => v.available)?.id ?? "";
      if (o.kind === "toggle") c[o.id] = false;
      if (o.kind === "text") c[o.id] = "";
    }
    return c;
  }, [product]);
  const [choices, setChoices] = useState(firstChoices);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const price = priceWith(product, choices);
  const fromDelta = product.options.some((o) => (o.kind === "choice" && o.values.some((v) => v.priceDelta > 0)) || (o.kind === "toggle" && o.priceDelta > 0));
  const missing = product.options.some((o) => o.kind === "choice" && !choices[o.id]);
  const bakery = demo.vertical === "bakery";

  function add() {
    if (demo.mode === "edit" || !product.available || missing) return;
    const summary = product.options
      .map((o) => {
        const v = choices[o.id];
        if (o.kind === "choice") return o.values.find((x) => x.id === v)?.label ?? "";
        if (o.kind === "toggle") return v === true ? o.label : "";
        return typeof v === "string" && v.trim() ? `“${v.trim()}”` : "";
      })
      .filter(Boolean)
      .join(" · ");
    const key = `${product.id}|${JSON.stringify(choices)}`;
    demo.add({ key, productId: product.id, slug: product.slug, name: product.name, image: product.image, summary, choices, unit: price, noticeHours: product.noticeHours }, qty);
    setAdded(true);
    if (!bakery) demo.openBag(true);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        {product.badge && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--s-muted)]">{product.badge}</p>}
        <h1 className="text-4xl leading-tight @5xl:text-5xl" style={{ fontFamily: "var(--f-h)" }}>
          {product.name}
        </h1>
        {product.tagline && <p className="text-lg text-[var(--s-muted)]">{product.tagline}</p>}
        <p className="flex items-baseline gap-3 text-2xl tabular-nums" aria-live="polite">
          <span>{rupees(price)}</span>
          {product.compareAt !== null && product.compareAt > price && (
            <s className="text-base text-[var(--s-muted)]">
              <span className="sr-only">Was </span>
              {rupees(product.compareAt)}
            </s>
          )}
          {product.size && <span className="text-sm text-[var(--s-muted)]">{product.size}</span>}
        </p>
        {fromDelta && <p className="text-sm text-[var(--s-muted)]">The price changes with the options you choose.</p>}
      </div>

      {product.options.map((o) => {
        if (o.kind === "choice")
          return (
            <fieldset key={o.id} className="space-y-2">
              <legend className="text-sm font-semibold">{o.name}</legend>
              <div className="flex flex-wrap gap-2">
                {o.values.map((v) => {
                  const on = choices[o.id] === v.id;
                  return (
                    <label key={v.id} className={`studio-chip ${on ? "studio-chip-on" : ""} ${v.available ? "" : "opacity-55"}`}>
                      <input type="radio" className="sr-only" name={`${uid}-${o.id}`} value={v.id} checked={on} disabled={!v.available} onChange={() => setChoices((c) => ({ ...c, [o.id]: v.id }))} />
                      <span>{v.label}</span>
                      {v.priceDelta > 0 && <span className="text-[var(--s-muted)]">+{rupees(v.priceDelta)}</span>}
                      {!v.available && <span className="text-[var(--s-muted)]">· sold out</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        if (o.kind === "toggle")
          return (
            <label key={o.id} className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-[var(--s-accent)]" checked={choices[o.id] === true} onChange={(e) => setChoices((c) => ({ ...c, [o.id]: e.target.checked }))} />
              <span>
                {o.label}
                {o.priceDelta > 0 && <span className="text-[var(--s-muted)]"> (+{rupees(o.priceDelta)})</span>}
              </span>
            </label>
          );
        const value = String(choices[o.id] ?? "");
        return (
          <div key={o.id} className="space-y-1">
            <label htmlFor={`${uid}-${o.id}`} className="text-sm font-semibold">
              {o.name} <span className="font-normal text-[var(--s-muted)]">(optional)</span>
            </label>
            <input id={`${uid}-${o.id}`} value={value} maxLength={o.maxLength} onChange={(e) => setChoices((c) => ({ ...c, [o.id]: e.target.value }))} className="studio-input" aria-describedby={`${uid}-${o.id}-help`} />
            <p id={`${uid}-${o.id}-help`} className="text-xs text-[var(--s-muted)]">
              {o.help} {value.length}/{o.maxLength}
            </p>
          </div>
        );
      })}

      {noticeText && <p className="rounded-[var(--r)] bg-[var(--s-card)] px-4 py-3 text-sm">{noticeText}</p>}

      <div className="sticky bottom-0 z-10 -mx-5 flex items-center gap-3 border-t border-[var(--s-line)] bg-[var(--s-bg)] px-5 py-3 @3xl:static @3xl:mx-0 @3xl:border-0 @3xl:bg-transparent @3xl:p-0">
        <div className="inline-flex items-center rounded-[var(--rb)] border border-[var(--s-line)]">
          <button type="button" className="studio-focus inline-flex h-12 w-11 items-center justify-center" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="One fewer">
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="w-8 text-center tabular-nums" aria-live="polite" aria-label={`Quantity ${qty}`}>
            {qty}
          </span>
          <button type="button" className="studio-focus inline-flex h-12 w-11 items-center justify-center" onClick={() => setQty((q) => Math.min(20, q + 1))} aria-label="One more">
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <button type="button" onClick={add} disabled={!product.available || missing} className="studio-focus studio-btn min-h-12 flex-1 disabled:cursor-not-allowed disabled:opacity-50">
          {!product.available ? "Back soon" : `${addLabel} · ${rupees(price * qty)}`}
        </button>
      </div>
      {added && bakery && (
        <p className="flex flex-wrap items-center gap-2 text-sm" role="status">
          <Check className="h-4 w-4" aria-hidden="true" /> Added to your order.
          <a className="studio-focus font-semibold underline underline-offset-2" href={siteHref(demo.base, "/order")}>
            Choose a pickup time
          </a>
        </p>
      )}
      {note && <p className="text-sm text-[var(--s-muted)]">{note}</p>}

      <div className="space-y-3 text-[var(--s-fg)]">
        {product.description.map((d, i) => (
          <p key={i} className="leading-relaxed">
            {d}
          </p>
        ))}
      </div>
      {showDetails && product.details.length > 0 && (
        <dl className="divide-y divide-[var(--s-line)] border-y border-[var(--s-line)] text-sm">
          {product.details.map((d) => (
            <div key={d.label} className="grid grid-cols-[9rem_1fr] gap-3 py-3">
              <dt className="font-semibold">{d.label}</dt>
              <dd className="text-[var(--s-muted)]">{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
