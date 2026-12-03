"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * A board's height that reaches down to just above the window's bottom (owner, 2 Dec 2026): measured from where the board
 * starts, and again whenever the window or anything above it changes size — a figures strip folding, a banner appearing
 * — so it never stops short or runs past. Null until measured; the element's CSS height holds until then.
 *
 * The caller gives the element `-mb-4`, so the page's own bottom padding doesn't make the page scroll.
 */
export function useFitToWindow(ref: RefObject<HTMLElement | null>, gap = 16, min = 320): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measured at once, not on the next animation frame: a tab in the background gets none, and would never fit.
    const fit = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(min, Math.round(window.innerHeight - top - gap));
      setHeight((h) => (h === next ? h : next));
    };
    fit();
    window.addEventListener("resize", fit);
    // What sits above the board changing size moves the board: the page's main area, watched as a whole.
    const observer = new ResizeObserver(fit);
    const main = el.closest("main") ?? document.body;
    for (const child of Array.from(main.children)) observer.observe(child);
    observer.observe(main);
    return () => {
      window.removeEventListener("resize", fit);
      observer.disconnect();
    };
  }, [ref, gap, min]);
  return height;
}
