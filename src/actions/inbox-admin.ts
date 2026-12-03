"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/actions/company";
import { recordAudit } from "@/lib/audit";
import { can } from "@/lib/authz/resolve";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { requireModuleUser } from "@/lib/modules-access";
import { refuseWhileViewingAs } from "@/lib/session";
import { inboxSettings } from "@/lib/inbox/server";
import { claimNumber, connectBusinessApp, metaAppForPage, releaseNumber } from "@/lib/inbox/meta-app";
import { connectWindow } from "@/lib/inbox/connect-window";
import { protocolFor } from "@/lib/tenancy/host";
import { headers } from "next/headers";
import { deleteSavedReply, removeBlock, saveSavedReply, type SavedReply } from "@/lib/inbox/team";
import { INBOX_LIMITS, channelSettings, checkChannelSettings, defaultChannelSettings, type InboxKind } from "@/lib/inbox/settings";
import { channelPagesState, readChannelPages, type ReadReport } from "@/lib/inbox/knowledge";
import { buttonNumberRefusal } from "@/lib/inbox/whatsapp-button";

/**
 * Settings › Customer inbox (src/app/(dashboard)/settings/inbox): the website bubbles and WhatsApp
 * numbers conversations come in on, what each one's bot says, and the workspace's WhatsApp credentials
 * and webhook. "Change the workspace's settings", like the rest of Settings; every change is in the
 * audit trail, and no secret is ever handed back to the page.
 */

const NOT_ALLOWED = "You can't change the workspace's settings.";

async function settingsUser(): Promise<{ id: string } | string> {
  const user = await requireModuleUser("inbox");
  const refused = await refuseWhileViewingAs();
  if (refused) return refused;
  if (!(await can(user.id, "settings.manage"))) return NOT_ALLOWED;
  return user;
}

function refresh() {
  revalidatePath("/settings/inbox");
  revalidatePath("/inbox");
}

export type ChannelInput = {
  id?: string | null;
  kind: InboxKind;
  name: string;
  settings: unknown;
  phoneNumberId?: string | null;
  displayPhone?: string | null;
  ownerUserId?: string | null;
};

/** A website bubble or a WhatsApp number, new or changed. */
export async function saveInboxChannel(input: ChannelInput): Promise<ActionResult<{ id: string }>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const kind = input?.kind === "WHATSAPP" ? "WHATSAPP" : input?.kind === "WEB" ? "WEB" : null;
  if (!kind) return { ok: false, error: "Choose a website or a WhatsApp number." };
  const name = String(input?.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > INBOX_LIMITS.channelName) return { ok: false, error: `Name it, in under ${INBOX_LIMITS.channelName} characters.` };
  const checked = checkChannelSettings(input?.settings, kind);
  if (!checked.ok) return { ok: false, error: checked.error };

  const existing = input?.id ? await db.inboxChannel.findUnique({ where: { id: String(input.id) } }) : null;
  if (input?.id && (!existing || existing.kind !== kind)) return { ok: false, error: "That channel isn't there any more." };
  // A number connected from the WhatsApp Business app keeps the number Meta gave it. Asked on its own: none before the migration.
  const linked = existing ? await db.inboxWhatsAppLink.findUnique({ where: { channelId: existing.id }, select: { id: true } }).catch(() => null) : null;
  if (linked && String(input?.phoneNumberId ?? "").trim() !== existing!.phoneNumberId) {
    return { ok: false, error: "This number was connected from the WhatsApp Business app, so its phone number ID can't change. Connect the other number from the app instead." };
  }

  let whatsapp: { phoneNumberId: string; displayPhone: string | null; ownerUserId: string | null } | null = null;
  if (kind === "WHATSAPP") {
    const phoneNumberId = String(input?.phoneNumberId ?? "").trim();
    if (!/^\d{6,30}$/.test(phoneNumberId)) return { ok: false, error: "Give the phone number ID from Meta (WhatsApp › API setup) — digits only." };
    const clash = await db.inboxChannel.findFirst({ where: { phoneNumberId, ...(existing ? { id: { not: existing.id } } : {}) }, select: { name: true } });
    if (clash) return { ok: false, error: `That number is already in the inbox, as “${clash.name}”.` };
    const ownerUserId = input?.ownerUserId ? String(input.ownerUserId) : null;
    if (ownerUserId) {
      const owner = await db.user.findUnique({ where: { id: ownerUserId }, select: { active: true } });
      if (!owner?.active || !(await can(ownerUserId, "inbox.view"))) return { ok: false, error: "A rep's own number needs somebody who may answer customer conversations." };
    }
    whatsapp = { phoneNumberId, displayPhone: String(input?.displayPhone ?? "").trim().slice(0, 30) || null, ownerUserId };
  }

  // Deskzo AI's answers are charged as whoever switched them on: kept while they stay on, never taken from the form.
  const settings = checked.settings;
  if (settings.bot.ai.on) {
    const before = existing ? channelSettings(existing.settings, kind) : null;
    settings.bot.ai.chargedTo = before?.bot.ai.on && before.bot.ai.chargedTo ? before.bot.ai.chargedTo : user.id;
  } else {
    settings.bot.ai.chargedTo = null;
  }
  // "Chat on WhatsApp" on a bubble: one of this workspace's numbers the whole team answers. Switched off, a number
  // that's gone is simply forgotten, so the rest of the bubble still saves.
  if (kind === "WEB" && settings.whatsappButton.channelId) {
    const number = await db.inboxChannel.findUnique({
      where: { id: settings.whatsappButton.channelId },
      select: { id: true, kind: true, active: true, ownerUserId: true, displayPhone: true },
    });
    const refused = buttonNumberRefusal(number);
    if (refused && settings.whatsappButton.on) return { ok: false, error: refused };
    if (refused) settings.whatsappButton.channelId = null;
  }
  const data = { name, settings: settings as object, ...(whatsapp ?? {}) };
  const row = existing
    ? await db.inboxChannel.update({ where: { id: existing.id }, data, select: { id: true } })
    : await db.inboxChannel.create({ data: { ...data, kind, createdById: user.id, ...(kind === "WEB" ? { publicKey: randomBytes(12).toString("base64url") } : {}) }, select: { id: true } });
  await recordAudit({ userId: user.id, action: existing ? "UPDATE" : "CREATE", entityType: "InboxChannel", entityId: row.id, entityLabel: `Customer inbox: ${name}` });
  refresh();
  return { ok: true, data: { id: row.id } };
}

/** Switches a channel off — its bubble disappears, its number stops coming in — or back on. */
export async function setInboxChannelActive(id: string, active: boolean): Promise<ActionResult<null>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const row = await db.inboxChannel.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, phoneNumberId: true } });
  if (!row) return { ok: false, error: "That channel isn't there any more." };
  // A number connected through Deskzo's Meta app (owner, 27 Nov 2026): switched off, it's let go, so another workspace
  // may connect it — the conversations stay here; switched back on, it's claimed again, unless another workspace has it.
  const link = row.phoneNumberId ? await db.inboxWhatsAppLink.findUnique({ where: { channelId: row.id }, select: { wabaId: true } }).catch(() => null) : null;
  if (link && row.phoneNumberId && active === true) {
    const claimed = await claimNumber(row.phoneNumberId, link.wabaId);
    if (!claimed.ok) return claimed;
  }
  await db.inboxChannel.update({ where: { id: row.id }, data: { active: active === true } });
  if (link && row.phoneNumberId && active !== true) await releaseNumber(row.phoneNumberId).catch(() => {});
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "InboxChannel", entityId: row.id, entityLabel: `Customer inbox: ${row.name} ${active ? "switched on" : "switched off"}` });
  refresh();
  return { ok: true, data: null };
}

/** Removes a channel nobody has written on yet. One with conversations is switched off instead, so none is lost. */
export async function deleteInboxChannel(id: string): Promise<ActionResult<null>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const row = await db.inboxChannel.findUnique({
    where: { id: String(id ?? "") },
    select: { id: true, name: true, phoneNumberId: true, _count: { select: { conversations: true } } },
  });
  if (!row) return { ok: false, error: "That channel isn't there any more." };
  if (row._count.conversations > 0) return { ok: false, error: "It has conversations, so switch it off instead — they stay in the inbox." };
  const linked = await db.inboxWhatsAppLink.findUnique({ where: { channelId: row.id }, select: { id: true } }).catch(() => null);
  await db.inboxChannel.delete({ where: { id: row.id } });
  // A number connected from the WhatsApp Business app: Deskzo's address stops sending its messages here.
  if (linked && row.phoneNumberId) await releaseNumber(row.phoneNumberId).catch(() => {});
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "InboxChannel", entityId: row.id, entityLabel: `Customer inbox: ${row.name}` });
  refresh();
  return { ok: true, data: null };
}

/**
 * The workspace's WhatsApp for the inbox: the access token and the Meta app's secret (each kept only
 * when given — a blank keeps what's there, `clear` removes it) and the language templates go in.
 */
export async function saveInboxWhatsApp(input: { accessToken?: string; appSecret?: string; language?: string; clear?: ("accessToken" | "appSecret")[] }): Promise<ActionResult<null>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const token = String(input?.accessToken ?? "").trim();
  const secret = String(input?.appSecret ?? "").trim();
  const language = String(input?.language ?? "").trim();
  if (token && (token.length < 20 || token.length > 1000 || /\s/.test(token))) return { ok: false, error: "That doesn't look like a Meta access token." };
  if (secret && !/^[0-9a-f]{16,128}$/i.test(secret)) return { ok: false, error: "The app secret is letters a–f and digits, from the Meta app's Basic settings." };
  if (language && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) return { ok: false, error: "Give the template language as Meta does: en, en_GB, hi…" };
  await inboxSettings();
  const clear = Array.isArray(input?.clear) ? input.clear : [];
  await db.inboxSettings.update({
    where: { id: "global" },
    data: {
      updatedById: user.id,
      ...(language ? { whatsappLanguage: language } : {}),
      ...(token ? { whatsappTokenCipher: await encryptSecret(token) } : clear.includes("accessToken") ? { whatsappTokenCipher: null } : {}),
      ...(secret ? { whatsappAppSecretCipher: await encryptSecret(secret) } : clear.includes("appSecret") ? { whatsappAppSecretCipher: null } : {}),
    },
  });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "InboxSettings", entityId: "global", entityLabel: "Customer inbox: WhatsApp credentials" });
  refresh();
  return { ok: true, data: null };
}

/**
 * The deskzo.com window "Connect…" opens (owner, 27 Nov 2026 — src/lib/inbox/connect-window.ts): Meta's sign-up runs
 * there, the one domain on Deskzo's Meta app, and hands its answer back to this workspace's page. Its address carries
 * a sealed ticket naming this workspace's own address; the nonce is what the page waits for.
 */
export async function businessAppConnectWindow(): Promise<ActionResult<{ url: string; nonce: string; siteOrigin: string }>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  if (!(await metaAppForPage())) return { ok: false, error: "Deskzo's WhatsApp connection isn't set up yet — ask Deskzo support." };
  const host = (await headers()).get("host") ?? "";
  if (!host) return { ok: false, error: "This page's address couldn't be read. Reload and try again." };
  return { ok: true, data: connectWindow(`${protocolFor(host)}://${host}`) };
}

/**
 * "Connect your WhatsApp Business app" (owner, 27 Nov 2026 — src/lib/inbox/meta-app.ts): what Meta's pop-up handed
 * back — a one-time code and the number it connected — made into a WhatsApp number in the inbox, shared or a rep's
 * own. The business keeps the app on its phone. Connecting a number already connected renews its link.
 */
export async function connectInboxBusinessApp(input: { code: string; phoneNumberId: string; wabaId: string; name?: string; ownerUserId?: string | null }): Promise<ActionResult<{ id: string; displayPhone: string | null; again: boolean }>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const ownerUserId = input?.ownerUserId ? String(input.ownerUserId) : null;
  if (ownerUserId) {
    const owner = await db.user.findUnique({ where: { id: ownerUserId }, select: { active: true } });
    if (!owner?.active || !(await can(ownerUserId, "inbox.view"))) return { ok: false, error: "A rep's own number needs somebody who may answer customer conversations." };
  }
  const connected = await connectBusinessApp(
    {
      code: String(input?.code ?? ""),
      phoneNumberId: String(input?.phoneNumberId ?? ""),
      wabaId: String(input?.wabaId ?? ""),
      name: String(input?.name ?? ""),
      ownerUserId,
      userId: user.id,
    },
    defaultChannelSettings("WHATSAPP") as object,
  );
  if (!connected.ok) return connected;
  const { channelId, displayPhone, again } = connected.data;
  await recordAudit({
    userId: user.id,
    action: again ? "UPDATE" : "CREATE",
    entityType: "InboxChannel",
    entityId: channelId,
    entityLabel: `Customer inbox: ${displayPhone ?? "a WhatsApp number"} ${again ? "connected again" : "connected"} from the WhatsApp Business app`,
  });
  refresh();
  return { ok: true, data: { id: channelId, displayPhone, again } };
}

/** A saved reply for the team, new or changed — typed in the inbox as "/shortcut". */
export async function saveInboxSavedReply(input: { id?: string | null; shortcut: string; title: string; body: string }): Promise<ActionResult<SavedReply>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const saved = await saveSavedReply(user, { id: typeof input?.id === "string" && input.id ? input.id : null, shortcut: input?.shortcut, title: input?.title, body: input?.body });
  if (!saved.ok) return saved;
  await recordAudit({ userId: user.id, action: input?.id ? "UPDATE" : "CREATE", entityType: "InboxSavedReply", entityId: saved.data.id, entityLabel: `Customer inbox: saved reply /${saved.data.shortcut}` });
  refresh();
  return saved;
}

export async function deleteInboxSavedReply(id: string): Promise<ActionResult<null>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const gone = await deleteSavedReply(String(id ?? ""));
  if (!gone.ok) return gone;
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "InboxSavedReply", entityId: String(id), entityLabel: "Customer inbox: a saved reply" });
  refresh();
  return { ok: true, data: null };
}

/** A blocked visitor or number, let back in. */
export async function removeInboxBlock(id: string): Promise<ActionResult<null>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const gone = await removeBlock(String(id ?? ""));
  if (!gone.ok) return gone;
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "InboxBlock", entityId: String(id), entityLabel: "Customer inbox: unblocked a customer" });
  refresh();
  return { ok: true, data: null };
}

/** A new verify token for Meta's webhook check — the old one stops matching at once. */
export async function newInboxVerifyToken(): Promise<ActionResult<{ token: string }>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  await inboxSettings();
  const token = randomBytes(18).toString("base64url");
  await db.inboxSettings.update({ where: { id: "global" }, data: { whatsappVerifyToken: token, updatedById: user.id } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "InboxSettings", entityId: "global", entityLabel: "Customer inbox: new webhook verify token" });
  refresh();
  return { ok: true, data: { token } };
}

/**
 * "Read the pages now" (owner, 31 Oct 2026 — src/lib/inbox/knowledge.ts): reads the website pages a channel's AI may
 * answer from, as its saved settings list them, and says how it went.
 */
export async function readInboxPages(id: string): Promise<ActionResult<ReadReport & { pages: number; fetchedAt: string | null }>> {
  const user = await settingsUser();
  if (typeof user === "string") return { ok: false, error: user };
  const row = await db.inboxChannel.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, kind: true, settings: true } });
  if (!row) return { ok: false, error: "That channel isn't there any more." };
  if (!channelSettings(row.settings, row.kind as InboxKind).bot.ai.pages.length) return { ok: false, error: "List your website's pages first, and save." };
  const report = await readChannelPages(row.id);
  const state = await channelPagesState(row.id);
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "InboxChannel", entityId: row.id, entityLabel: `Customer inbox: ${row.name} read its website pages (${report.read})` });
  refresh();
  return { ok: true, data: { ...report, pages: state?.pages ?? report.read, fetchedAt: state?.fetchedAt ?? null } };
}
