"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, ShoppingBag, X } from "lucide-react";
import type { ImageRef, Vertical } from "@/lib/sites/studio/schema";
import { rupees, type SiteData } from "@/lib/sites/studio/data";
import { TAKES_NOTHING, type SiteTakes } from "@/lib/sites/offline";
import { Picture } from "@/components/sites/studio/art";
import { siteHref } from "@/components/sites/studio/href";

/**
 * The bag on a version-2 site, in the visitor's browser: kept in this tab's session storage so it survives moving
 * between pages, and gone when the tab closes. Nothing here calls a server; the checkout, the pickup order and the
 * booking journey do, on a published site that takes them (./place.ts).
 *
 *   · `mode` "demo": a design's preview or the owner's private preview — the journey ends in a sample confirmation, and
 *     writes no order, takes no payment and sends nothing;
 *   · `mode` "live": the published site — the bag works, and the last step places a real order or appointment request
 *     where Website › Settings has the site take them (`takes`), or says how to order or book instead;
 *   · `mode` "edit": the editor's canvas — nothing here reacts.
 */

export type SiteMode = "live" | "demo" | "edit";

export type BagLine = {
  key: string;
  productId: string;
  slug: string;
  name: string;
  image: ImageRef;
  /** The options chosen, in words ("30 ml · Eggless · “Happy birthday, Asha”"). */
  summary: string;
  choices: Record<string, string | boolean>;
  unit: number;
  qty: number;
  noticeHours: number;
};

type Demo = {
  mode: SiteMode;
  /** What a published site takes (Website › Settings): nothing on a demo or in the editor. */
  takes: SiteTakes;
  vertical: Vertical;
  base: string;
  lines: BagLine[];
  count: number;
  subtotal: number;
  add: (line: Omit<BagLine, "qty">, qty: number) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** The price of each line now, by its key, as the site's host gave them when they had changed. */
  reprice: (units: Record<string, number>) => void;
  bagOpen: boolean;
  openBag: (open: boolean) => void;
  /** Words for a screen reader after a change ("Added Niacinamide serum to your bag"). */
  announce: (text: string) => void;
};

const DemoContext = createContext<Demo | null>(null);

export function useDemo(): Demo {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error("useDemo outside DemoProvider");
  return ctx;
}


export function DemoProvider({ storeKey, mode, vertical, base, takes, children }: { storeKey: string; mode: SiteMode; vertical: Vertical; base: string; takes?: SiteTakes | null; children: ReactNode }) {
  const [lines, setLines] = useState<BagLine[]>([]);
  const [bagOpen, setBagOpen] = useState(false);
  const [message, setMessage] = useState("");
  // Whether the bag has been read from the tab's storage yet: until it has, nothing is written back, so the empty bag
  // of the first render never overwrites the one being carried from page to page.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (mode === "edit") return;
    let saved: BagLine[] = [];
    try {
      const raw = window.sessionStorage.getItem(storeKey);
      if (raw) saved = (JSON.parse(raw) as BagLine[]).filter((l) => l && typeof l.key === "string" && l.qty > 0).slice(0, 30);
    } catch {
      /* storage blocked: the bag starts empty */
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the bag lives in the tab's storage, readable only after mounting
    setLines(saved);
    setLoaded(true);
  }, [storeKey, mode]);

  useEffect(() => {
    if (!loaded || mode === "edit") return;
    try {
      window.sessionStorage.setItem(storeKey, JSON.stringify(lines));
    } catch {
      /* storage blocked: the bag lasts as long as the page */
    }
  }, [lines, storeKey, mode, loaded]);

  const add = useCallback((line: Omit<BagLine, "qty">, qty: number) => {
    setLines((now) => {
      const at = now.findIndex((l) => l.key === line.key);
      if (at >= 0) return now.map((l, i) => (i === at ? { ...l, qty: Math.min(20, l.qty + qty) } : l));
      return [...now, { ...line, qty }];
    });
    setMessage(`Added ${line.name} to your ${vertical === "bakery" ? "order" : "bag"}.`);
  }, [vertical]);
  const setQty = useCallback((key: string, qty: number) => setLines((now) => (qty <= 0 ? now.filter((l) => l.key !== key) : now.map((l) => (l.key === key ? { ...l, qty: Math.min(20, qty) } : l)))), []);
  const remove = useCallback((key: string) => setLines((now) => now.filter((l) => l.key !== key)), []);
  const clear = useCallback(() => setLines([]), []);
  const reprice = useCallback((units: Record<string, number>) => setLines((now) => now.map((l) => (typeof units[l.key] === "number" ? { ...l, unit: units[l.key]! } : l))), []);

  const value = useMemo<Demo>(
    () => ({
      mode,
      takes: mode === "live" && takes ? takes : TAKES_NOTHING,
      vertical,
      base,
      lines,
      count: lines.reduce((n, l) => n + l.qty, 0),
      subtotal: lines.reduce((n, l) => n + l.qty * l.unit, 0),
      add,
      setQty,
      remove,
      clear,
      reprice,
      bagOpen,
      openBag: setBagOpen,
      announce: setMessage,
    }),
    [mode, takes, vertical, base, lines, add, setQty, remove, clear, reprice, bagOpen],
  );
  return (
    <DemoContext.Provider value={value}>
      {children}
      <p className="sr-only" role="status" aria-live="polite">
        {message}
      </p>
    </DemoContext.Provider>
  );
}

/** The bag button in the header, with its count. */
export function BagButton({ label = "Bag", compact }: { label?: string; compact?: boolean }) {
  const demo = useDemo();
  return (
    <button
      type="button"
      onClick={() => demo.mode !== "edit" && demo.openBag(true)}
      className="studio-focus relative inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-[var(--rb)] px-2 text-[15px]"
      aria-label={`${label}, ${demo.count} item${demo.count === 1 ? "" : "s"}`}
    >
      <ShoppingBag className="h-5 w-5" aria-hidden="true" />
      {!compact && <span>{label}</span>}
      <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--c-accent)] px-1 text-[11px] font-semibold text-[var(--c-on-accent)]">
        {demo.count}
      </span>
    </button>
  );
}

/** A floating basket button for a phone, once something is in it. */
export function FloatingBag({ label }: { label: string }) {
  const demo = useDemo();
  if (demo.mode === "edit" || demo.count === 0) return null;
  return (
    <div className="pointer-events-none sticky bottom-4 z-30 flex justify-end px-4 @3xl:hidden">
      <button type="button" onClick={() => demo.openBag(true)} className="studio-focus pointer-events-auto inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--c-accent)] px-5 font-semibold text-[var(--c-on-accent)] shadow-lg">
        <ShoppingBag className="h-5 w-5" aria-hidden="true" /> {label} · {demo.count} · {rupees(demo.subtotal)}
      </button>
    </div>
  );
}

function Qty({ line }: { line: BagLine }) {
  const demo = useDemo();
  return (
    <div className="inline-flex items-center rounded-[var(--rb)] border border-[var(--c-line)]">
      <button type="button" className="studio-focus inline-flex h-9 w-9 items-center justify-center" onClick={() => demo.setQty(line.key, line.qty - 1)} aria-label={`One fewer ${line.name}`}>
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <span className="w-7 text-center text-sm tabular-nums" aria-label={`Quantity ${line.qty}`}>
        {line.qty}
      </span>
      <button type="button" className="studio-focus inline-flex h-9 w-9 items-center justify-center" onClick={() => demo.setQty(line.key, line.qty + 1)} aria-label={`One more ${line.name}`}>
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function BagLines({ editable = true }: { editable?: boolean }) {
  const demo = useDemo();
  return (
    <ul className="divide-y divide-[var(--c-line)]">
      {demo.lines.map((l) => (
        <li key={l.key} className="flex gap-3 py-4">
          <div className="h-20 w-16 shrink-0 overflow-hidden rounded-[var(--r-img)] bg-[var(--c-surface)]">
            <Picture image={l.image} className="h-full w-full" decorative />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium leading-snug">{l.name}</p>
              <p className="shrink-0 tabular-nums">{rupees(l.unit * l.qty)}</p>
            </div>
            {l.summary && <p className="text-sm text-[var(--c-muted)]">{l.summary}</p>}
            {editable ? (
              <div className="flex items-center justify-between gap-2 pt-1">
                <Qty line={l} />
                <button type="button" onClick={() => demo.remove(l.key)} className="studio-focus text-sm text-[var(--c-muted)] underline underline-offset-2">
                  Remove
                </button>
              </div>
            ) : (
              <p className="text-sm text-[var(--c-muted)]">Quantity {l.qty}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The side panel the bag opens in. Escape or the close button closes it, and focus goes back where it was. */
export function BagDrawer({ shipping, checkoutHref, title, actionLabel }: { shipping: SiteData["shipping"]; checkoutHref: string; title: string; actionLabel: string }) {
  const demo = useDemo();
  const panel = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(null);
  const open = demo.bagOpen;

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") demo.openBag(false);
      if (e.key === "Tab" && panel.current) {
        const items = panel.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input,select");
        if (!items.length) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (returnTo.current as HTMLElement | null)?.focus?.();
    };
  }, [open, demo]);

  if (!open) return null;
  const free = shipping.freeOver;
  const left = free !== null ? Math.max(0, free - demo.subtotal) : null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <button type="button" aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-black/40 motion-safe:animate-[studio-fade_.2s_ease-out]" onClick={() => demo.openBag(false)} />
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="relative flex h-full w-full max-w-md flex-col bg-[var(--c-bg)] text-[var(--c-text)] shadow-2xl outline-none motion-safe:animate-[studio-slide_.25s_ease-out]">
        <div className="flex items-center justify-between border-b border-[var(--c-line)] px-5 py-4">
          <h2 className="text-xl" style={{ fontFamily: "var(--f-h)" }}>
            {title} ({demo.count})
          </h2>
          <button type="button" onClick={() => demo.openBag(false)} className="studio-focus inline-flex h-11 w-11 items-center justify-center" aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5">
          {demo.lines.length === 0 ? <p className="py-10 text-center text-[var(--c-muted)]">Nothing here yet.</p> : <BagLines />}
        </div>
        {demo.lines.length > 0 && (
          <div className="space-y-3 border-t border-[var(--c-line)] px-5 py-4">
            {left !== null && shipping.methods.length > 0 && (
              <p className="text-sm text-[var(--c-muted)]">{left === 0 ? "Your order has free standard delivery." : `Add ${rupees(left)} more for free standard delivery.`}</p>
            )}
            <div className="flex items-center justify-between text-lg">
              <span>Subtotal</span>
              <span className="tabular-nums">{rupees(demo.subtotal)}</span>
            </div>
            <a href={siteHref(demo.base, checkoutHref)} className="studio-focus studio-btn flex min-h-12 w-full items-center justify-center">
              {actionLabel}
            </a>
            <p className="text-center text-xs text-[var(--c-muted)]">{demo.mode === "live" ? "Prices include GST." : "Demo: a sample bag. Nothing is charged or sent."}</p>
          </div>
        )}
      </div>
    </div>
  );
}
