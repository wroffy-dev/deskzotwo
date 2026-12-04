"use client";

import { useEffect } from "react";
import { forgetWebPush, saveWebPush, testWebPush, webPushKey } from "@/actions/notification";
import { desktopAlertsState, markWebPushHere, watchDesktopAlerts, type DesktopAlerts } from "@/components/notifications/desktop-alerts";

/**
 * Notifications with Deskzo closed, in this browser (owner, 4 Dec 2026 — src/lib/notifications/web-push.ts): while
 * desktop notifications are on here, this browser is subscribed to the server's pushes, its subscription saved
 * against this sign-in; turned off, it is dropped. The one switch is desktop notifications' own. Nothing to show.
 *
 * Where the browser has no Web Push — Safari on an iPhone outside the home-screen app, or an old browser — nothing
 * changes: the pop-ups while a Deskzo tab is open go on as before.
 */

function supported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined";
}

/** The key as the push manager takes it: URL-safe base64 to bytes. */
function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = (key + "=".repeat((4 - (key.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/** The service worker the layout registers (src/components/layout/install-app.tsx), or null if it doesn't come. */
async function worker(): Promise<ServiceWorkerRegistration | null> {
  const ready = navigator.serviceWorker.ready;
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000));
  return Promise.race([ready, late]).catch(() => null);
}

async function subscribeHere(): Promise<void> {
  const key = await webPushKey().catch(() => null);
  // Not set up on this server: the page's own pop-ups stay in charge.
  if (!key) return markWebPushHere(false);
  const registration = await worker();
  if (!registration) return markWebPushHere(false);
  const want = keyBytes(key);
  let subscription = await registration.pushManager.getSubscription();
  // Made with another key (the server's keys were changed): it can't be pushed to any more.
  if (subscription && !sameKey(subscription.options.applicationServerKey, want)) {
    await subscription.unsubscribe().catch(() => false);
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
  const saved = await saveWebPush(subscription.toJSON()).catch(() => null);
  markWebPushHere(!!saved?.ok);
}

async function unsubscribeHere(): Promise<void> {
  markWebPushHere(false);
  const registration = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  if (!subscription) return;
  await forgetWebPush(subscription.endpoint).catch(() => null);
  await subscription.unsubscribe().catch(() => false);
}

let running: Promise<void> | null = null;
let lastState: DesktopAlerts | null = null;

/** Brings this browser's subscription in line with its switch; once at a time, and again only when the switch moves. */
function sync(force = false) {
  if (!supported()) return;
  const state = desktopAlertsState();
  if (!force && state === lastState) return;
  lastState = state;
  const work = () => (state === "on" ? subscribeHere() : unsubscribeHere()).catch(() => markWebPushHere(false));
  running = (running ?? Promise.resolve()).then(work, work);
}

/** On every signed-in page, for the person themselves (never while viewing as somebody). */
export function WebPushSync() {
  useEffect(() => {
    // Once a page load: a subscription can change under the browser, and the server should have the current one.
    sync(true);
    return watchDesktopAlerts(() => sync());
  }, []);
  return null;
}

/** A test through the push service to this browser — what the Notifications page's test button sends when it can. */
export async function testWebPushHere(): Promise<{ ok: true } | { ok: false; error: string } | null> {
  if (!supported()) return null;
  await (running ?? Promise.resolve());
  const registration = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  if (!subscription) return null;
  const result = await testWebPush(subscription.endpoint).catch(() => ({ ok: false as const, error: "Deskzo couldn't be reached. Try again." }));
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
