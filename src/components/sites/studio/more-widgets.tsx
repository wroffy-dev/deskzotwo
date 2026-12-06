"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Link2, Mail, Play } from "lucide-react";

/**
 * The More group's parts that run in the visitor's browser (src/components/sites/studio/more-elements.tsx): a countdown,
 * changing words in a heading, the points on a picture, share buttons and a video playlist. Like ./widgets.tsx, they
 * are given what they show already worked out on the server (links resolved, words cleaned, players' addresses made),
 * and in the editor (`editing`) they carry the canvas's field marks and sit still.
 */

const mark = (editing: boolean, path: string) => (editing ? { "data-field": path } : {});

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const never = () => () => {};

// ─── Countdown ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One clock for every countdown on the page, in whole seconds, ticking while one is shown. `useSyncExternalStore` reads
 * it; the server's reading is null, so the page is served without a ticking value and hydrates without a mismatch.
 */
const clock = { now: 0, timer: 0, listeners: new Set<() => void>() };

function subscribeClock(listener: () => void) {
  clock.listeners.add(listener);
  if (clock.listeners.size === 1) {
    clock.now = Math.floor(Date.now() / 1000);
    clock.timer = window.setInterval(() => {
      clock.now = Math.floor(Date.now() / 1000);
      clock.listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    clock.listeners.delete(listener);
    if (!clock.listeners.size) window.clearInterval(clock.timer);
  };
}
const readClock = () => (clock.listeners.size ? clock.now : Math.floor(Date.now() / 1000));
/** In the editor the countdown stands still: the minute it was drawn in. */
const readMinute = () => Math.floor(Date.now() / 60_000) * 60;
const serverNull = () => null;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The time left as a person would say it, to the nearest unit that matters: "3 days, 4 hours left". */
export function leftInWords(ms: number): string {
  const min = Math.floor(ms / 60_000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return `${plural(d, "day")}${h ? `, ${plural(h, "hour")}` : ""} left`;
  if (h) return `${plural(h, "hour")}${m ? `, ${plural(m, "minute")}` : ""} left`;
  if (m) return `${plural(m, "minute")} left`;
  return "Less than a minute left";
}

const UNITS = ["Days", "Hours", "Minutes", "Seconds"] as const;

/**
 * Days, hours, minutes and seconds to `end`, then the message once it has come. The numbers are hidden from screen
 * readers, which read one sentence instead ("3 days, 4 hours left") that changes no more than once a minute and is
 * never announced on its own. Served with dashes and the date it counts to, for readers without scripts.
 */
export function Countdown({ end, until, over, cards, editing, justify }: { end: number; until: string; over: string; cards: boolean; editing: boolean; justify: string }) {
  const now = useSyncExternalStore<number | null>(editing ? never : subscribeClock, editing ? readMinute : readClock, serverNull);
  const left = now === null ? null : Math.max(0, end - now * 1000);
  const done = left === 0;
  if (done && over)
    return (
      <p {...mark(editing, "over")} className="studio-h whitespace-pre-line text-balance text-2xl @3xl:text-3xl">
        {over}
      </p>
    );
  const s = left === null ? null : Math.floor(left / 1000);
  const values = s === null ? null : [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
  return (
    <div className="space-y-4">
      <p className="sr-only">{left === null ? "" : done ? "The time has come." : leftInWords(left)}</p>
      <div {...mark(editing, "endsAt")} aria-hidden="true" className={`flex flex-wrap gap-3 @3xl:gap-5 ${justify}`}>
        {UNITS.map((unit, i) => (
          <div key={unit} className={`flex min-w-[4.5rem] flex-col items-center gap-1 @3xl:min-w-[6.5rem] ${cards ? "rounded-[var(--r)] bg-[var(--s-card)] px-3 py-4 @3xl:px-5 @3xl:py-6" : "px-1"}`}>
            <span className={`studio-h tabular-nums leading-none [font-variant-numeric:tabular-nums_lining-nums] ${cards ? "text-4xl @3xl:text-5xl" : "text-5xl text-[var(--s-accent)] @3xl:text-7xl"}`}>{values ? String(values[i]).padStart(2, "0") : "––"}</span>
            <span className="text-xs uppercase tracking-[0.14em] text-[var(--s-muted)]">{unit}</span>
          </div>
        ))}
      </div>
      {!done && <p className="text-sm text-[var(--s-muted)]">Until {until}</p>}
      {editing && !done && over && (
        <p {...mark(editing, "over")} className="text-sm text-[var(--s-muted)] opacity-70">
          Then: {over}
        </p>
      )}
    </div>
  );
}

// ─── Changing words ────────────────────────────────────────────────────────────────────────────────────────

const FADE_MS = 2600;
const TYPE_MS = 70;
/** Typed out: a word stays whole for HOLD ticks, is rubbed out a letter a tick, then after GAP the next is typed. */
const HOLD = 32;
const GAP = 5;
/** How many times round the words go before stopping on the first, so the heading doesn't move for ever (WCAG 2.2.2). */
const ROUNDS = 3;

function typedAt(words: string[], t: number): { i: number; n: number } {
  let i = 0;
  let rest = t;
  for (let guard = 0; guard < 1000; guard++) {
    const word = words[i]!;
    if (rest < HOLD) return { i, n: word.length };
    rest -= HOLD;
    if (rest < word.length) return { i, n: word.length - rest - 1 };
    rest -= word.length;
    const j = (i + 1) % words.length;
    if (rest < GAP) return { i: j, n: 0 };
    rest -= GAP;
    if (rest < words[j]!.length) return { i: j, n: rest + 1 };
    rest -= words[j]!.length;
    i = j;
  }
  return { i: 0, n: words[0]!.length };
}

/**
 * The words that change in an animated heading, one at a time, faded in or typed out. Served with the first word whole;
 * goes round three times and stops on it; never moves in the editor or for people who asked for less motion (the
 * heading shows them every word at once instead). The longest word keeps its room, so the rest of the heading stays put.
 */
export function ChangingWords({ words, effect, look, editing }: { words: string[]; effect: "fade" | "type"; look: string; editing: boolean }) {
  const [t, setT] = useState(0);
  const moving = !editing && words.length > 1;
  const typing = effect === "type";
  // The words as one value, so the timer restarts only when they change, not each time the list is handed over again.
  const said = words.join("\n");

  useEffect(() => {
    if (!moving || reducedMotion()) return;
    const each = said.split("\n").map((w) => w.length);
    const cycle = typing ? each.reduce((sum, len, i) => sum + HOLD + len + GAP + each[(i + 1) % each.length]!, 0) : each.length;
    const last = cycle * ROUNDS;
    let n = 0;
    const timer = window.setInterval(
      () => {
        n += 1;
        setT(n >= last ? 0 : n);
        if (n >= last) window.clearInterval(timer);
      },
      typing ? TYPE_MS : FADE_MS,
    );
    return () => window.clearInterval(timer);
  }, [moving, typing, said]);

  const at = typing ? typedAt(words, t) : { i: t % Math.max(1, words.length), n: Infinity };
  return (
    <span {...mark(editing, "words")} className="inline-grid">
      {words.map((w, i) => {
        const on = i === at.i;
        if (!on)
          return (
            <span key={i} className={`invisible [grid-area:1/1] ${look}`}>
              {w}
            </span>
          );
        return (
          <span key={typing ? i : `${i}-${t}`} className={`[grid-area:1/1] ${typing ? "" : "motion-safe:[animation:studio-fade_0.7s_ease-out]"}`}>
            <span className={look}>{typing ? w.slice(0, at.n) : w}</span>
            {typing && moving && <span className="ml-[0.04em] inline-block h-[0.85em] w-[0.06em] translate-y-[0.08em] bg-current" />}
          </span>
        );
      })}
    </span>
  );
}

// ─── Points on a picture ───────────────────────────────────────────────────────────────────────────────────

export type Spot = { n: number; label: string; text: string; x: number; y: number; i: number };

/**
 * The numbered points over a picture: buttons at least 44 px across, each opening its label and text beside it (one at
 * a time; Escape or a click elsewhere closes it). The same points are listed under the picture, which is what screen
 * readers and touch screens without a steady hand can always use.
 */
export function SpotMarkers({ spots, editing }: { spots: Spot[]; editing: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node | null)) setOpen(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape" || open === null) return;
    e.preventDefault();
    const at = open;
    setOpen(null);
    box.current?.querySelector<HTMLButtonElement>(`[data-spot="${at}"]`)?.focus();
  }

  return (
    <div ref={box} onKeyDown={onKey} className="pointer-events-none absolute inset-0">
      {spots.map((s) => {
        const shown = open === s.n && !editing;
        const vertical = s.y > 55 ? "bottom-full mb-1" : "top-full mt-1";
        const across = s.x < 25 ? "left-0" : s.x > 75 ? "right-0" : "left-1/2 -translate-x-1/2";
        return (
          <div key={s.n} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${s.x}%`, top: `${s.y}%`, zIndex: shown ? 2 : 1 }}>
            <button
              type="button"
              data-spot={s.n}
              {...mark(editing, `spots.${s.i}.label`)}
              aria-expanded={shown}
              aria-controls={shown ? `${id}-${s.n}` : undefined}
              aria-label={`Point ${s.n}: ${s.label}`}
              onClick={() => setOpen((o) => (o === s.n ? null : s.n))}
              className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full"
            >
              <span aria-hidden="true" className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums shadow-md ring-2 ring-white transition-transform ${shown ? "scale-110 bg-[var(--s-fg)] text-[var(--s-bg)]" : "bg-[var(--s-accent)] text-[var(--s-on-accent)]"}`}>
                {s.n}
              </span>
            </button>
            {shown && (
              <div id={`${id}-${s.n}`} className={`pointer-events-auto absolute w-60 max-w-[70cqw] rounded-[var(--r)] bg-[var(--s-bg)] p-4 text-left text-[var(--s-fg)] shadow-xl ring-1 ring-[var(--s-line)] ${vertical} ${across}`}>
                <p className="font-semibold">{s.label}</p>
                {s.text && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[var(--s-muted)]">{s.text}</p>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Share buttons ─────────────────────────────────────────────────────────────────────────────────────────

export type ShareNetwork = "whatsapp" | "facebook" | "x" | "linkedin" | "email" | "copyLink";

const SHARE_NAME: Record<ShareNetwork, string> = { whatsapp: "WhatsApp", facebook: "Facebook", x: "X", linkedin: "LinkedIn", email: "Email", copyLink: "Copy link" };

/** Each network's mark in letters, as the Social links element draws them: their logos are their trademarks. */
function ShareMark({ network }: { network: ShareNetwork }) {
  if (network === "email") return <Mail className="h-[1.1em] w-[1.1em]" aria-hidden="true" />;
  if (network === "copyLink") return <Link2 className="h-[1.1em] w-[1.1em]" aria-hidden="true" />;
  const letters = { whatsapp: "WA", facebook: "f", x: "X", linkedin: "in" }[network];
  return (
    <span aria-hidden="true" className="font-bold leading-none tracking-tight">
      {letters}
    </span>
  );
}

/** The networks' own share pages, with nothing of theirs on the site: plain links, opened in a new tab. */
function shareHref(network: Exclude<ShareNetwork, "copyLink">, url: string, title: string): string {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  switch (network) {
    case "whatsapp":
      return `https://wa.me/?text=${encodeURIComponent(title ? `${title} ${url}` : url)}`;
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
    case "x":
      return `https://twitter.com/intent/tweet?url=${u}${title ? `&text=${t}` : ""}`;
    case "linkedin":
      return `https://www.linkedin.com/sharing/share-offsite/?url=${u}`;
    case "email":
      return `mailto:?subject=${t}&body=${u}`;
  }
}

/** The page's address without its query or #part (which may hold a preview's or a campaign's tokens), and its title. */
const readAddress = () => `${window.location.origin}${window.location.pathname}`;
const readTitle = () => document.title;

/**
 * Share buttons for the page the visitor is on. Its address is only known in the browser, so the server draws the
 * buttons without one and they become links once the page has loaded; in the editor they stay as drawings.
 */
export function ShareBar({ networks, names, editing, justify, align }: { networks: ShareNetwork[]; names: boolean; editing: boolean; justify: string; align: string }) {
  const url = useSyncExternalStore<string | null>(never, editing ? serverNull : readAddress, serverNull);
  const title = useSyncExternalStore<string | null>(never, editing ? serverNull : readTitle, serverNull) ?? "";
  const [copied, setCopied] = useState<"" | "done" | "failed">("");

  function copy() {
    if (!url) return;
    const said = (v: "done" | "failed") => {
      setCopied(v);
      window.setTimeout(() => setCopied(""), 4000);
    };
    if (!navigator.clipboard) return said("failed");
    navigator.clipboard.writeText(url).then(
      () => said("done"),
      () => said("failed"),
    );
  }

  const look = names
    ? "inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--s-line)] px-4 text-sm font-medium transition-colors hover:border-[var(--s-accent)] hover:text-[var(--s-accent)]"
    : "inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--s-accent)] text-sm text-[var(--s-on-accent)] transition-opacity hover:opacity-85";
  return (
    <div>
      <ul className={`flex flex-wrap gap-3 ${justify}`}>
        {networks.map((n) => {
          const name = SHARE_NAME[n];
          const inside = (
            <>
              <ShareMark network={n} />
              {names ? <span>{name}</span> : <span className="sr-only">{n === "copyLink" ? name : `Share on ${name}`}</span>}
            </>
          );
          if (n === "copyLink")
            return (
              <li key={n}>
                <button type="button" onClick={copy} disabled={!url && !editing} className={`${look} disabled:cursor-default`}>
                  {inside}
                </button>
              </li>
            );
          const href = url ? shareHref(n, url, title) : undefined;
          const away = n !== "email";
          return (
            <li key={n}>
              <a href={href} className={look} {...(href && away ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                {inside}
                {names && <span className="sr-only"> (share this page{away ? ", opens in a new tab" : ""})</span>}
                {!names && away && <span className="sr-only"> (opens in a new tab)</span>}
              </a>
            </li>
          );
        })}
      </ul>
      <p role="status" className={`mt-3 min-h-5 text-sm text-[var(--s-muted)] ${align}`}>
        {copied === "done" ? "Link copied." : copied === "failed" ? "The link couldn't be copied. Copy it from the address bar." : ""}
      </p>
    </div>
  );
}

// ─── Video playlist ────────────────────────────────────────────────────────────────────────────────────────

export type PlaylistVideo = { i: number; title: string; embed: string | null; provider: "youtube" | "vimeo" | null };

const PROVIDER = { youtube: "YouTube", vimeo: "Vimeo" } as const;

/**
 * One player and the list to choose from: the first video is loaded (not played) with the page; one a visitor picks
 * plays at once, since they asked for it. In the editor the player has a cover over it, like the Video element's.
 */
export function Playlist({ videos, side, editing }: { videos: PlaylistVideo[]; side: boolean; editing: boolean }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const current = videos[Math.min(at, videos.length - 1)];
  if (!current) return null;
  const player = (
    <div {...mark(editing, `videos.${current.i}.video`)} className="relative aspect-video overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)]">
      {current.embed ? (
        <iframe
          key={current.i}
          src={picked ? `${current.embed}&autoplay=1` : current.embed}
          title={`${current.title || "Video"} (${PROVIDER[current.provider ?? "youtube"]} video)`}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[var(--s-muted)]">Paste a YouTube or Vimeo address under Content.</span>
      )}
      {editing && <div aria-hidden="true" className="absolute inset-0" />}
    </div>
  );
  const choices =
    videos.length > 1 ? (
      <div className={side ? "@3xl:relative" : ""}>
        <ol aria-label="Videos" className={`space-y-1 ${side ? "@3xl:absolute @3xl:inset-0 @3xl:overflow-y-auto @3xl:pr-1" : "grid gap-1 @3xl:grid-cols-2"}`}>
          {videos.map((v, k) => {
            const on = k === Math.min(at, videos.length - 1);
            return (
              <li key={v.i}>
                <button
                  type="button"
                  {...mark(editing, `videos.${v.i}.title`)}
                  aria-current={on ? "true" : undefined}
                  onClick={() => {
                    setAt(k);
                    setPicked(true);
                  }}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-[var(--r)] px-3 py-2 text-left transition-colors ${on ? "bg-[var(--s-card)] font-semibold" : "hover:bg-[var(--s-card)]"}`}
                >
                  <span aria-hidden="true" className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${on ? "bg-[var(--s-accent)] text-[var(--s-on-accent)]" : "bg-[var(--s-card)] text-[var(--s-muted)]"}`}>
                    <Play className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">
                    {v.title || `Video ${k + 1}`}
                    {!v.embed && <span className="block text-xs font-normal text-[var(--s-muted)]">Needs a YouTube or Vimeo address</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    ) : null;
  return (
    <div className={side && choices ? "grid gap-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "space-y-6"}>
      {player}
      {choices}
    </div>
  );
}
