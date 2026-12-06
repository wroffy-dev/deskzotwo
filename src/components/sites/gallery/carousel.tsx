"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Children, isValidElement, useRef, useState, type ReactNode } from "react";

/**
 * A row of slides, one at a time, that a visitor swipes or steps through with the arrows. The slides are drawn on the
 * server and passed in; this only scrolls between them. A slide out of view is `inert`, so the keyboard reaches only
 * the one shown, and the arrows are the way to the next. Smooth scrolling only when the visitor hasn't asked for less motion.
 */
export function Carousel({ title, label, children }: { title: ReactNode; label: string; children: ReactNode }) {
  const slides = Children.toArray(children);
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  const onScroll = () => {
    const el = track.current;
    if (el) setAt(Math.min(slides.length - 1, Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))));
  };
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const to = Math.min(slides.length - 1, Math.max(0, i));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: to * el.clientWidth, behavior: still ? "auto" : "smooth" });
    setAt(to);
  };
  const arrow = "inline-flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-surface text-text shadow-sm transition-colors hover:bg-surface-sunken disabled:cursor-default disabled:opacity-40 disabled:hover:bg-surface";

  return (
    <section aria-roledescription="carousel" aria-label={label} className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        {title}
        {slides.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="mr-1 text-sm tabular-nums text-muted" aria-live="polite">
              {at + 1} of {slides.length}
            </span>
            <button type="button" className={arrow} onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous template">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" className={arrow} onClick={() => go(at + 1)} disabled={at === slides.length - 1} aria-label="Next template">
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div ref={track} onScroll={onScroll} className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {slides.map((slide, i) => (
          <div
            key={isValidElement(slide) && slide.key != null ? slide.key : i}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}`}
            inert={i !== at}
            className="w-full shrink-0 snap-start"
          >
            {slide}
          </div>
        ))}
      </div>
    </section>
  );
}
