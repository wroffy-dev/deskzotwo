/**
 * check:dpdp-toolkit — the DPDP toolkit, phase 1 (owner, 28 Nov 2026 — src/lib/privacy).
 *
 *   · The privacy notice: a new version only when its words change; owed to existing contacts who can get it — never
 *     to one without an address, who has left, or a reseller's customer — once a version; sent by the heartbeat with the
 *     person's own preference link, and passed over for somebody who already stopped the business's email.
 *   · A list of the business's own customers uploaded with no opt-in on record: consent "by the privacy notice", owed.
 *   · The old system's unsubscribes: held back, the contacts at them unsubscribed; a "no" here never softened by a bounce.
 *   · Consent by hand: recorded with its evidence; withdrawn from everything, the address held back too; the register.
 *   · Who may: the settings for admins only; a contact's record for whoever works with that company's contacts.
 *
 * Its companies, contacts, notices and suppressions are made here and removed; the workspace's privacy settings are put
 * back as they were. No mail leaves — the transactional route is a stand-in that records.
 *
 *   npm run check:dpdp-toolkit
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let actor: { id: string; role: string; name: string; email: string } | null = null;
const sent: { to: string; subject: string; html: string; text: string }[] = [];
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/marketing/pipeline" && String((parent as { filename?: string })?.filename ?? "").includes("privacy")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return {
      ...real,
      deliverNow: async (m: { to: string; subject: string; html: string; text: string }) => {
        sent.push(m);
        return m.to.startsWith("fails") ? { ok: false, error: "The stand-in refused it." } : { ok: true, provider: "stand-in", fromEmail: null };
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const notice = require("../src/lib/privacy/notice") as typeof import("../src/lib/privacy/notice");
  const consents = require("../src/lib/privacy/consents") as typeof import("../src/lib/privacy/consents");
  const old = require("../src/lib/privacy/old-unsubscribes") as typeof import("../src/lib/privacy/old-unsubscribes");
  const lists = require("../src/lib/marketing/list-import") as typeof import("../src/lib/marketing/list-import");
  const actions = require("../src/actions/privacy") as typeof import("../src/actions/privacy");

  const TAG = "Zzprobe dpdp";
  const D = "zzprobe-dpdp.example";
  const ROLE = "ZZPROBE_DPDP";
  const keepSettings = await db.privacySettings.findUnique({ where: { id: "default" } });
  const keepTop = (await db.privacyNotice.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  const clean = async () => {
    const companies = (await db.company.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } })).map((c) => c.id);
    const contactIds = (await db.contact.findMany({ where: { companyId: { in: companies } }, select: { id: true } })).map((c) => c.id);
    await db.privacyNoticeSend.deleteMany({ where: { contactId: { in: contactIds } } });
    await db.marketingList.deleteMany({ where: { name: { startsWith: TAG } } });
    await db.contactConsent.deleteMany({ where: { contactId: { in: contactIds } } });
    await db.suppression.deleteMany({ where: { value: { endsWith: D } } });
    await db.contact.deleteMany({ where: { companyId: { in: companies } } });
    await db.companyLocation.deleteMany({ where: { companyId: { in: companies } } });
    await db.company.deleteMany({ where: { id: { in: companies } } });
    await db.user.deleteMany({ where: { role: ROLE } });
    await db.rolePermission.deleteMany({ where: { role: ROLE } });
    await db.role.deleteMany({ where: { key: ROLE } });
  };
  await clean();
  const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true }, select: { id: true, role: true, name: true, email: true } });
  try {
    const company = await db.company.create({ data: { name: `${TAG} Acme Pvt Ltd`, normalizedName: `${TAG} acme`.toLowerCase(), relationshipType: "CLIENT", createdById: admin.id }, select: { id: true } });
    const reseller = await db.company.create({ data: { name: `${TAG} Reseller Ltd`, normalizedName: `${TAG} reseller`.toLowerCase(), relationshipType: "RESELLER", createdById: admin.id }, select: { id: true } });
    const endCustomer = await db.company.create({ data: { name: `${TAG} End Customer Ltd`, normalizedName: `${TAG} end`.toLowerCase(), relationshipType: "CLIENT", managedByResellerId: reseller.id, createdById: admin.id }, select: { id: true } });
    const person = (name: string, email: string | null, more: Record<string, unknown> = {}, companyId = company.id) => db.contact.create({ data: { companyId, name, email, ...more }, select: { id: true } });
    const asha = await person("Asha Probe", `asha@${D}`);
    const ravi = await person("Ravi Probe", `ravi@${D}`);
    const noMail = await person("No Mail Probe", null);
    const gone = await person("Gone Probe", `gone@${D}`, { leftAt: new Date() });
    const hidden = await person("Hidden Probe", `hidden@${D}`, {}, endCustomer.id);
    const stopped = await person("Stopped Probe", `stopped@${D}`);
    const failing = await person("Fails Probe", `fails@${D}`);
    await db.suppression.create({ data: { scope: "EMAIL", value: `stopped@${D}`, reason: "UNSUBSCRIBED" } });
    const ours = [asha.id, ravi.id, noMail.id, gone.id, hidden.id, stopped.id, failing.id];

    console.log("\n— The notice —\n");
    const first = await notice.savePrivacy({ grievanceName: "Priya Officer", grievanceEmail: `privacy@${D}`, subject: "How {company} uses your details", body: `${notice.DEFAULT_NOTICE.body} (zz probe)` }, admin.id);
    const again = await notice.savePrivacy({ grievanceName: "Priya Officer", grievanceEmail: `privacy@${D}`, subject: "How {company} uses your details", body: `${notice.DEFAULT_NOTICE.body} (zz probe)` }, admin.id);
    ok("a notice saved is a new version", first.newVersion && first.version > keepTop);
    ok("  the same words again aren't", !again.newVersion && again.version === first.version);

    const owed = await notice.oweNotice({ contactIds: ours, origin: "existing contacts", userId: admin.id });
    const rows = await db.privacyNoticeSend.findMany({ where: { contactId: { in: ours } }, select: { contactId: true } });
    const got = new Set(rows.map((r) => r.contactId));
    ok("it's owed to existing contacts with an address", got.has(asha.id) && got.has(ravi.id) && got.has(stopped.id) && got.has(failing.id), { owed });
    ok("  not to one without an address, who has left, or a reseller's customer", !got.has(noMail.id) && !got.has(gone.id) && !got.has(hidden.id));
    ok("  and never twice a version", (await notice.oweNotice({ contactIds: ours, origin: "again", userId: admin.id })) === 0);

    await db.privacyNoticeSend.updateMany({ where: { status: "WAITING", NOT: { contactId: { in: ours } } }, data: { queuedAt: new Date(Date.now() + 86_400_000) } });
    const result = await notice.sendOwedNotices({ budgetMs: 60_000, batch: 500 });
    const byContact = new Map((await db.privacyNoticeSend.findMany({ where: { contactId: { in: ours } }, select: { contactId: true, status: true, reason: true } })).map((r) => [r.contactId, r]));
    ok("the heartbeat sends it", byContact.get(asha.id)?.status === "SENT" && byContact.get(ravi.id)?.status === "SENT", result);
    ok("  passes over somebody who already stopped the business's email", byContact.get(stopped.id)?.status === "SKIPPED" && /stopped/.test(byContact.get(stopped.id)?.reason ?? ""));
    ok("  and says which failed", byContact.get(failing.id)?.status === "FAILED");
    const mail = sent.find((m) => m.to === `asha@${D}`);
    const token = (await db.contact.findUniqueOrThrow({ where: { id: asha.id }, select: { preferenceToken: true } })).preferenceToken;
    ok("  with the person's own link to stop marketing, and whom to write to", !!mail && !!token && mail.html.includes(`/preferences/${token}`) && mail.text.includes(`privacy@${D}`) && !mail.subject.includes("{company}"), mail?.subject);
    ok("  failed ones can be tried again", (await notice.retryFailedNotices()) >= 1);

    console.log("\n— A list of our own customers —\n");
    // A real mail domain: the upload checks each address takes mail. Made-up mailboxes, never mailed — no mail leaves.
    const stamp = Date.now().toString(36);
    const csv = `Email,Name,Company\nzzprobe-dpdp-meera-${stamp}@outlook.com,Meera Probe,${TAG} Acme Pvt Ltd\nzzprobe-dpdp-kiran-${stamp}@outlook.com,Kiran Probe,${TAG} Acme Pvt Ltd\n`;
    const imported = await lists.importMarketingList({ userId: admin.id, name: `${TAG} old CRM`, fileName: "old.csv", csvText: csv, consentNote: "Our own customers and contacts, no opt-in on record; the privacy notice is owed to each", topics: ["OFFERS"], consentSource: "NOTICE" });
    ok("the list comes in", imported.ok, imported.ok ? "" : imported.error);
    if (imported.ok) {
      const members = await db.marketingListMember.findMany({ where: { listId: imported.data.listId }, select: { contactId: true } });
      const memberConsents = await db.contactConsent.findMany({ where: { contactId: { in: members.map((m) => m.contactId) }, topic: "OFFERS" }, select: { source: true, status: true } });
      ok("  its consent recorded as by the privacy notice", memberConsents.length === 2 && memberConsents.every((c) => c.source === "NOTICE" && c.status === "SUBSCRIBED"), memberConsents);
      const listOwed = await notice.oweNotice({ contactIds: members.map((m) => m.contactId), origin: `the list "${TAG} old CRM"`, userId: admin.id });
      ok("  and the notice owed to each", listOwed === 2);
      ours.push(...members.map((m) => m.contactId));
    }

    console.log("\n— The old system's unsubscribes —\n");
    await db.suppression.create({ data: { scope: "EMAIL", value: `ravi@${D}`, reason: "UNSUBSCRIBED" } });
    const parsed = old.parseOldUnsubscribes(`Email,Status\nasha@${D},unsubscribed\nravi@${D},hard bounce\nspam@${D},Spam complaint\nnot an address,\n`);
    ok("the file is read, reasons and all", parsed.rows.length === 3 && parsed.invalid === 1 && parsed.rows.find((r) => r.email === `spam@${D}`)?.reason === "COMPLAINT");
    const brought = await old.importOldUnsubscribes(`Email,Status\nasha@${D},unsubscribed\nravi@${D},hard bounce\nspam@${D},Spam complaint\n`, "old-unsubs.csv", admin.id);
    ok("they're brought across", brought.ok && brought.data.addresses === 3 && brought.data.contacts >= 1, brought);
    const sup = new Map((await db.suppression.findMany({ where: { value: { in: [`asha@${D}`, `ravi@${D}`, `spam@${D}`] } }, select: { value: true, reason: true } })).map((s) => [s.value, s.reason]));
    ok("  every address held back", sup.get(`asha@${D}`) === "UNSUBSCRIBED" && sup.get(`spam@${D}`) === "COMPLAINT");
    ok("  a no already here isn't softened by a bounce", sup.get(`ravi@${D}`) === "UNSUBSCRIBED");
    const ashaConsents = await db.contactConsent.findMany({ where: { contactId: asha.id }, select: { status: true } });
    ok("  the contact at it unsubscribed from every topic", ashaConsents.length >= 6 && ashaConsents.every((c) => c.status === "UNSUBSCRIBED"));

    console.log("\n— Consent by hand, and the register —\n");
    const chosen = await consents.recordConsent(failing.id, ["OFFERS", "EVENTS"], "VERBAL", "Asked on our call of 12 Nov for offers and events", admin.id);
    const fRows = await db.contactConsent.findMany({ where: { contactId: failing.id }, select: { topic: true, status: true, source: true, evidence: true, capturedById: true } });
    ok("consent recorded, with how and the evidence", chosen === 2 && fRows.length === 2 && fRows.every((r) => r.status === "SUBSCRIBED" && r.source === "VERBAL" && r.capturedById === admin.id && /12 Nov/.test(r.evidence ?? "")));
    await consents.withdrawConsent(failing.id, ["EVENTS"], "asked by phone", admin.id);
    const events = await db.contactConsent.findUniqueOrThrow({ where: { contactId_channel_topic: { contactId: failing.id, channel: "EMAIL", topic: "EVENTS" } } });
    ok("  withdrawn as a date, the record kept", events.status === "UNSUBSCRIBED" && !!events.withdrawnAt);
    await consents.withdrawConsent(failing.id, "ALL", "asked by email to stop everything", admin.id);
    ok("  from everything: every topic, and the address held back", (await db.contactConsent.count({ where: { contactId: failing.id, status: "SUBSCRIBED" } })) === 0 && (await db.suppression.count({ where: { value: `fails@${D}`, reason: "UNSUBSCRIBED" } })) === 1);
    const reg = await consents.consentRegister({ q: "Fails Probe", status: "UNSUBSCRIBED" });
    ok("the register finds them, filtered", reg.total >= 6 && reg.rows.every((r) => r.contactName === "Fails Probe" && r.status === "UNSUBSCRIBED"));
    ok("  a notice's consent reads as such", consents.SOURCE_LABELS.NOTICE.includes("Privacy notice"));

    console.log("\n— Who may —\n");
    await db.role.create({ data: { key: ROLE, name: TAG } });
    actor = await db.user.create({ data: { name: `${TAG} rep`, email: `rep@ours-${D}`, role: ROLE, passwordHash: "x".repeat(60) }, select: { id: true, role: true, name: true, email: true } });
    ok("somebody who isn't an admin can't change the settings", !(await actions.savePrivacySettings({ grievanceName: "X", grievanceEmail: `x@${D}`, subject: "Subject here", body: "x".repeat(50) })).ok && (await actions.getPrivacy()) === null);
    ok("  nor send the notice", !(await actions.sendNoticeToExisting()).ok);
    ok("  nor read the register", (await actions.getConsentRegister({})) === null);
    ok("somebody without contacts can't see a contact's record", (await actions.getContactPrivacy(asha.id)) === null && !(await actions.recordContactConsent(asha.id, { topics: ["OFFERS"], source: "VERBAL", evidence: "x".repeat(20) })).ok);
    actor = admin;
    const record = await actions.getContactPrivacy(failing.id);
    ok("an admin sees it, consents and notices", !!record && record.consents.length >= 6 && record.notices.length === 1);
    ok("  evidence is needed to record consent", !(await actions.recordContactConsent(failing.id, { topics: ["OFFERS"], source: "VERBAL", evidence: "ok" })).ok);
  } finally {
    await clean();
    // The workspace's privacy settings as they were; this suite's notice versions gone.
    await db.privacyNoticeSend.deleteMany({ where: { version: { gt: keepTop } } });
    await db.privacyNotice.deleteMany({ where: { version: { gt: keepTop } } });
    if (keepSettings) await db.privacySettings.update({ where: { id: "default" }, data: { grievanceName: keepSettings.grievanceName, grievanceEmail: keepSettings.grievanceEmail, noticeVersion: keepSettings.noticeVersion } });
    else await db.privacySettings.deleteMany({ where: { id: "default" } });
  }

  await db.$disconnect();
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

void main();
