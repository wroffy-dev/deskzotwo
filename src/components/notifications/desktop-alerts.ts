"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Desktop notifications in this browser (owner, 2 Dec 2026): the browser's permission, and this browser's own switch
 * on top of it — "off" silences them here without revoking the permission. One switch for chat and for the bell; which
 * kinds a person wants is theirs everywhere (src/lib/notifications/desktop-rules.ts). The key is chat's from before, so
 * a browser that turned chat alerts off keeps them off.
 */
const ALERTS_KEY = "deskzo.chat.alerts";
const ALERTS_CHANGED = "deskzo.chat.alerts-changed";
/** When the "notifications are off" banner was closed here: it stays away for a week. */
const BANNER_KEY = "deskzo.desktop-alerts.banner-closed";
const BANNER_QUIET_MS = 7 * 86_400_000;

export type DesktopAlerts = "unsupported" | "ask" | "on" | "off" | "blocked";

export function desktopAlertsState(): DesktopAlerts {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission === "default") return "ask";
  try {
    return window.localStorage.getItem(ALERTS_KEY) === "off" ? "off" : "on";
  } catch {
    return "on";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(ALERTS_CHANGED, onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener("focus", onChange);
  return () => {
    window.removeEventListener(ALERTS_CHANGED, onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener("focus", onChange);
  };
}

const changed = () => window.dispatchEvent(new Event(ALERTS_CHANGED));

/** Told when this browser's switch or permission may have changed — for src/components/notifications/web-push-sync.tsx. */
export const watchDesktopAlerts = subscribe;

/**
 * Whether the server pushes to this browser (owner, 4 Dec 2026): set once its subscription is saved, cleared when it
 * is dropped. While set, the bell's and chat's pop-ups come from the service worker, even with Deskzo closed.
 */
const WEB_PUSH_KEY = "deskzo.web-push";

export function webPushActiveHere(): boolean {
  try {
    return window.localStorage.getItem(WEB_PUSH_KEY) === "on";
  } catch {
    return false;
  }
}

export function markWebPushHere(on: boolean) {
  try {
    if (on) window.localStorage.setItem(WEB_PUSH_KEY, "on");
    else window.localStorage.removeItem(WEB_PUSH_KEY);
  } catch {
    // Storage off: the pop-ups from the page go on as before, and a push may show beside one.
  }
  changed();
}

/** Turns them on here: asks the browser the first time, or lifts this browser's own "off". */
export function turnOnDesktopAlerts(): Promise<DesktopAlerts> {
  const now = desktopAlertsState();
  if (now === "ask") return Notification.requestPermission().then(() => (changed(), desktopAlertsState()));
  try {
    window.localStorage.removeItem(ALERTS_KEY);
  } catch {
    // Storage off: the browser's permission alone decides.
  }
  changed();
  return Promise.resolve(desktopAlertsState());
}

export function turnOffDesktopAlerts() {
  try {
    window.localStorage.setItem(ALERTS_KEY, "off");
  } catch {
    // Storage off: nothing to remember it in; the permission still stands.
  }
  changed();
}

/** Desktop alerts in this browser, and the one switch for them: asks the browser the first time. */
export function useDesktopAlerts(): { state: DesktopAlerts; toggle: () => void } {
  const state = useSyncExternalStore(subscribe, desktopAlertsState, () => "unsupported" as const);
  const toggle = useCallback(() => {
    const now = desktopAlertsState();
    if (now === "on") turnOffDesktopAlerts();
    else if (now === "ask" || now === "off") void turnOnDesktopAlerts();
  }, []);
  return { state, toggle };
}

function bannerClosedRecently(): boolean {
  try {
    const at = Number(window.localStorage.getItem(BANNER_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < BANNER_QUIET_MS;
  } catch {
    return false;
  }
}

/** Whether the "notifications are off" banner shows here: they're off or blocked in this browser, and it wasn't closed this week. */
export function useDesktopBanner(): { show: boolean; state: DesktopAlerts; close: () => void } {
  const state = useSyncExternalStore(subscribe, desktopAlertsState, () => "unsupported" as const);
  const closed = useSyncExternalStore(subscribe, bannerClosedRecently, () => true);
  const close = useCallback(() => {
    try {
      window.localStorage.setItem(BANNER_KEY, String(Date.now()));
    } catch {
      // Storage off: it comes back on the next page.
    }
    changed();
  }, []);
  return { show: !closed && (state === "ask" || state === "off" || state === "blocked"), state, close };
}

/** Whether Deskzo is behind something else right now: the only time a desktop notification is worth showing. */
export function deskzoInBackground(): boolean {
  return document.visibilityState !== "visible" || !document.hasFocus();
}

/**
 * One desktop notification, if this browser allows them. `tag` makes two tabs show one, not two. A click brings
 * Deskzo forward and runs `onOpen`. Some browsers only allow them from a service worker: then nothing shows.
 */
export function showDesktopAlert(input: { title: string; body?: string; tag: string; silent: boolean; onOpen?: () => void; alsoPushed?: boolean }): boolean {
  if (desktopAlertsState() !== "on") return false;
  // The server pushes this one to this browser too (src/lib/notifications/web-push.ts): its service worker shows it,
  // so it isn't shown twice.
  if (input.alsoPushed && webPushActiveHere()) return true;
  try {
    // `renotify`: a second message in the same chat pops up again, rather than quietly replacing the first one.
    const options: NotificationOptions & { renotify?: boolean } = { body: input.body, tag: input.tag, silent: input.silent, icon: "/api/pwa/icon/192", renotify: true };
    const alert = new Notification(input.title, options);
    alert.onclick = () => {
      window.focus();
      alert.close();
      input.onOpen?.();
    };
    return true;
  } catch {
    return false;
  }
}
