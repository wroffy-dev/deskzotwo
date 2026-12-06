"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Popup } from "@/lib/sites/studio/schema";

/**
 * What a version-2 site does in the visitor's browser beyond its sections (owner, 6 Dec 2026, as Elementor's): a
 * background video, sections coming into view, the cookie notice and popups. None of it runs in the editor.
 *
 * Each waits for the browser: the server draws the page without it, so nothing differs when it hydrates, and a visitor
 * whose browser runs no script still gets every word.
 */

// ─── Media queries, read without a render of their own ─────────────────────────────────────────────────────

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", on);
      return () => m.removeEventListener("change", on);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const CALM = "(prefers-reduced-motion: reduce)";

// ─── Background video ─────────────────────────────────────────────────────────────────────────────────────

/**
 * A YouTube or Vimeo video playing silently behind a section, cropped to fill it. Only on screens from a tablet up and
 * for people who haven't asked for less motion: elsewhere the section's background picture stands in.
 */
export function BgVideo({ src, title }: { src: string; title: string }) {
  const wide = useMedia("(min-width: 768px)");
  const calm = useMedia(CALM);
  if (!wide || calm) return null;
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden [container-type:size]">
      <iframe
        src={src}
        title={title}
        tabIndex={-1}
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border-0"
        style={{ width: "max(100cqw, 177.78cqh)", height: "max(100cqh, 56.25cqw)" }}
      />
    </div>
  );
}

// ─── Sections coming into view ─────────────────────────────────────────────────────────────────────────────

/**
 * Marks each section with an entrance (`data-motion`) as shown once it is a little way into view, so studio.css
 * moves it in. The root says it is ready first: until then, and without script, every section is simply there.
 */
export function MotionWatcher() {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = here.current?.closest<HTMLElement>(".studio-root");
    if (!root || typeof IntersectionObserver === "undefined" || window.matchMedia(CALM).matches) return;
    const items = root.querySelectorAll<HTMLElement>("[data-motion]");
    if (items.length === 0) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.shown = "";
          seen.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    root.dataset.motionReady = "";
    items.forEach((el) => seen.observe(el));
    return () => {
      seen.disconnect();
      delete root.dataset.motionReady;
    };
  }, []);
  return <span ref={here} hidden />;
}

/**
 * A background slideshow (owner, 6 Dec 2026): the pictures drawn in `.studio-slide` layers, the first showing; this
 * shows the next every few seconds. Not for people who asked for less motion, and paused while the tab is hidden.
 */
export function SlideTimer({ every = 6000 }: { every?: number }) {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = here.current?.parentElement;
    if (!box || window.matchMedia(CALM).matches) return;
    const slides = [...box.querySelectorAll<HTMLElement>(":scope > .studio-slide")];
    if (slides.length < 2) return;
    let at = 0;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      slides[at]!.style.opacity = "0";
      at = (at + 1) % slides.length;
      slides[at]!.style.opacity = "1";
    }, every);
    return () => {
      window.clearInterval(timer);
      slides.forEach((s, i) => (s.style.opacity = i === 0 ? "1" : "0"));
    };
  }, [every]);
  return <span ref={here} hidden />;
}

/**
 * A section that stays at the top waits under the header when the header stays too: this keeps the header's height in
 * `--studio-header-h` on the site's root while such a section is on the page.
 */
export function HeaderOffset() {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = here.current?.closest<HTMLElement>(".studio-root");
    const header = root?.querySelector<HTMLElement>("[data-studio-header]");
    if (!root || !header || getComputedStyle(header).position !== "sticky") return;
    const watch = new ResizeObserver(() => root.style.setProperty("--studio-header-h", `${header.offsetHeight}px`));
    watch.observe(header);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--studio-header-h");
    };
  }, []);
  return <span ref={here} hidden />;
}

// ─── Remembered on the visitor's device ───────────────────────────────────────────────────────────────────

const CHANGED = "deskzo-site-memory";

function remembered(store: "local" | "session", key: string): boolean {
  try {
    return (store === "local" ? window.localStorage : window.sessionStorage).getItem(key) === "1";
  } catch {
    return false;
  }
}

function remember(store: "local" | "session", key: string) {
  try {
    (store === "local" ? window.localStorage : window.sessionStorage).setItem(key, "1");
  } catch {
    // Storage switched off: it is asked again next time, which is all that is lost.
  }
  window.dispatchEvent(new Event(CHANGED));
}

// ─── Cookie notice ────────────────────────────────────────────────────────────────────────────────────────

/** The notice along the bottom of the page until the visitor says OK, then never again on this device. */
export function CookieBar({ storeKey, text, policy }: { storeKey: string; text: string; policy: string | null }) {
  const key = `${storeKey}:cookies`;
  const agreed = useSyncExternalStore(
    (on) => {
      window.addEventListener(CHANGED, on);
      window.addEventListener("storage", on);
      return () => {
        window.removeEventListener(CHANGED, on);
        window.removeEventListener("storage", on);
      };
    },
    () => remembered("local", key),
    () => true,
  );
  if (agreed) return null;
  // While it shows, the chat button waits above it (chrome.tsx reads the height).
  const lift = (el: HTMLDivElement | null) => {
    if (!el) return;
    const root = document.documentElement.style;
    const watch = new ResizeObserver(() => root.setProperty("--studio-cookie-h", `${el.offsetHeight}px`));
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.removeProperty("--studio-cookie-h");
    };
  };
  return (
    <div ref={lift} role="region" aria-label="Cookies" className="studio-tone fixed inset-x-0 bottom-0 z-50 border-t border-[var(--c-line)] bg-[var(--c-bg)] text-[var(--c-text)] shadow-[0_-8px_30px_rgba(0,0,0,0.12)]">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-4 @3xl:flex-row @3xl:items-center @3xl:justify-between">
        <p className="text-sm leading-relaxed">
          {text}{" "}
          {policy && (
            <a href={policy} className="font-medium underline underline-offset-4">
              Read more
            </a>
          )}
        </p>
        <button type="button" className="studio-btn !min-h-11 shrink-0" onClick={() => remember("local", key)}>
          OK
        </button>
      </div>
    </div>
  );
}

// ─── Popups ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One popup: its words are drawn with the page (`children`); this opens them as a dialog when its moment comes — after
 * its delay, half way down the page, or as the pointer leaves the top of the window (half way down on a touch screen,
 * which has no pointer to leave). In the middle it is a modal dialog (Esc, or a click outside, closes it); in a corner or
 * along the bottom it leaves the page usable. Once seen it isn't shown again for as long as `repeat` says, except in the
 * owner's preview (`always`), where it is there to be checked.
 */
export function PopupShell({ popup, storeKey, always, label, children }: { popup: Popup; storeKey: string; always: boolean; label: string; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = box.current;
    if (!dialog) return;
    const key = `${storeKey}:popup:${popup.id}`;
    const store = popup.repeat === "once" ? "local" : "session";
    if (!always && popup.repeat !== "always" && remembered(store, key)) return;
    let done = false;
    const open = () => {
      if (done || dialog.open) return;
      // One at a time: a popup already open keeps the screen.
      if (document.querySelector("dialog.studio-popup[open]")) return;
      done = true;
      stop();
      if (popup.look === "centre") dialog.showModal();
      else dialog.show();
      if (!always && popup.repeat !== "always") remember(store, key);
    };
    const halfway = () => {
      const scrolled = window.scrollY + window.innerHeight;
      if (scrolled >= document.documentElement.scrollHeight * 0.5) open();
    };
    const leaving = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY <= 0) open();
    };
    let timer: number | undefined;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const when = popup.when === "exit" && touch ? "scroll" : popup.when;
    if (when === "delay") timer = window.setTimeout(open, Number(popup.delay) * 1000);
    if (when === "scroll") window.addEventListener("scroll", halfway, { passive: true });
    if (when === "exit") document.addEventListener("mouseout", leaving);
    function stop() {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("scroll", halfway);
      document.removeEventListener("mouseout", leaving);
    }
    return stop;
  }, [popup.id, popup.when, popup.delay, popup.repeat, popup.look, storeKey, always]);

  const place = popup.look === "centre" ? "studio-popup-centre" : popup.look === "corner" ? "studio-popup-corner" : "studio-popup-bar";
  return (
    <dialog
      ref={box}
      aria-label={label}
      className={`studio-popup ${place}`}
      onClick={(e) => {
        // A click on the dimmed page around a box in the middle closes it.
        if (e.target === e.currentTarget && popup.look === "centre") e.currentTarget.close();
      }}
    >
      <div className="relative">
        <button type="button" onClick={() => box.current?.close()} className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--c-bg)]/85 text-[var(--c-text)] hover:bg-[var(--c-bg)]" aria-label="Close">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        {children}
      </div>
    </dialog>
  );
}
