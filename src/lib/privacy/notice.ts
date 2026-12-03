import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { getOrganisation } from "@/lib/organisation";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { STILL_THERE } from "@/lib/contacts/left";
import { escapeHtml } from "@/lib/marketing/html";
import { deliverNow, newToken } from "@/lib/marketing/pipeline";

/**
 * The DPDP toolkit, phase 1 (owner, 28 Nov 2026): the workspace's privacy notice to the people in its CRM.
 *
 * DPDP asks a business that holds people's data from before it gave them a notice to give it "as soon as reasonably
 * practicable" — what it keeps, why, how to withdraw, whom to complain to — and lets it go on using the data until they
 * withdraw (the owner's reading, for counsel to confirm). So:
 *
 *   · The notice is the workspace's own words, versioned: what somebody was told is the version they were sent.
 *   · "Send to existing contacts" owes it to everybody with an address who hasn't stopped hearing from the business;
 *     a list uploaded as "our customers and contacts, no opt-in on record" owes it to its people. Each is a row, sent
 *     by the heartbeat a batch at a time, through the transactional route — it isn't marketing.
 *   · Every notice carries the person's own preference link: one click stops marketing, as an unsubscribe does.
 *   · Nothing here holds marketing back: the toolkit records, it doesn't add a gate (owner, 28 Nov 2026).
 */

export const NOTICE_TOKENS = ["{company}", "{grievanceName}", "{grievanceEmail}"] as const;

export const DEFAULT_NOTICE = {
  subject: "How {company} uses your details",
  body: [
    "We hold your name, work email and phone number, and your company's details, because you are a customer, a supplier or somebody we have been in touch with.",
    "",
    "We use them to deal with you: to send quotes, orders, invoices and renewal reminders, to answer your support requests, and to tell you about our products and offers.",
    "",
    "You can stop our marketing emails at any time with the link below. You can also ask us what we hold about you, ask us to correct it, or ask us to delete what we don't have to keep by law.",
    "",
    "If you have a concern, write to {grievanceName} at {grievanceEmail}.",
  ].join("\n"),
};

export type PrivacyView = {
  ready: boolean;
  grievanceName: string;
  grievanceEmail: string;
  version: number;
  subject: string;
  body: string;
  /** People the notice of the current version would go to now, and how its sending stands. */
  owed: number;
  waiting: number;
  sent: number;
  failed: number;
  skipped: number;
};

export async function privacySettings() {
  try {
    const s = await db.privacySettings.findUnique({ where: { id: "default" } });
    const notice = s?.noticeVersion ? await db.privacyNotice.findUnique({ where: { version: s.noticeVersion } }) : null;
    return { grievanceName: s?.grievanceName ?? "", grievanceEmail: s?.grievanceEmail ?? "", version: s?.noticeVersion ?? 0, notice };
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** Contacts the current notice could go to: an address, still at their company, not stopped, not sent this version. */
function owedWhere(version: number) {
  return {
    ...STILL_THERE,
    email: { not: null },
    NOT: { email: "" },
    company: { managedByResellerId: null },
    privacyNotices: { none: { version } },
  };
}

export async function privacyView(): Promise<PrivacyView> {
  const s = await privacySettings();
  if (!s) return { ready: false, grievanceName: "", grievanceEmail: "", version: 0, subject: DEFAULT_NOTICE.subject, body: DEFAULT_NOTICE.body, owed: 0, waiting: 0, sent: 0, failed: 0, skipped: 0 };
  const counts = s.version ? await db.privacyNoticeSend.groupBy({ by: ["status"], where: { version: s.version }, _count: true }) : [];
  const n = (st: string) => counts.find((c) => c.status === st)?._count ?? 0;
  return {
    ready: true,
    grievanceName: s.grievanceName,
    grievanceEmail: s.grievanceEmail,
    version: s.version,
    subject: s.notice?.subject ?? DEFAULT_NOTICE.subject,
    body: s.notice?.body ?? DEFAULT_NOTICE.body,
    owed: s.version ? await db.contact.count({ where: owedWhere(s.version) }) : 0,
    waiting: n("WAITING"),
    sent: n("SENT"),
    failed: n("FAILED"),
    skipped: n("SKIPPED"),
  };
}

/** Saves the grievance officer, and the notice — a new version when its words changed. */
export async function savePrivacy(input: { grievanceName: string; grievanceEmail: string; subject: string; body: string }, userId: string): Promise<{ version: number; newVersion: boolean }> {
  const s = await privacySettings();
  const current = s?.notice;
  const changed = !current || current.subject !== input.subject || current.body !== input.body;
  let version = s?.version ?? 0;
  if (changed) {
    const last = await db.privacyNotice.findFirst({ orderBy: { version: "desc" }, select: { version: true } });
    version = (last?.version ?? 0) + 1;
    await db.privacyNotice.create({ data: { version, subject: input.subject, body: input.body, createdById: userId } });
  }
  const data = { grievanceName: input.grievanceName || null, grievanceEmail: input.grievanceEmail || null, noticeVersion: version, updatedById: userId };
  await db.privacySettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  return { version, newVersion: changed };
}

/** Owes the current notice to these contacts — or, with none given, to every existing contact it could go to. */
export async function oweNotice(opts: { contactIds?: string[]; origin: string; userId: string | null }): Promise<number> {
  const s = await privacySettings();
  if (!s?.version) return 0;
  const where = { ...owedWhere(s.version), ...(opts.contactIds ? { id: { in: opts.contactIds } } : {}) };
  let made = 0;
  for (;;) {
    const rows = await db.contact.findMany({ where, select: { id: true, email: true }, orderBy: { id: "asc" }, take: 1000 });
    if (!rows.length) break;
    const r = await db.privacyNoticeSend.createMany({
      data: rows.map((c) => ({ contactId: c.id, version: s.version, email: c.email!.trim().toLowerCase(), origin: opts.origin.slice(0, 200), queuedById: opts.userId })),
      skipDuplicates: true,
    });
    made += r.count;
    // Those just owed drop out of the next read; nothing new owed means nothing more to read.
    if (rows.length < 1000 || r.count === 0) break;
  }
  return made;
}

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(company|grievanceName|grievanceEmail)\}/g, (_, k: string) => values[k] ?? "");

/** One owed notice, sent — or skipped with why: they've stopped hearing from the business, or the address bounced. */
async function sendOne(row: { id: string; contactId: string; email: string; version: number }, ctx: { values: Record<string, string>; origin: string; subject: string; body: string }) {
  const contact = await db.contact.findUnique({ where: { id: row.contactId }, select: { name: true, email: true, preferenceToken: true } });
  if (!contact?.email) return db.privacyNoticeSend.update({ where: { id: row.id }, data: { status: "SKIPPED", reason: "No email address any more" } });
  const address = contact.email.trim().toLowerCase();
  const stopped = await db.suppression.findFirst({ where: { scope: "EMAIL", value: address, reason: { in: ["UNSUBSCRIBED", "HARD_BOUNCE", "COMPLAINT", "INVALID"] } }, select: { reason: true } });
  if (stopped) return db.privacyNoticeSend.update({ where: { id: row.id }, data: { status: "SKIPPED", reason: stopped.reason === "UNSUBSCRIBED" ? "They had already stopped our emails" : "The address doesn't take mail" } });
  let token = contact.preferenceToken;
  if (!token) {
    token = newToken();
    await db.contact.update({ where: { id: row.contactId }, data: { preferenceToken: token } });
  }
  const link = `${ctx.origin}/preferences/${token}`;
  const first = contact.name.trim().split(/\s+/)[0] ?? "";
  const words = fill(ctx.body, ctx.values);
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">
<p>Hi${first ? ` ${escapeHtml(first)}` : ""},</p>
${words
  .split(/\n{2,}/)
  .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
  .join("\n")}
<p style="margin:24px 0"><a href="${link}" style="color:#0249fe">Stop marketing emails, or choose what you hear about</a></p>
</div>`;
  const text = `Hi${first ? ` ${first}` : ""},\n\n${words}\n\nStop marketing emails, or choose what you hear about: ${link}`;
  const sent = await deliverNow({ to: address, toName: contact.name, subject: fill(ctx.subject, ctx.values), html, text }, "TRANSACTIONAL", { delivering: true });
  return db.privacyNoticeSend.update({ where: { id: row.id }, data: sent.ok ? { status: "SENT", sentAt: new Date(), reason: null } : { status: "FAILED", reason: sent.error.slice(0, 300) } });
}

/** The heartbeat's part: owed notices sent, a batch at a time. Null when there's no notice. */
export async function sendOwedNotices(opts: { budgetMs: number; batch?: number } = { budgetMs: 20_000 }): Promise<{ sent: number; skipped: number; failed: number } | null> {
  const s = await privacySettings();
  if (!s?.version) return null;
  const rows = await db.privacyNoticeSend.findMany({ where: { status: "WAITING" }, orderBy: { queuedAt: "asc" }, take: opts.batch ?? 100, select: { id: true, contactId: true, email: true, version: true } });
  if (!rows.length) return { sent: 0, skipped: 0, failed: 0 };
  const [org, origin] = await Promise.all([getOrganisation(), tenantOrigin()]);
  const values = { company: org.tradeName || org.legalName || "us", grievanceName: s.grievanceName || "our privacy contact", grievanceEmail: s.grievanceEmail || "" };
  const notices = new Map((await db.privacyNotice.findMany({ where: { version: { in: [...new Set(rows.map((r) => r.version))] } } })).map((n) => [n.version, n]));
  const started = Date.now();
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const row of rows) {
    if (Date.now() - started > opts.budgetMs) break;
    const notice = notices.get(row.version)!;
    const done = await sendOne(row, { values, origin, subject: notice.subject, body: notice.body });
    if (done.status === "SENT") out.sent += 1;
    else if (done.status === "SKIPPED") out.skipped += 1;
    else out.failed += 1;
  }
  return out;
}

/** Failed notices waiting again — after the mail route is fixed. */
export async function retryFailedNotices(): Promise<number> {
  return (await db.privacyNoticeSend.updateMany({ where: { status: "FAILED" }, data: { status: "WAITING", reason: null } })).count;
}
