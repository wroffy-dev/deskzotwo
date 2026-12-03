/**
 * A WhatsApp Business app number in the Customer inbox (owner, 27 Nov 2026 — Meta's "coexistence";
 * src/lib/inbox/meta-app.ts, src/lib/inbox/meta-webhook.ts, src/app/api/inbox/public/meta).
 *
 *   1. Meta's webhook read: the business's own replies from the phone (smb_message_echoes) beside customers'
 *      messages, and each receipt naming its number.
 *   2. Connecting: refused until Deskzo's Meta app is set up; the code swapped, the number read with the business's
 *      own token, Deskzo's app subscribed, the number claimed — and refused when Meta says no or another workspace
 *      has it; connecting again renews the link; the number's own token is the one it sends with; its phone number
 *      ID can't be changed by hand.
 *   3. Deskzo's one address: a customer's message taken to the workspace its number belongs to; a reply from the
 *      phone kept as the team's, marked so, stopping the bot and timing the first response but not opening the
 *      24 hours; a chat the business starts on the phone; Meta's retries skipped; an unknown number dropped; a held
 *      workspace asked again later. The route checks Meta's verify token and signature.
 *   4. Removing the number lets its route go.
 *   5. Meta's sign-up runs on deskzo.com only: the window's ticket names the workspace's own address, and is refused
 *      when it's forged, run out, or names an address that isn't a live workspace's.
 *
 * Against Meta's shapes only — nothing is sent to Meta (stand-ins answer every call). On the local database, every
 * row named ZZPROBE_COEXIST and removed in a finally.
 *
 *   npm run check:inbox-coexistence
 */
import "dotenv/config";
import { createHmac } from "node:crypto";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let actorId = "";
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/navigation") {
    return {
      notFound: () => {
        throw new Error("notFound");
      },
      redirect: (to: string) => {
        throw new Error(`redirect ${to}`);
      },
    };
  }
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    const user = () => (actorId ? { id: actorId, role: "ADMIN", name: "Zzprobe", email: `${actorId}${MAIL}` } : null);
    return {
      requireUser: async () => {
        const u = user();
        if (!u) throw new Error("Unauthorized");
        return u;
      },
      currentUser: async () => user(),
      viewAsContext: async () => null,
      refuseWhileViewingAs: async () => null,
    };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const TAG = "ZZPROBE_COEXIST";
const MAIL = "@zzprobe-coexist.invalid";
const PHONE = "990000000701";
const PHONE_2 = "990000000702";
const WABA = "880000000701";
const CUSTOMER = "919900000771";
const NEW_CUSTOMER = "919900000772";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);

async function cleanup() {
  const channels = await db.inboxChannel.findMany({ where: { OR: [{ name: { startsWith: TAG } }, { phoneNumberId: { in: [PHONE, PHONE_2] } }] }, select: { id: true } });
  const ids = channels.map((c) => c.id);
  await db.conversation.deleteMany({ where: { channelId: { in: ids } } });
  await db.inboxChannel.deleteMany({ where: { id: { in: ids } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MAIL } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  if (userIds.length) {
    // Anything a run before this one made from a customer's message, as the check's manager.
    const leads = await db.lead.findMany({ where: { OR: [{ createdBy: { id: { in: userIds } } }, { company: { createdById: { in: userIds } } }] }, select: { id: true } });
    const companies = await db.company.findMany({ where: { createdById: { in: userIds } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Lead", entityId: { in: leads.map((l) => l.id) } }, { entityType: "Company", entityId: { in: companies.map((c) => c.id) } }] } });
    await db.lead.deleteMany({ where: { id: { in: leads.map((l) => l.id) } } });
    await db.contact.deleteMany({ where: { companyId: { in: companies.map((c) => c.id) } } });
    await db.company.deleteMany({ where: { id: { in: companies.map((c) => c.id) } } });
    await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await db.notification.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  }
}

const echoBody = (phoneNumberId: string, to: string, id: string, text: string, ts: number) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: WABA,
      changes: [
        {
          field: "smb_message_echoes",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "919900000700", phone_number_id: phoneNumberId },
            message_echoes: [{ from: "919900000700", to, id, timestamp: String(ts), type: "text", text: { body: text } }],
          },
        },
      ],
    },
  ],
});
const messageBody = (phoneNumberId: string, from: string, id: string, text: string, ts: number) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: WABA,
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "919900000700", phone_number_id: phoneNumberId },
            contacts: [{ wa_id: from, profile: { name: "Zzprobe Customer" } }],
            messages: [{ from, id, timestamp: String(ts), type: "text", text: { body: text } }],
          },
        },
      ],
    },
  ],
});

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const whatsapp = require("../src/lib/inbox/whatsapp") as typeof import("../src/lib/inbox/whatsapp");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const metaApp = require("../src/lib/inbox/meta-app") as typeof import("../src/lib/inbox/meta-app");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const metaWebhook = require("../src/lib/inbox/meta-webhook") as typeof import("../src/lib/inbox/meta-webhook");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const server = require("../src/lib/inbox/server") as typeof import("../src/lib/inbox/server");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const admin = require("../src/actions/inbox-admin") as typeof import("../src/actions/inbox-admin");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { currentTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { defaultChannelSettings } = require("../src/lib/inbox/settings") as typeof import("../src/lib/inbox/settings");

  section("1. Meta's webhook, read");
  const t0 = Math.floor(Date.now() / 1000) - 120;
  const parsedEcho = whatsapp.parseWebhook(echoBody(PHONE, `+${CUSTOMER}`, "wamid.zzecho-parse", "We deliver on Monday.", t0));
  ok("a reply the business sent from the phone is read as an echo, to the customer", parsedEcho.echoes.length === 1 && parsedEcho.echoes[0]!.to === CUSTOMER && parsedEcho.echoes[0]!.text === "We deliver on Monday." && parsedEcho.messages.length === 0, parsedEcho);
  const parsedStatus = whatsapp.parseWebhook({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: PHONE }, statuses: [{ id: "wamid.zzst", status: "read" }] } }] }],
  });
  ok("  a receipt names the number it's on", parsedStatus.statuses[0]?.phoneNumberId === PHONE && parsedStatus.statuses[0]?.status === "READ");

  await cleanup();
  const tenant = await currentTenant();
  const routes = new Map<string, string>();
  metaApp.setTestNumberRoutes(routes);
  const calls: import("../src/lib/inbox/meta-app").GraphCall[] = [];
  let swapAnswer: { status: number; body: Record<string, unknown> } = { status: 200, body: { access_token: "EAAzzprobeBusinessToken1" } };
  metaApp.setTestMetaGraph(async (call) => {
    calls.push(call);
    if (call.path === "oauth/access_token") return swapAnswer;
    if (call.method === "GET" && call.path === PHONE) return { status: 200, body: { display_phone_number: "+91 99000 00700", verified_name: "Zzprobe Traders" } };
    if (call.method === "GET" && call.path === PHONE_2) return { status: 200, body: { display_phone_number: "+91 99000 00702", verified_name: "Zzprobe Two" } };
    if (call.method === "POST" && call.path.endsWith("/subscribed_apps")) return { status: 200, body: { success: true } };
    return { status: 404, body: { error: { message: "not stubbed" } } };
  });
  const sent: import("../src/lib/inbox/whatsapp").WhatsAppOutbound[] = [];
  whatsapp.setTestWhatsAppSender(async (m) => {
    sent.push(m);
    return { ok: true, id: `wamid.zzout${sent.length}` };
  });

  try {
    const manager = await db.user.create({ data: { name: "Zzprobe Manager", email: `manager${MAIL}`, role: "ADMIN", active: true, passwordHash: "!zzprobe-no-sign-in" }, select: { id: true } });
    actorId = manager.id;

    section("2. Connecting a number from the WhatsApp Business app");
    metaApp.setTestMetaApp(null);
    const notYet = await admin.connectInboxBusinessApp({ code: "zzcode", phoneNumberId: PHONE, wabaId: WABA });
    ok("refused until Deskzo's Meta app is set up in the console", !notYet.ok && /isn't set up yet/.test(notYet.error), notYet);
    metaApp.setTestMetaApp({ appId: "1234567890", configId: "9876543210", appSecret: "abcdef0123456789abcdef0123456789", verifyToken: "zz-verify" });

    swapAnswer = { status: 400, body: { error: { message: "This authorization code has expired." } } };
    const expired = await admin.connectInboxBusinessApp({ code: "zzold", phoneNumberId: PHONE, wabaId: WABA });
    ok("a code Meta won't take: refused with Meta's words, nothing made", !expired.ok && /has expired/.test(expired.error) && (await db.inboxChannel.count({ where: { phoneNumberId: PHONE } })) === 0, expired);
    swapAnswer = { status: 200, body: { access_token: "EAAzzprobeBusinessToken1" } };

    routes.set(PHONE, "some-other-workspace");
    const elsewhere = await admin.connectInboxBusinessApp({ code: "zzcode", phoneNumberId: PHONE, wabaId: WABA });
    ok("a number another workspace has: refused, nothing made", !elsewhere.ok && /another Deskzo workspace/.test(elsewhere.error) && (await db.inboxChannel.count({ where: { phoneNumberId: PHONE } })) === 0, elsewhere);
    routes.delete(PHONE);

    calls.length = 0;
    const connected = await admin.connectInboxBusinessApp({ code: "zzcode", phoneNumberId: PHONE, wabaId: WABA, name: `${TAG} shop` });
    ok("connected: a shared WhatsApp number in the inbox, as Meta shows it", connected.ok && connected.data.displayPhone === "+91 99000 00700" && !connected.data.again, connected);
    const swap = calls.find((c) => c.path === "oauth/access_token");
    ok("  the code swapped with Deskzo's app id and secret", swap?.query?.client_id === "1234567890" && swap?.query?.client_secret === "abcdef0123456789abcdef0123456789" && swap?.query?.code === "zzcode");
    ok("  the number read with the business's own token", calls.some((c) => c.method === "GET" && c.path === PHONE && c.token === "EAAzzprobeBusinessToken1"));
    ok("  Deskzo's app subscribed to the account", calls.some((c) => c.method === "POST" && c.path === `${WABA}/subscribed_apps` && c.token === "EAAzzprobeBusinessToken1"));
    ok("  and never registered (that would take the number off the phone)", !calls.some((c) => /register/.test(c.path)));
    const channel = await db.inboxChannel.findFirst({ where: { phoneNumberId: PHONE }, select: { id: true, name: true, ownerUserId: true, appLink: { select: { wabaId: true, tokenCipher: true } } } });
    ok("  its link kept, the token encrypted", channel?.appLink?.wabaId === WABA && !!channel.appLink.tokenCipher && !channel.appLink.tokenCipher.includes("EAAzzprobe") && channel.name === `${TAG} shop` && channel.ownerUserId === null);
    ok("  the number routed to this workspace", routes.get(PHONE) === tenant.id);
    ok("  it sends with its own token", (await whatsapp.whatsappCredentials(PHONE))?.token === "EAAzzprobeBusinessToken1");

    swapAnswer = { status: 200, body: { access_token: "EAAzzprobeBusinessToken2" } };
    const again = await admin.connectInboxBusinessApp({ code: "zzcode2", phoneNumberId: PHONE, wabaId: WABA });
    ok("connected again: the same channel, its token renewed", again.ok && again.data.again && again.data.id === channel?.id && (await whatsapp.whatsappCredentials(PHONE))?.token === "EAAzzprobeBusinessToken2", again);
    ok("  still one channel for the number", (await db.inboxChannel.count({ where: { phoneNumberId: PHONE } })) === 1);

    const moved = await admin.saveInboxChannel({ id: channel!.id, kind: "WHATSAPP", name: `${TAG} shop`, settings: defaultChannelSettings("WHATSAPP"), phoneNumberId: "990000000799" });
    ok("its phone number ID can't be changed by hand", !moved.ok && /can't change/.test(moved.error), moved);
    const renamed = await admin.saveInboxChannel({ id: channel!.id, kind: "WHATSAPP", name: `${TAG} shop renamed`, settings: defaultChannelSettings("WHATSAPP"), phoneNumberId: PHONE });
    ok("  but it can be renamed", renamed.ok, renamed);

    const byHand = await db.inboxChannel.create({ data: { kind: "WHATSAPP", name: `${TAG} by hand`, phoneNumberId: PHONE_2, settings: defaultChannelSettings("WHATSAPP") as object, createdById: manager.id }, select: { id: true } });
    const overHand = await admin.connectInboxBusinessApp({ code: "zzcode", phoneNumberId: PHONE_2, wabaId: WABA });
    ok("a number already set up by hand isn't taken over", !overHand.ok && /set up by hand/.test(overHand.error), overHand);
    ok("  and sends with the workspace's token, not a linked one", (await metaApp.linkedToken(PHONE_2)) === null);
    await db.inboxChannel.delete({ where: { id: byHand.id } });

    // Meta's test number, put in by an owner from the console with a pasted token (for App Review's recording).
    const badToken = await metaApp.linkNumberWithToken({ token: "short", phoneNumberId: PHONE_2, wabaId: WABA, name: "Meta test number", userId: null }, defaultChannelSettings("WHATSAPP") as object);
    ok("a test number with something that isn't a token is refused", !badToken.ok && /access token/.test(badToken.error), badToken);
    calls.length = 0;
    const testLinked = await metaApp.linkNumberWithToken({ token: "EAAzzprobeTestToken000", phoneNumberId: PHONE_2, wabaId: WABA, name: `${TAG} test number`, userId: null }, defaultChannelSettings("WHATSAPP") as object);
    ok("Meta's test number linked with a pasted token: read with it, subscribed, routed here", testLinked.ok && testLinked.data.displayPhone === "+91 99000 00702" && calls.some((c) => c.path === PHONE_2 && c.token === "EAAzzprobeTestToken000") && calls.some((c) => c.path === `${WABA}/subscribed_apps`) && routes.get(PHONE_2) === tenant.id && !calls.some((c) => c.path === "oauth/access_token"), testLinked);
    ok("  and it sends with that token", (await whatsapp.whatsappCredentials(PHONE_2))?.token === "EAAzzprobeTestToken000");
    const testChannel = await db.inboxChannel.findFirst({ where: { phoneNumberId: PHONE_2 }, select: { id: true } });
    await db.inboxChannel.delete({ where: { id: testChannel!.id } });
    routes.delete(PHONE_2);

    section("3. Deskzo's one address");
    // No leads from this check's customers.
    await db.inboxChannel.update({ where: { id: channel!.id }, data: { settings: { ...defaultChannelSettings("WHATSAPP"), autoLead: false } as object } });
    const deps = { tenantFor: async (id: string) => (routes.get(id) === tenant.id ? tenant : null), held: () => false };
    const t1 = Math.floor(Date.now() / 1000) - 60;
    const first = await metaWebhook.deliverMetaWebhook(messageBody(PHONE, CUSTOMER, "wamid.zzin1", "Do you deliver to Pune?", t1), deps);
    const conversation = await db.conversation.findFirst({ where: { channelId: channel!.id, waId: CUSTOMER }, select: { id: true, lastCustomerAt: true, firstResponseAt: true, botActive: true } });
    ok("a customer's message reaches the workspace its number belongs to", first.delivered === 1 && first.retry === null && !!conversation, first);

    const lastCustomerAt = conversation!.lastCustomerAt?.getTime();
    await db.conversation.update({ where: { id: conversation!.id }, data: { botActive: true } });
    const t2 = t1 + 30;
    const echoed = await metaWebhook.deliverMetaWebhook(echoBody(PHONE, CUSTOMER, "wamid.zzecho1", "Yes, on Monday.", t2), deps);
    const reply = await db.conversationMessage.findFirst({ where: { externalId: "wamid.zzecho1" }, select: { author: true, userId: true, body: true, fromPhoneApp: true, delivery: true } });
    ok("the business's reply from the phone is kept as the team's, marked as from the app", echoed.delivered === 1 && reply?.author === "AGENT" && reply.fromPhoneApp && reply.userId === null && reply.body === "Yes, on Monday." && reply.delivery === null, reply);
    const after = await db.conversation.findUnique({ where: { id: conversation!.id }, select: { botActive: true, firstResponseAt: true, lastCustomerAt: true } });
    ok("  it stops the bot and times the first response", after?.botActive === false && after.firstResponseAt?.getTime() === t2 * 1000, after);
    ok("  but doesn't open WhatsApp's 24 hours — that's the customer writing", after?.lastCustomerAt?.getTime() === lastCustomerAt);
    const detail = await server.conversationDetail({ id: manager.id, viewAll: true }, conversation!.id);
    ok("  the conversation shows it as sent from the WhatsApp app", detail?.messages.find((m) => m.body === "Yes, on Monday.")?.fromPhoneApp === true && detail.messages.find((m) => m.body === "Do you deliver to Pune?")?.fromPhoneApp === false);

    const before = await db.conversationMessage.count({ where: { conversationId: conversation!.id } });
    const retried = await metaWebhook.deliverMetaWebhook(echoBody(PHONE, CUSTOMER, "wamid.zzecho1", "Yes, on Monday.", t2), deps);
    ok("Meta's retry of the same reply is skipped", retried.retry === null && (await db.conversationMessage.count({ where: { conversationId: conversation!.id } })) === before);

    const started = await metaWebhook.deliverMetaWebhook(echoBody(PHONE, NEW_CUSTOMER, "wamid.zzecho2", "Hi, your order is ready.", t2 + 5), deps);
    const fresh = await db.conversation.findFirst({ where: { channelId: channel!.id, waId: NEW_CUSTOMER }, select: { id: true, botActive: true, customerPhone: true } });
    ok("a chat the business starts on the phone starts a conversation here", started.delivered === 1 && !!fresh && fresh.botActive === false && fresh.customerPhone === `+${NEW_CUSTOMER}`, fresh);

    const stray = await metaWebhook.deliverMetaWebhook(messageBody("990000000999", CUSTOMER, "wamid.zzstray", "Hello?", t2), deps);
    ok("a number no workspace has: dropped, and Meta told it's taken", stray.dropped === 1 && stray.retry === null && (await db.conversationMessage.count({ where: { externalId: "wamid.zzstray" } })) === 0);
    const held = await metaWebhook.deliverMetaWebhook(messageBody(PHONE, CUSTOMER, "wamid.zzheld", "Still there?", t2), { ...deps, held: () => true });
    ok("a held workspace: nothing kept, Meta asked to try again", held.retry === "held" && (await db.conversationMessage.count({ where: { externalId: "wamid.zzheld" } })) === 0);

    // The route itself: Meta's verify token, and its signature.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const route = require("../src/app/api/inbox/public/meta/route") as typeof import("../src/app/api/inbox/public/meta/route");
    const { NextRequest } = await import("next/server");
    const check = (token: string) => route.GET(new NextRequest(`http://localhost/api/inbox/public/meta?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=zz42`));
    const good = await check("zz-verify");
    ok("the address answers Meta's check with the console's verify token", good.status === 200 && (await good.text()) === "zz42");
    ok("  and refuses any other", (await check("nope")).status === 403);
    const raw = JSON.stringify(messageBody("990000000999", CUSTOMER, "wamid.zzsigned", "Hi", t2));
    const post = (signature: string | null) =>
      route.POST(new NextRequest("http://localhost/api/inbox/public/meta", { method: "POST", body: raw, headers: { "content-type": "application/json", ...(signature ? { "x-hub-signature-256": signature } : {}) } }));
    ok("  a call not signed with Deskzo's app secret is refused", (await post(null)).status === 401 && (await post(`sha256=${"0".repeat(64)}`)).status === 401);
    const signed = `sha256=${createHmac("sha256", "abcdef0123456789abcdef0123456789").update(raw, "utf8").digest("hex")}`;
    ok("  a signed one is taken", (await post(signed)).status === 200);

    section("4. Switching the number off, and removing it");
    const off = await admin.setInboxChannelActive(channel!.id, false);
    ok("switched off: its route is let go, so another workspace may connect it", off.ok && !routes.has(PHONE), off);
    routes.set(PHONE, "some-other-workspace");
    const backOn = await admin.setInboxChannelActive(channel!.id, true);
    ok("  switched back on while another workspace has it: refused, still off", !backOn.ok && /another Deskzo workspace/.test(backOn.error) && (await db.inboxChannel.findUnique({ where: { id: channel!.id }, select: { active: true } }))?.active === false, backOn);
    routes.delete(PHONE);
    const on = await admin.setInboxChannelActive(channel!.id, true);
    ok("  switched back on when free: claimed again", on.ok && routes.get(PHONE) === tenant.id, on);
    await db.conversation.deleteMany({ where: { channelId: channel!.id } });
    const removed = await admin.deleteInboxChannel(channel!.id);
    ok("removed: its link goes with it, and its route is let go", removed.ok && !routes.has(PHONE) && (await db.inboxWhatsAppLink.count({ where: { channelId: channel!.id } })) === 0, removed);

    section("5. The sign-up window on deskzo.com");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const win = require("../src/lib/inbox/connect-window") as typeof import("../src/lib/inbox/connect-window");
    win.setTestConnectTenants(async (host) => (host === "wroffy.deskzo.com" ? { status: "ACTIVE" } : host === "gone.deskzo.com" ? { status: "SUSPENDED" } : null));
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PLATFORM_DOMAIN } = require("../src/lib/tenancy/host") as typeof import("../src/lib/tenancy/host");
      const made = win.connectWindow("https://wroffy.deskzo.com/settings/inbox");
      ok("the window is on the platform's own domain, never the workspace's address", made.url.startsWith(`https://${PLATFORM_DOMAIN}/whatsapp/connect?t=`) && made.siteOrigin === `https://${PLATFORM_DOMAIN}`, made.url.slice(0, 60));
      ok("  and on the same port in development", win.siteOriginFor("http://deskzo.localhost:3065") === `http://${PLATFORM_DOMAIN}:3065`);
      const t = decodeURIComponent(made.url.split("t=")[1]!);
      const read = await win.readConnectTicket(t);
      ok("its ticket opens to the workspace's own address and the nonce its page waits for", read?.origin === "https://wroffy.deskzo.com" && read.nonce === made.nonce, read);
      ok("  a ticket nobody sealed is refused", (await win.readConnectTicket("v1.forged.ticket.here")) === null && (await win.readConnectTicket(t.slice(0, -4) + "AAAA")) === null);
      ok("  one run out is refused", (await win.readConnectTicket(t, Date.now() + win.CONNECT_TICKET_MS + 1000)) === null);
      ok("  one naming an address that isn't a live workspace's is refused", (await win.readConnectTicket(decodeURIComponent(win.connectWindow("https://evil.example.com").url.split("t=")[1]!))) === null && (await win.readConnectTicket(decodeURIComponent(win.connectWindow("https://gone.deskzo.com").url.split("t=")[1]!))) === null);
    } finally {
      win.setTestConnectTenants(null);
    }
  } finally {
    metaApp.setTestMetaGraph(null);
    metaApp.setTestMetaApp(undefined);
    metaApp.setTestNumberRoutes(null);
    whatsapp.setTestWhatsAppSender(null);
    actorId = "";
    await cleanup();
    ok("everything named for this check is gone", (await db.inboxChannel.count({ where: { phoneNumberId: { in: [PHONE, PHONE_2] } } })) === 0 && (await db.user.count({ where: { email: { endsWith: MAIL } } })) === 0);
  }
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll WhatsApp Business app checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => {});
    process.exit(1);
  });
