import webpush from "web-push";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { chatPreviewText } from "@/lib/app/push";
import { chatPreviewOnPhone, parseReminderSounds } from "@/lib/reminder-sounds";
import { desktopChoicesOf, outsideChosenHours } from "@/lib/notifications/desktop";
import { desktopGroupOf } from "@/lib/notifications/desktop-rules";
import type { NotificationType } from "@prisma/client";

/**
 * Deskzo's notifications in a browser with Deskzo closed (owner, 4 Dec 2026): Web Push, the browser's own push
 * service, with the platform's VAPID keys — `DESKZO_WEB_PUSH_PUBLIC_KEY` and `DESKZO_WEB_PUSH_PRIVATE_KEY`, made once
 * with `npx web-push generate-vapid-keys` and the same for every workspace. Without them nothing is pushed, and the
 * pop-ups while a Deskzo tab is open (src/components/notifications/desktop-alerts.ts) go on as before.
 *
 * What goes is what a desktop pop-up says, by the person's desktop choices (src/lib/notifications/desktop-rules.ts):
 * the title and where it leads, never the record behind it. The service worker shows it (public/sw.js).
 *
 * Only to a browser whose sign-in is still live: each subscription keeps the sign-in it was made in, and signing
 * out, a password reset or "End session" ends that sign-in, so nothing more reaches that browser.
 */

type Keys = { publicKey: string; privateKey: string; subject: string };

/** Said once in the server's log when the keys are set but can't be used. */
let saidUnusable = false;

function vapid(): Keys | null {
  const publicKey = process.env.DESKZO_WEB_PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.DESKZO_WEB_PUSH_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  // Who to tell if pushes misbehave: the push services ask for a contact. The platform's own address.
  const subject = process.env.DESKZO_WEB_PUSH_SUBJECT?.trim() || `https://${process.env.PLATFORM_DOMAIN?.trim() || "deskzo.com"}`;
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return { publicKey, privateKey, subject };
  } catch (err) {
    if (!saidUnusable) {
      saidUnusable = true;
      console.error("[web-push] DESKZO_WEB_PUSH_PUBLIC_KEY / DESKZO_WEB_PUSH_PRIVATE_KEY can't be used — no browser pushes go:", err instanceof Error ? err.message : err);
    }
    return null;
  }
}

/** The key a browser subscribes with, when browser pushes are set up here. */
export function webPushPublicKey(): string | null {
  return vapid()?.publicKey ?? null;
}

const MAX_ENDPOINT = 2048;
const KEY_PART = /^[A-Za-z0-9_-]{8,256}={0,2}$/;

/** A subscription as the browser hands it over, checked; null when it isn't one. */
export function parseSubscription(input: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof raw.endpoint === "string" ? raw.endpoint.trim() : "";
  const p256dh = typeof raw.keys?.p256dh === "string" ? raw.keys.p256dh : "";
  const auth = typeof raw.keys?.auth === "string" ? raw.keys.auth : "";
  if (!endpoint || endpoint.length > MAX_ENDPOINT || !KEY_PART.test(p256dh) || !KEY_PART.test(auth)) return null;
  // Only a push service's own HTTPS address — the server posts to it, so never anything on this network.
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(url.hostname) || !url.hostname.includes(".")) return null;
  return { endpoint, p256dh, auth };
}

export async function saveSubscription(userId: string, sid: string, sub: { endpoint: string; p256dh: string; auth: string }, userAgent: string | null): Promise<void> {
  const data = { userId, sid, p256dh: sub.p256dh, auth: sub.auth, userAgent: userAgent?.slice(0, 300) ?? null };
  await db.webPushSubscription.upsert({ where: { endpoint: sub.endpoint }, create: { endpoint: sub.endpoint, ...data }, update: data });
}

export async function forgetSubscription(userId: string, endpoint: string): Promise<void> {
  await db.webPushSubscription.deleteMany({ where: { userId, endpoint } });
}

/** `always`: shown even with a Deskzo window in front — only the Notifications page's test, sent from that window. */
type Payload = { title: string; body?: string; tag: string; link: string; silent: boolean; renotify?: boolean; always?: boolean };

/** The person's browsers a push may go to: their sign-in there still live, and the person switched on and a member. */
async function liveSubscriptions(userIds: string[]) {
  let subs;
  try {
    subs = await db.webPushSubscription.findMany({
      where: { userId: { in: userIds }, user: { active: true, kind: "MEMBER" } },
      select: { id: true, userId: true, endpoint: true, p256dh: true, auth: true, sid: true },
    });
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
  if (subs.length === 0) return [];
  const live = new Set(
    (await db.signIn.findMany({ where: { sid: { in: [...new Set(subs.map((s) => s.sid))] }, endedAt: null }, select: { sid: true } })).map((s) => s.sid),
  );
  return subs.filter((s) => live.has(s.sid));
}

/** One push to one browser; one the push service says is gone is forgotten. */
async function send(sub: { id: string; endpoint: string; p256dh: string; auth: string }, payload: Payload, ttlSeconds: number): Promise<boolean> {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
      TTL: ttlSeconds,
      urgency: "high",
      timeout: 10_000,
    });
    return true;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    // 404 and 410: the browser unsubscribed, or the subscription ran out.
    if (status === 404 || status === 410) {
      await db.webPushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
    } else {
      const reason = (err as { body?: string }).body ?? (err instanceof Error ? err.message : String(err));
      console.error(`[web-push] push refused (${new URL(sub.endpoint).hostname}): ${status ?? "no answer"} ${String(reason).replace(/\s+/g, " ").slice(0, 300)}`);
    }
    return false;
  }
}

/**
 * A notification from the bell on the person's browsers, as a desktop pop-up would say it: in a group they keep on, in
 * office hours if they asked for that. Never throws.
 */
export async function pushNoticeToBrowsers(userId: string, notice: { id: string; type: NotificationType; title: string; link: string | null }): Promise<number> {
  try {
    if (!vapid()) return 0;
    const group = desktopGroupOf(notice.type);
    if (!group) return 0;
    const choices = await desktopChoicesOf(userId);
    if (choices.off.includes(group) || (await outsideChosenHours(choices))) return 0;
    const subs = await liveSubscriptions([userId]);
    const title = notice.title.slice(0, 160);
    const link = safeLink(notice.link);
    const sent = await Promise.all(subs.map((s) => send(s, { title, tag: `deskzo-notice-${notice.id}`, link, silent: !choices.sound }, 6 * 3600)));
    return sent.filter(Boolean).length;
  } catch (err) {
    console.error("[web-push] notice push failed", err);
    return 0;
  }
}

/**
 * A chat message on the browsers of the members it's for (the caller leaves out the sender, whoever muted the chat
 * and whoever was mentioned): who and where, and the start of the message only for whoever turned message previews
 * on. Never throws.
 */
export async function pushChatToBrowsers(userIds: string[], chat: { id: string; title: string; body: string; fileCount: number }): Promise<number> {
  try {
    if (userIds.length === 0 || !vapid()) return 0;
    const subs = await liveSubscriptions(userIds);
    if (subs.length === 0) return 0;
    const people = new Map(
      (await db.user.findMany({ where: { id: { in: [...new Set(subs.map((s) => s.userId))] } }, select: { id: true, reminderSounds: true } })).map((u) => [u.id, u]),
    );
    const preview = chatPreviewText(chat.body, chat.fileCount);
    const title = chat.title.slice(0, 160);
    const sent = await Promise.all(
      subs.map(async (s) => {
        const choices = await desktopChoicesOf(s.userId);
        if (choices.off.includes("chat") || (await outsideChosenHours(choices))) return false;
        const body = preview && chatPreviewOnPhone(parseReminderSounds(people.get(s.userId)?.reminderSounds)) ? preview : undefined;
        return send(s, { title, body, tag: `deskzo-chat-${chat.id}`, link: `/chat?c=${encodeURIComponent(chat.id)}`, silent: !choices.sound, renotify: true }, 3600);
      }),
    );
    return sent.filter(Boolean).length;
  } catch (err) {
    console.error("[web-push] chat push failed", err);
    return 0;
  }
}

/** A test push to the browser asking, by its subscription — only while it's one of this person's live ones. */
export async function pushTestToBrowser(userId: string, endpoint: string): Promise<"sent" | "off" | "none" | "failed"> {
  if (!vapid()) return "off";
  const sub = (await liveSubscriptions([userId])).find((s) => s.endpoint === endpoint);
  if (!sub) return "none";
  const ok = await send(sub, { title: "Deskzo notifications are working", body: "This is how they'll reach you with Deskzo closed.", tag: `deskzo-test-${Date.now()}`, link: "/notifications", silent: false, always: true }, 300);
  return ok ? "sent" : "failed";
}

/** Only a page of this workspace: a path, never another site. */
function safeLink(link: string | null): string {
  return link && link.startsWith("/") && !link.startsWith("//") ? link : "/notifications";
}
