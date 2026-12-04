import { db } from "@/lib/db";

/**
 * Whether an integration is set up in this workspace — what turns a card on Settings › Integrations from "Not set up" to
 * "Connected" — and a line saying how (src/lib/integrations/catalogue.ts). Read from each integration's own rows, as its
 * own settings page reads them; nothing here talks to the provider.
 */
export type Connection = { connected: boolean; note: string | null };

const NONE: Connection = { connected: false, note: null };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CONNECTIONS: Record<string, () => Promise<Connection>> = {
  async callerdesk() {
    const row = await db.telephonyConnection.findUnique({ where: { provider: "CALLERDESK" }, select: { active: true, accountName: true, deskphone: true } });
    if (!row?.active) return NONE;
    return { connected: true, note: `Connected${row.accountName ? ` as ${row.accountName}` : ""} — ${row.deskphone ? `calls on ${row.deskphone}` : "calls and recordings only"}.` };
  },

  async knowlarity() {
    const row = await db.telephonyConnection.findUnique({ where: { provider: "KNOWLARITY" }, select: { active: true, deskphone: true, lastError: true } });
    if (!row?.active) return NONE;
    if (row.lastError) return { connected: true, note: "Connected, but its last read of calls failed — open its settings." };
    return { connected: true, note: `Connected — ${row.deskphone ? `calls on ${row.deskphone}` : "calls and recordings only"}.` };
  },

  async "lead-capture"() {
    const keys = await db.leadCaptureKey.count({ where: { active: true, revokedAt: null } });
    return keys ? { connected: true, note: `${plural(keys, "key")} sending leads.` } : NONE;
  },

  async apollo() {
    const row = await db.apolloConnection.findFirst({ where: { active: true }, select: { lastError: true } });
    if (!row) return NONE;
    return { connected: true, note: row.lastError ? "Connected, but its last check failed — open its settings." : "Your Apollo.io account is connected." };
  },

  async lusha() {
    const row = await db.enrichmentConnection.findUnique({ where: { provider: "LUSHA" }, select: { active: true, lastError: true } });
    if (!row?.active) return NONE;
    return { connected: true, note: row.lastError ? "Connected, but its last check failed — open its settings." : "Your Lusha account is connected." };
  },

  async tally() {
    const row = await db.tallySettings.findUnique({ where: { id: "global" }, select: { booksIn: true, companyName: true } });
    if (row?.booksIn !== "TALLY") return NONE;
    return { connected: true, note: `Books kept in Tally${row.companyName ? ` — for ${row.companyName}` : ""}.` };
  },

  async biometric() {
    const devices = await db.biometricDevice.count({ where: { active: true, removedAt: null } });
    return devices ? { connected: true, note: `${plural(devices, "terminal")} sending punches.` } : NONE;
  },

  async "nic-einvoice"() {
    const registrations = await db.gstRegistration.count({ where: { einvoiceProvider: { not: "mock" }, einvoiceUsername: { not: null } } });
    return registrations ? { connected: true, note: `${plural(registrations, "GST registration")} signed in to the IRP.` } : NONE;
  },

  async "nic-eway"() {
    const row = await db.organisationSettings.findUnique({ where: { id: "global" }, select: { ewayEnabled: true } });
    return row?.ewayEnabled ? { connected: true, note: "E-way bills are switched on for your invoices and consignments." } : NONE;
  },

  async whatsapp() {
    const [shared, own] = await Promise.all([
      db.messagingProvider.count({ where: { kind: "WHATSAPP", key: "whatsapp_cloud", enabled: true, secretCipher: { not: null } } }),
      db.inboxWhatsAppLink.count(),
    ]);
    if (!shared && !own) return NONE;
    return { connected: true, note: own ? `${plural(own, "WhatsApp number")} connected from the Business app${shared ? ", and the company's Cloud API account" : ""}.` : "The company's Cloud API account is connected." };
  },

  async msg91() {
    const row = await db.msg91Connection.findUnique({ where: { id: "default" }, select: { active: true, lastError: true } });
    if (!row?.active) return NONE;
    if (row.lastError) return { connected: true, note: "Connected, but MSG91 last refused the key — open its settings." };
    const on = await db.smsUse.count({ where: { enabled: true } });
    return { connected: true, note: on ? `${plural(on, "reminder")} going by SMS.` : "Connected — no reminder is switched on for SMS yet." };
  },

  async justdial() {
    const row = await db.justdialConnection.findUnique({ where: { id: "default" }, select: { active: true, lastPushAt: true, lastError: true } });
    if (!row?.active) return NONE;
    if (row.lastError) return { connected: true, note: "Connected, but the last enquiry JustDial sent couldn't be brought in — open its settings." };
    if (!row.lastPushAt) return { connected: true, note: "Waiting for JustDial to send the first enquiry." };
    const recent = await db.justdialEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    return { connected: true, note: `${plural(recent, "enquiry", "enquiries")} brought into Leads in the last 30 days.` };
  },

  async twilio() {
    const [row, settings] = await Promise.all([
      db.twilioConnection.findUnique({ where: { id: "default" }, select: { active: true, lastError: true, fromNumber: true, messagingServiceSid: true, senderName: true } }),
      db.smsSettings.findUnique({ where: { id: "default" }, select: { provider: true } }),
    ]);
    if (!row?.active) return NONE;
    if (row.lastError) return { connected: true, note: "Connected, but Twilio last refused the account — open its settings." };
    const from = row.messagingServiceSid ? (row.senderName ?? "a Messaging Service") : row.fromNumber;
    if (settings?.provider !== "TWILIO") return { connected: true, note: `Connected, from ${from} — SMS still goes through MSG91.` };
    const on = await db.smsUse.count({ where: { enabled: true } });
    return { connected: true, note: on ? `${plural(on, "reminder")} going by SMS, from ${from}.` : `Connected, from ${from} — no reminder is switched on for SMS yet.` };
  },

  async indiamart() {
    const row = await db.indiamartConnection.findUnique({ where: { id: "default" }, select: { active: true, apiKeyEnc: true, lastError: true } });
    if (!row?.active || !row.apiKeyEnc) return NONE;
    if (row.lastError) return { connected: true, note: "Connected, but its last read failed — open its settings." };
    const recent = await db.indiamartEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    return { connected: true, note: `${plural(recent, "enquiry", "enquiries")} brought into Leads in the last 30 days.` };
  },

  async "99acres"() {
    const row = await db.ninetyNineAcresConnection.findUnique({ where: { id: "default" }, select: { active: true, passwordEnc: true, lastError: true } });
    if (!row?.active || !row.passwordEnc) return NONE;
    if (row.lastError) return { connected: true, note: "Connected, but its last read failed — open its settings." };
    const recent = await db.ninetyNineAcresEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    return { connected: true, note: `${plural(recent, "enquiry", "enquiries")} brought into Leads in the last 30 days.` };
  },

  async magicbricks() {
    const row = await db.magicbricksConnection.findUnique({ where: { id: "default" }, select: { keyUrlEnc: true, pushEnabled: true, lastError: true } });
    if (!row || (!row.keyUrlEnc && !row.pushEnabled)) return NONE;
    if (row.keyUrlEnc && row.lastError) return { connected: true, note: "Connected, but its last read failed — open its settings." };
    const recent = await db.magicbricksEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    return { connected: true, note: `${plural(recent, "enquiry", "enquiries")} brought into Leads in the last 30 days.` };
  },

  async housing() {
    const row = await db.housingConnection.findUnique({ where: { id: "default" }, select: { apiKeyEnc: true, pushEnabled: true, lastError: true } });
    if (!row || (!row.apiKeyEnc && !row.pushEnabled)) return NONE;
    if (row.apiKeyEnc && row.lastError) return { connected: true, note: "Connected, but its last read failed — open its settings." };
    const recent = await db.housingEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    return { connected: true, note: `${plural(recent, "enquiry", "enquiries")} brought into Leads in the last 30 days.` };
  },

  async zapier() {
    // REST hooks (src/lib/api/hooks): Zapier's instant triggers, and any other app's webhook subscriptions.
    const [active, stopped] = await Promise.all([db.apiHook.count({ where: { status: "ACTIVE" } }), db.apiHook.count({ where: { status: "DISABLED" } })]);
    if (!active && !stopped) return NONE;
    if (stopped) return { connected: true, note: `${plural(active, "subscription")} receiving events; ${stopped} stopped after failing — open Developers & API.` };
    return { connected: true, note: `${plural(active, "subscription")} receiving events as they happen.` };
  },

  razorpay: () => gateway("RAZORPAY"),
  cashfree: () => gateway("CASHFREE"),
  stripe: () => gateway("STRIPE"),

  "microsoft-365": () => mailboxes("MICROSOFT", "Outlook"),
  "google-workspace": () => mailboxes("GOOGLE", "Gmail"),
  "zoho-workplace": () => mailboxes("ZOHO", "Zoho Mail"),
};

async function gateway(provider: "RAZORPAY" | "CASHFREE" | "STRIPE"): Promise<Connection> {
  const row = await db.paymentGateway.findUnique({ where: { provider }, select: { active: true, mode: true, keyId: true } });
  if (!row?.active) return NONE;
  return { connected: true, note: row.mode === "TEST" ? "Connected with test keys — links take no real money." : "Connected — pay-now links take real payments." };
}

async function mailboxes(provider: "MICROSOFT" | "GOOGLE" | "ZOHO", what: string): Promise<Connection> {
  const n = await db.mailConnection.count({ where: { provider, brokenAt: null } });
  return n ? { connected: true, note: `${plural(n, `${what} mailbox`, `${what} mailboxes`)} connected.` } : NONE;
}

export async function connectionOf(key: string): Promise<Connection> {
  const read = CONNECTIONS[key];
  if (!read) return NONE;
  try {
    return await read();
  } catch {
    // A table a workspace hasn't been migrated to yet, a column renamed under it: say nothing rather than break the page.
    return NONE;
  }
}
