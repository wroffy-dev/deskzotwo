/**
 * Website › Settings' coming-soon or maintenance screen, and Website › Features' keys, as plain values: shared by the
 * settings form in the browser and src/lib/sites/site-switches.ts, which keeps them.
 */

export const OFFLINE_MODES = ["soon", "maintenance"] as const;
export type OfflineMode = (typeof OFFLINE_MODES)[number];
export type Offline = { mode: OfflineMode; heading: string; text: string };

/** What each screen says when the business writes nothing of its own. */
export const OFFLINE_WORDS: Record<OfflineMode, { heading: string; text: string }> = {
  soon: { heading: "Coming soon", text: "Our new website is nearly ready. Until then, call or write to us." },
  maintenance: { heading: "Back in a little while", text: "We're making a few changes to the website. Please come back soon." },
};

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(CONTROL, "").trim().slice(0, max) : "");

/** An offline setting as stored or sent, cleaned; null when the site is open. */
export function cleanOffline(raw: unknown): Offline | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const mode = OFFLINE_MODES.find((m) => m === o.mode);
  return mode ? { mode, heading: text(o.heading, 100), text: text(o.text, 400) } : null;
}

/** The words a visitor sees: the business's own, or the screen's. */
export function offlineWords(o: Offline): { heading: string; text: string } {
  return { heading: o.heading || OFFLINE_WORDS[o.mode].heading, text: o.text || OFFLINE_WORDS[o.mode].text };
}

const KEY = /^[a-zA-Z][a-zA-Z0-9]{1,39}$/;

export function cleanFeatureKeys(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((k): k is string => typeof k === "string" && KEY.test(k)))].slice(0, 200).sort() : [];
}

/**
 * Website › Settings' orders and bookings (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders.ts): whether the
 * published website takes orders (a shop's checkout, a bakery's pickup order) and appointment requests, and whether it
 * offers paying online through the workspace's own payment gateway. All off until the owner switches them on: until
 * then the checkout and the booking journey say how to order or book instead.
 */
export type SiteTakes = { orders: boolean; bookings: boolean; onlinePay: boolean };
export const TAKES_NOTHING: SiteTakes = { orders: false, bookings: false, onlinePay: false };

export function cleanTakes(raw: unknown): SiteTakes {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return TAKES_NOTHING;
  const o = raw as Record<string, unknown>;
  const orders = o.orders === true;
  return { orders, bookings: o.bookings === true, onlinePay: orders && o.onlinePay === true };
}
