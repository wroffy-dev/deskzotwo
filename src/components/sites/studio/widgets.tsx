"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import type { Action, ImageRef } from "@/lib/sites/studio/schema";
import { Picture } from "@/components/sites/studio/art";

/**
 * The basic elements' parts that run in the visitor's browser (owner, 6 Dec 2026 — src/components/sites/studio/elements.tsx):
 * tabs, a slideshow and numbers that count up. They are given what they show already worked out on the server (links
 * resolved, words cleaned), never the whole site. In the editor (`editing`) they carry the canvas's field marks and
 * stay still: the canvas takes every click to select what was clicked.
 */

const mark = (editing: boolean, path: string) => (editing ? { "data-field": path } : {});

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ─── Tabs ──────────────────────────────────────────────────────────────────────────────────────────────────

export type TabItem = { title: string; body: string };

/** Tabs as WAI-ARIA has them: arrow keys move between tabs (Home and End to the ends), the chosen one's text shows. */
export function TabSet({ tabs, side, editing }: { tabs: TabItem[]; side: boolean; editing: boolean }) {
  const [on, setOn] = useState(0);
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.min(on, Math.max(0, tabs.length - 1));

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let to = current;
    if (next) to = (current + next + tabs.length) % tabs.length;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = tabs.length - 1;
    else return;
    e.preventDefault();
    setOn(to);
    refs.current[to]?.focus();
  }

  if (!tabs.length) return null;
  return (
    <div className={side ? "grid gap-6 @3xl:grid-cols-[minmax(10rem,16rem)_1fr] @3xl:gap-10" : "space-y-6"}>
      <div role="tablist" aria-orientation={side ? "vertical" : "horizontal"} onKeyDown={onKey} className={side ? "-mx-5 flex gap-1 overflow-x-auto px-5 @3xl:mx-0 @3xl:flex-col @3xl:overflow-visible @3xl:px-0" : "-mx-5 flex gap-1 overflow-x-auto border-b border-[var(--s-line)] px-5 @3xl:mx-0 @3xl:px-0"}>
        {tabs.map((t, i) => {
          const sel = i === current;
          return (
            <button
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${i}`}
              aria-selected={sel}
              aria-controls={`${id}-panel-${i}`}
              tabIndex={sel ? 0 : -1}
              onClick={() => setOn(i)}
              {...mark(editing, `tabs.${i}.title`)}
              className={
                side
                  ? `min-h-11 shrink-0 rounded-[var(--r)] px-4 py-2 text-left font-medium transition-colors ${sel ? "bg-[var(--s-card)] text-[var(--s-fg)]" : "text-[var(--s-muted)] hover:text-[var(--s-fg)]"}`
                  : `-mb-px min-h-11 shrink-0 border-b-2 px-4 py-2 font-medium transition-colors ${sel ? "border-[var(--s-accent)] text-[var(--s-fg)]" : "border-transparent text-[var(--s-muted)] hover:text-[var(--s-fg)]"}`
              }
            >
              {t.title}
            </button>
          );
        })}
      </div>
      {tabs.map((t, i) => (
        <div key={i} role="tabpanel" id={`${id}-panel-${i}`} aria-labelledby={`${id}-tab-${i}`} hidden={i !== current} tabIndex={0} className="rounded-[var(--r)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--s-accent)]">
          <p {...mark(editing, `tabs.${i}.body`)} className="whitespace-pre-line text-pretty text-lg leading-relaxed text-[var(--s-muted)]">
            {t.body}
          </p>
        </div>
      ))}
    </div>
  );
}

// ─── Slideshow ─────────────────────────────────────────────────────────────────────────────────────────────

export type Slide = { image: ImageRef | null; title: string; text: string; action: Action | null };

const EVERY_MS = 6000;

/**
 * Slides side by side in a strip that scrolls a slide at a time (a swipe on a phone), with Previous, Next and a dot
 * for each. Moving on by itself (if asked) waits six seconds a slide, stops while the pointer or the keyboard is in
 * it, has a Pause button (WCAG 2.2.2) and never runs for people who asked for less motion.
 */
export function Slides({ slides, autoplay, tall, editing, label }: { slides: Slide[]; autoplay: boolean; tall: boolean; editing: boolean; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const moving = autoplay && !editing && slides.length > 1;

  function go(i: number) {
    const el = track.current;
    if (!el) return;
    const to = (i + slides.length) % slides.length;
    el.scrollTo({ left: to * el.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });
  }

  useEffect(() => {
    if (!moving || paused || held || reducedMotion()) return;
    const t = window.setInterval(() => {
      const el = track.current;
      if (!el) return;
      const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
      el.scrollTo({ left: ((i + 1) % slides.length) * el.clientWidth, behavior: "smooth" });
    }, EVERY_MS);
    return () => window.clearInterval(t);
  }, [moving, paused, held, slides.length]);

  if (!slides.length) return null;
  const shape = tall ? "aspect-[4/5] @3xl:aspect-[16/9] @5xl:aspect-[21/9]" : "aspect-[4/5] @3xl:aspect-[16/9]";
  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      className="relative"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      <div
        ref={track}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((s, i) => (
          <div key={i} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}`} className={`relative w-full shrink-0 snap-start overflow-hidden bg-[var(--s-card)] ${shape}`}>
            <div {...mark(editing, `slides.${i}.image`)} className="absolute inset-0">
              <Picture image={s.image} className="h-full w-full" eager={i === 0} />
              {!s.image && editing && <span className="flex h-full w-full items-center justify-center text-sm text-[var(--s-muted)]">Choose a picture</span>}
            </div>
            {(s.title || s.text || s.action) && (
              <>
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 space-y-3 px-5 pb-14 text-white @3xl:max-w-3xl @3xl:px-12 @3xl:pb-16">
                  {s.title && (
                    <p {...mark(editing, `slides.${i}.title`)} className="studio-h text-balance text-3xl leading-tight @3xl:text-5xl">
                      {s.title}
                    </p>
                  )}
                  {s.text && (
                    <p {...mark(editing, `slides.${i}.text`)} className="whitespace-pre-line text-pretty text-white/90 @3xl:text-lg">
                      {s.text}
                    </p>
                  )}
                  {s.action && (
                    <a {...mark(editing, `slides.${i}.action`)} href={s.action.href} className="studio-btn">
                      {s.action.label}
                    </a>
                  )}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <>
          <button type="button" onClick={() => go(at - 1)} aria-label="Previous slide" className="absolute left-3 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-neutral-900 shadow transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => go(at + 1)} aria-label="Next slide" className="absolute right-3 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-neutral-900 shadow transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-1">
            {moving && (
              <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the slideshow" : "Pause the slideshow"} className="mr-1 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/60">
                {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
              </button>
            )}
            {slides.map((_, i) => (
              <button key={i} type="button" onClick={() => go(i)} aria-label={`Slide ${i + 1}`} aria-current={i === at ? "true" : undefined} className="inline-flex h-9 w-6 items-center justify-center">
                <span className={`block h-2 rounded-full transition-all ${i === at ? "w-5 bg-white" : "w-2 bg-white/60"}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Numbers that count up ─────────────────────────────────────────────────────────────────────────────────

/** "1,200+" → its prefix, number, suffix and how the number is written, or null when it isn't a number to count. */
function parseCount(value: string): { prefix: string; n: number; decimals: number; group: "none" | "en-US" | "en-IN"; suffix: string } | null {
  const m = /^([^\d]*)(\d[\d,]*(?:\.\d+)?)(.*)$/.exec(value);
  if (!m) return null;
  const digits = m[2]!;
  const n = Number(digits.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 1e12) return null;
  const decimals = digits.includes(".") ? digits.split(".")[1]!.length : 0;
  const whole = digits.split(".")[0]!;
  const group = !whole.includes(",") ? "none" : /^\d{1,2}(,\d{2})*,\d{3}$/.test(whole) && whole.length > 7 ? "en-IN" : "en-US";
  return { prefix: m[1]!, n, decimals, group, suffix: m[3]! };
}

/**
 * A number written as the business wrote it ("1,200+", "98%"), counting up from nothing the first time it comes into
 * view. The page is served with the number as written, so search engines, readers without scripts and screen readers
 * always have it; only a number still below the fold when the page opens counts, and never for people who asked for
 * less motion.
 */
export function CountUp({ value, enabled }: { value: string; enabled: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    // React's own text node, changed in place (never replaced), so React keeps updating the same node.
    const text = el?.firstChild;
    if (!el || !(text instanceof Text)) return;
    text.nodeValue = value;
    const parsed = parseCount(value);
    if (!enabled || !parsed || reducedMotion() || typeof IntersectionObserver === "undefined") return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    const fmt = (x: number) => (parsed.group === "none" ? x.toFixed(parsed.decimals) : x.toLocaleString(parsed.group, { minimumFractionDigits: parsed.decimals, maximumFractionDigits: parsed.decimals }));
    text.nodeValue = `${parsed.prefix}${fmt(0)}${parsed.suffix}`;
    let frame = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 1400);
        const eased = 1 - Math.pow(1 - t, 3);
        text.nodeValue = t < 1 ? `${parsed.prefix}${fmt(parsed.n * eased)}${parsed.suffix}` : value;
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, enabled]);
  return (
    <>
      <span ref={ref} aria-hidden="true">
        {value}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}
