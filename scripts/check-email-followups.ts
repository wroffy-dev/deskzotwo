/**
 * check:email-followups — email follow-ups (owner, 27 Nov 2026: "3, 5, 7 good to go" — src/lib/email-followups).
 *
 *   · The rules: a bounce and the addresses that failed — never the people copied, never a delay, a full mailbox or a
 *     spam refusal; an auto-reply saying somebody left; a plain "thanks"; when each quote follow-up is due; the limits.
 *   · Bounces and "has left", read with the mail (src/lib/mail-reading/server.ts `readOne`, a fake inbox): off, nothing;
 *     on, the contact's address marked not working and their account manager told, once; the auto-reply passed on once.
 *   · Waiting replies: who waits (not a thanks, a copy, an automated sender, a vendor), the reminder once in working
 *     hours, the manager told once later — without the subject — and answered by a reply in any mailbox read.
 *   · Quote follow-ups: off until on; day 3 drafted for the salesperson with the people it went to; only they send it, as a
 *     reply in the quote's thread, on its email log; day 8 the second; a reply sets it aside; near expiry the last; set
 *     aside, stopped; accepted, set aside by itself.
 *
 * Nothing leaves: mail sends, the inbox and notices are stand-ins. Local workspace, its own records (Zz Follow …).
 *
 *   npm run check:email-followups
 */
import "dotenv/config";
import Module from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

type Actor = { id: string; name: string; email: string; role: string };
let actor: Actor | null = null;
type Told = { userId: string; type: string; title: string; message?: string; link?: string };
const told: Told[] = [];
type Sent = { subject: string; to: { name: string | null; email: string }[]; text: string; thread?: { messageId: string; inReplyTo?: string; references?: string[] } };
const sends: Sent[] = [];
type FakeMail = { providerId: string; threadId: string | null; fromEmail: string; fromName: string | null; to: string[]; cc: string[]; subject: string; sentAt: Date; snippet: string; bodyText: string; hasAttachments: boolean };
let inbox: FakeMail[] = [];
const mailboxes: Record<string, string> = {};

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "next/navigation") return { notFound() {}, redirect() {}, useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() };
  if (request === "@/lib/session" || request.endsWith("/lib/session")) {
    return {
      requireUser: async () => {
        if (!actor) throw new Error("no actor");
        return actor;
      },
      currentUser: async () => actor,
      viewAsContext: async () => null,
      refuseWhileViewingAs: async () => null,
    };
  }
  if (request === "@/lib/notify" || request.endsWith("/lib/notify")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, notifyUser: async (n: Told) => void told.push(n) };
  }
  if (request === "@/lib/mail/mailbox" || request.endsWith("/lib/mail/mailbox")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return {
      ...real,
      workplaceAccess: async (userId: string) =>
        mailboxes[userId] ? { ok: true, token: "zz", connection: { provider: "GOOGLE", mailbox: mailboxes[userId], displayName: null, zoho: null } } : { ok: false, error: "no mailbox", reconnect: true },
      mailboxState: async (userId: string) => ({ state: "connected", provider: "GOOGLE", mailbox: mailboxes[userId] ?? "zz@zz-own.test" }),
    };
  }
  if (request === "@/lib/mail-reading/providers" || request.endsWith("/lib/mail-reading/providers")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, readMailbox: async () => ({ ok: true, mails: inbox, more: false }) };
  }
  if (request === "@/lib/documents/mail-route" || request.endsWith("/lib/documents/mail-route")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return {
      ...real,
      documentSender: async () => ({ mode: "OWN", choice: "OWN", from: "your Gmail", company: null }),
      sendDocumentMail: async (_choice: string, mail: Sent) => {
        sends.push(mail);
        return { ok: true, from: "owner@zz-own.test", via: "OWN", label: "your Gmail" };
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const rules = require("../src/lib/email-followups/rules") as typeof import("../src/lib/email-followups/rules");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const ours = new Set(["zz-own.test"]);
  const ctx = { mailbox: "rep@zz-own.test", ours };

  section("1. Bounces, read from the notice's own words");
  const gmail = rules.deliveryNotice(
    {
      fromEmail: "mailer-daemon@googlemail.com",
      fromName: "Mail Delivery Subsystem",
      subject: "Delivery Status Notification (Failure)",
      text: "** Address not found **\n\nYour message wasn't delivered to ravi@acme.example because the address couldn't be found, or is unable to receive mail.\n\nThe response from the remote server was:\n550 5.1.1 The email account that you tried to reach does not exist.\n\n----- Original message -----\n\nFrom: Rep <rep@zz-own.test>\nTo: ravi@acme.example\nCc: meera@acme.example\nSubject: Quote",
    },
    ctx,
  );
  ok("Gmail's 'address not found': the address that failed, not the one copied", JSON.stringify(gmail?.failed) === JSON.stringify(["ravi@acme.example"]), gmail);
  const outlook = rules.deliveryNotice(
    {
      fromEmail: "postmaster@zz-own.test",
      fromName: "Microsoft Outlook",
      subject: "Undeliverable: Proposal for licences",
      text: "Your message to rahul@client.example couldn't be delivered.\nrahul wasn't found at client.example.\n\nRemote Server returned '550 5.1.10 RESOLVER.ADR.RecipientNotFound; Recipient not found by SMTP address lookup'\n\nOriginal message headers:\nFrom: Rep <rep@zz-own.test>\nTo: <rahul@client.example>\nCC: <boss@client.example>",
    },
    ctx,
  );
  ok("Microsoft 365's 'Undeliverable': the recipient, never the people in the original headers", JSON.stringify(outlook?.failed) === JSON.stringify(["rahul@client.example"]), outlook);
  const exim = rules.deliveryNotice(
    {
      fromEmail: "mailer-daemon@mx.client.example",
      fromName: null,
      subject: "Mail delivery failed: returning message to sender",
      text: "This message was created automatically by mail delivery software.\n\nA message that you sent could not be delivered to one or more of its\nrecipients. This is a permanent error. The following address(es) failed:\n\n  old.person@client.example\n    host mx.client.example\n    SMTP error from remote mail server after RCPT TO:<old.person@client.example>:\n    550 5.1.1 User unknown\n\n------ This is a copy of the message, including all the headers. ------\nTo: old.person@client.example\nCc: still.here@client.example",
    },
    ctx,
  );
  ok("a mail server's 'following addresses failed' list", JSON.stringify(exim?.failed) === JSON.stringify(["old.person@client.example"]), exim);
  ok(
    "a delay is not a bounce",
    rules.deliveryNotice({ fromEmail: "mailer-daemon@googlemail.com", fromName: "Mail Delivery Subsystem", subject: "Delivery Status Notification (Delay)", text: "Your message to ravi@acme.example has not been delivered yet. Will retry for 47 more hours." }, ctx) === null,
  );
  ok(
    "a full mailbox, or a refusal as spam, isn't the address not working",
    rules.deliveryNotice({ fromEmail: "postmaster@zz-own.test", fromName: "Microsoft Outlook", subject: "Undeliverable: Hi", text: "Your message to ravi@acme.example couldn't be delivered.\n554 5.2.2 mailbox full; quota exceeded" }, ctx) === null &&
      rules.deliveryNotice({ fromEmail: "postmaster@zz-own.test", fromName: "Microsoft Outlook", subject: "Undeliverable: Hi", text: "Your message to ravi@acme.example couldn't be delivered.\n550 5.7.1 Message rejected as spam by Content Filtering." }, ctx) === null,
  );
  ok(
    "a person's email that only says 'undeliverable' isn't a bounce",
    rules.deliveryNotice({ fromEmail: "meera@acme.example", fromName: "Meera", subject: "Undeliverable items in the shipment", text: "The address ravi@acme.example does not exist any more." }, ctx) === null,
  );

  section("2. An auto-reply saying somebody left; a plain thanks");
  const left = rules.leftCompanyHint({ fromEmail: "priya@acme.example", subject: "Automatic reply: Quote", text: "Thank you for your email. I am no longer with Acme Pvt Ltd. For your account please write to sunil@acme.example.\n\nRegards" }, ctx);
  ok("'no longer with' in an auto-reply: the sentence, and the address it gives", !!left && /no longer with Acme/.test(left.said) && JSON.stringify(left.others) === JSON.stringify(["sunil@acme.example"]), left);
  ok("an out-of-office that doesn't say they left: nothing", rules.leftCompanyHint({ fromEmail: "priya@acme.example", subject: "Out of office", text: "I'm on leave until Monday. For urgent matters write to sunil@acme.example." }, ctx) === null);
  ok("a person writing that somebody left (not an auto-reply): not guessed at", rules.leftCompanyHint({ fromEmail: "meera@acme.example", subject: "Re: Quote", text: "Priya has left the company, please deal with me." }, ctx) === null);
  ok("'Thanks!' and 'Ok, noted.' wait for nothing", rules.needsNoReply("Thanks!\n\nMeera\nAcme") && rules.needsNoReply("Ok, noted.\nRegards, Meera"));
  ok("'Thanks. Please share the revised quote.' waits", !rules.needsNoReply("Thanks. Please share the revised quote.\n\nMeera"));
  ok("  so does a question, and a thanks with a request after it", !rules.needsNoReply("Can you send the invoice?") && !rules.needsNoReply("Thanks\n\nCould you also add 5 users?"));
  ok("a thread without its Re:s", rules.threadKey("RE: Fwd: Re:  Quote 12") === "quote 12");

  section("3. When a quote's follow-up is due, and the limits");
  const today = new Date("2026-12-01T00:00:00Z");
  const at = (days: number) => new Date(today.getTime() + 6 * HOUR - days * DAY);
  const due = (emailedDaysAgo: number, made: number[] = [], validIn: number | null = 30) =>
    rules.dueStep({ emailedAt: at(emailedDaysAgo), validUntil: validIn === null ? null : new Date(today.getTime() + validIn * DAY), today, now: new Date(today.getTime() + 6 * HOUR), made: new Set(made), firstDays: 3, secondDays: 7, expiryDays: 2 });
  ok("day 2: nothing; day 3: the first", due(2) === null && due(3) === 1);
  ok("day 8 with nothing made: the second, not the first then the second", due(8) === 2);
  ok("the first made on day 5: nothing more until day 7", due(5, [1]) === null && due(7, [1]) === 2);
  ok("valid two more days: the last one, whatever else", due(4, [1], 2) === 3 && due(9, [1, 2], 1) === 3);
  ok("emailed today, expiring tomorrow: not the same day", due(0, [], 1) === null);
  ok("expired, or the last one made: nothing", due(5, [], -1) === null && due(20, [1, 2, 3], 1) === null);
  ok("no valid-until date: no last one", due(20, [1, 2], null) === null);
  const defaults = rules.DEFAULT_CONFIG;
  ok("the defaults are allowed", rules.configRefusal(defaults) === null);
  ok("the manager told before the reminder: refused", !!rules.configRefusal({ ...defaults, nudgeAfterHours: 48, escalateAfterHours: 24 }));
  ok("the second follow-up before the first: refused", !!rules.configRefusal({ ...defaults, quoteFirstDays: 7, quoteSecondDays: 3 }));
  ok("quote follow-ups on with none set: refused", !!rules.configRefusal({ ...defaults, quotesOn: true, quoteFirstDays: 0, quoteSecondDays: 0, quoteExpiryDays: 0 }));
  const body = rules.quoteFollowUpBody(1, { names: "Asha and Ravi", label: "Proposal", number: "QT-12", sentOn: "27 Nov 2026", validUntil: null, senderName: "Sachin" });
  ok("the first follow-up's words: their names, the number, the sender", /^Hi Asha and Ravi,/.test(body) && /proposal QT-12/.test(body) && /Sachin$/.test(body));
  const heartbeat = readFileSync("src/lib/marketing/heartbeat.ts", "utf8");
  ok("the heartbeat runs both", /runUnanswered\(\)/.test(heartbeat) && /runQuoteFollowUps\(\)/.test(heartbeat));

  // ─── The database ───────────────────────────────────────────────────────────────────────────────────────────────
  process.env.DESKZO_TENANCY_FALLBACK ??= "legacy";
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const server = require("../src/lib/mail-reading/server") as typeof import("../src/lib/mail-reading/server");
  const unanswered = require("../src/lib/email-followups/unanswered") as typeof import("../src/lib/email-followups/unanswered");
  const quotes = require("../src/lib/email-followups/quotes") as typeof import("../src/lib/email-followups/quotes");
  const actions = require("../src/actions/email-followups") as typeof import("../src/actions/email-followups");
  const { sendTimeFor } = require("../src/lib/nurture/replies") as typeof import("../src/lib/nurture/replies");
  const { workspaceClock } = require("../src/lib/time/workspace") as typeof import("../src/lib/time/workspace");
  const { createElement } = require("react") as typeof import("react");
  const { renderToStaticMarkup } = require("react-dom/server") as typeof import("react-dom/server");
  const { QuoteFollowUpCard } = require("../src/components/documents/quote-follow-up-card") as typeof import("../src/components/documents/quote-follow-up-card");
  const { EmailFollowUpsSettings } = require("../src/components/settings/email-followups-settings") as typeof import("../src/components/settings/email-followups-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const admin = await db.user.findFirst({ where: { active: true, isSuperAdmin: true }, select: { id: true, name: true, email: true, role: true, managerId: true } });
  if (!admin) throw new Error("no super admin");
  const free = await db.user.findMany({ where: { active: true, isSuperAdmin: false, mailConnection: null }, take: 2, select: { id: true, name: true, email: true, role: true, managerId: true } });
  if (free.length < 2) throw new Error("Needs two active people without a mailbox in the local database.");
  const [rep, manager] = free as [(typeof free)[number], (typeof free)[number]];
  actor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };

  const run = randomUUID().slice(0, 6);
  const acme = `acme-${run}.example`;
  const repMailbox = `zz-rep-${run}@zz-own-${run}.example`;
  mailboxes[rep.id] = repMailbox;
  const clock = await workspaceClock();
  // A moment in working hours, so reminders and drafts go; every fixture is placed around it.
  const now = sendTimeFor(new Date(), clock.zone);
  const t0 = new Date(Math.min(Date.now(), now.getTime()) - 60_000);

  const settingsBefore = await db.emailFollowUpSettings.findUnique({ where: { id: "global" } });
  const readingBefore = await db.mailReadSettings.findUnique({ where: { id: "default" }, select: { enabled: true } });
  const companyIds: string[] = [];
  const docIds: string[] = [];
  const settingsFor = (over: Partial<import("../src/lib/email-followups/rules").FollowUpConfig>) => ({ ...rules.DEFAULT_CONFIG, ...over });

  try {
    await db.emailFollowUpSettings.deleteMany({ where: { id: "global" } });
    const company = await db.company.create({ data: { name: `Zz Follow ${run} Acme`, normalizedName: `zz follow ${run} acme`, createdById: admin.id, ownerUserId: admin.id }, select: { id: true, companySeq: true } });
    companyIds.push(company.id);
    const vendor = await db.company.create({ data: { name: `Zz Follow ${run} Vendor`, normalizedName: `zz follow ${run} vendor`, createdById: admin.id, relationshipType: "VENDOR" }, select: { id: true } });
    companyIds.push(vendor.id);
    const contact = (name: string, local: string, companyId = company.id, domain = acme) =>
      db.contact.create({ data: { companyId, name, email: `${local}.${run}@${domain}`, createdByUserId: admin.id }, select: { id: true, email: true, name: true } });
    const meera = await contact("Meera Zzfollow", "meera");
    const ravi = await contact("Ravi Zzfollow", "ravi");
    const priya = await contact("Priya Zzfollow", "priya");
    const asha = await contact("Asha Zzfollow", "asha");
    const vend = await contact("Vik Zzvendor", "vik", vendor.id, `ven-${run}.example`);

    await db.mailConnection.create({ data: { userId: rep.id, provider: "GOOGLE", mailbox: repMailbox, refreshTokenCipher: "x", scopes: "https://www.googleapis.com/auth/gmail.readonly" } });
    await db.mailReadSettings.upsert({ where: { id: "default" }, create: { id: "default", enabled: true }, update: { enabled: true } });
    await db.mailReadGrant.create({ data: { userId: rep.id, agent: "followups" } });
    await db.mailReadCursor.create({ data: { userId: rep.id, since: new Date(now.getTime() - 10 * DAY) } });

    section("4. Settings");
    const view0 = await actions.getEmailFollowUpSettings();
    ok("an admin sees them all off, with the mailbox read for follow-ups counted", !!view0 && !view0.unansweredOn && !view0.bouncesOn && !view0.quotesOn && view0.readingOn && view0.readers >= 1, view0 && { readers: view0.readers });
    ok("  limits refused with words", !(await actions.saveEmailFollowUpSettings(settingsFor({ unansweredOn: true, nudgeAfterHours: 1 }))).ok);
    const settingsHtml = renderToStaticMarkup(createElement(EmailFollowUpsSettings, { settings: view0! }));
    ok(
      "the settings card renders its three switches, the hours and days, and which mailboxes are read",
      /Email follow-ups/.test(settingsHtml) && /customer emails waiting for their reply/.test(settingsHtml) && /bounced addresses and contacts who have left/.test(settingsHtml) && /follow-ups to quotes that were emailed/.test(settingsHtml) && /value="24"/.test(settingsHtml) && /value="48"/.test(settingsHtml) && /mailbox is read for follow-ups/.test(settingsHtml),
      settingsHtml.slice(0, 300),
    );

    section("5. Bounces and 'has left', read with the mail");
    const mail = (over: Partial<FakeMail>): FakeMail => ({ providerId: `zz-${run}-${randomUUID().slice(0, 8)}`, threadId: null, fromEmail: "", fromName: null, to: [repMailbox], cc: [], subject: "", sentAt: new Date(now.getTime() - HOUR), snippet: "", bodyText: "", hasAttachments: false, ...over });
    inbox = [
      mail({
        fromEmail: "mailer-daemon@googlemail.com",
        fromName: "Mail Delivery Subsystem",
        subject: "Delivery Status Notification (Failure)",
        bodyText: `** Address not found **\n\nYour message wasn't delivered to ${ravi.email} because the address couldn't be found, or is unable to receive mail.\n\n550 5.1.1 The email account that you tried to reach does not exist.\n\n----- Original message -----\nTo: ${ravi.email}\nCc: ${meera.email}`,
      }),
      mail({ fromEmail: "mailer-daemon@googlemail.com", fromName: "Mail Delivery Subsystem", subject: "Delivery Status Notification (Delay)", bodyText: `Your message to ${meera.email} has not been delivered yet. Will retry.` }),
      mail({ fromEmail: priya.email!, fromName: priya.name, subject: "Automatic reply: Quote", bodyText: `Thank you for your email. I am no longer with Acme. Please write to sunil.${run}@${acme} instead.` }),
    ];
    await server.readOne(rep.id, new Date(now.getTime() - 2 * DAY));
    const raviOff = await db.contact.findUnique({ where: { id: ravi.id }, select: { emailStatus: true } });
    ok("switched off: a bounce read past, nothing marked", raviOff?.emailStatus !== "INVALID" && !told.some((t) => t.type === "CONTACT_EMAIL_PROBLEM"));
    ok("switched on", (await actions.saveEmailFollowUpSettings(settingsFor({ bouncesOn: true }))).ok);
    await server.readOne(rep.id, new Date(now.getTime() - 2 * DAY));
    const raviOn = await db.contact.findUnique({ where: { id: ravi.id }, select: { emailStatus: true, emailCheckMethod: true, emailCheckedValue: true, emailCheckDetail: true } });
    const meeraOn = await db.contact.findUnique({ where: { id: meera.id }, select: { emailStatus: true } });
    ok("the address that bounced is marked not working, as reported", raviOn?.emailStatus === "INVALID" && raviOn.emailCheckMethod === "REPORTED" && raviOn.emailCheckedValue === ravi.email && /^Bounced: an email to it from/.test(raviOn.emailCheckDetail ?? ""), raviOn);
    ok("  the one only copied, and the one only delayed, aren't", meeraOn?.emailStatus !== "INVALID");
    const bounceNotes = told.filter((t) => t.type === "CONTACT_EMAIL_PROBLEM" && t.title.includes("bounced"));
    ok("  the account manager is told, linked to the company", bounceNotes.length === 1 && bounceNotes[0]!.userId === admin.id && /Ravi Zzfollow/.test(bounceNotes[0]!.title) && !!bounceNotes[0]!.link?.startsWith("/companies/"), bounceNotes);
    const hint = await db.contactLeftHint.findUnique({ where: { contactId: priya.id } });
    const leftNotes = told.filter((t) => t.type === "CONTACT_EMAIL_PROBLEM" && /may have left/.test(t.title));
    ok("an auto-reply saying they left: kept once, with the address it gave", !!hint && hint.otherEmails.includes(`sunil.${run}@${acme}`) && /no longer with Acme/.test(hint.said), hint);
    ok("  and the account manager told — not marked left: that's a person's call", leftNotes.length === 1 && (await db.contact.findUnique({ where: { id: priya.id }, select: { leftAt: true } }))?.leftAt === null);
    await server.readOne(rep.id, new Date(now.getTime() - 2 * DAY));
    ok("read again: nobody told twice", told.filter((t) => t.type === "CONTACT_EMAIL_PROBLEM").length === 2, told.filter((t) => t.type === "CONTACT_EMAIL_PROBLEM").length);
    ok("the auto-reply itself is kept as a known contact's email (and isn't a reply anybody waits for, below)", (await db.mailMessage.count({ where: { userId: rep.id, contactId: priya.id } })) === 1);

    section("6. Customer emails waiting for a reply");
    told.length = 0;
    const kept = async (over: Partial<{ threadId: string | null; fromEmail: string; fromName: string; toEmails: string[]; ccEmails: string[]; subject: string; bodyText: string; sentAt: Date; companyId: string; direction: string }>) =>
      db.mailMessage.create({
        data: {
          userId: rep.id,
          provider: "GOOGLE",
          providerId: `zz-${run}-${randomUUID().slice(0, 8)}`,
          threadId: null,
          direction: "IN",
          fromEmail: meera.email!,
          fromName: meera.name,
          toEmails: [repMailbox],
          ccEmails: [],
          subject: "Need 20 licences",
          snippet: "",
          bodyText: "Hi, please share the quote for 20 licences by Friday.\n\nMeera",
          sentAt: new Date(now.getTime() - 30 * HOUR),
          companyId: company.id,
          ...over,
        },
        select: { id: true },
      });
    const asks = await kept({ threadId: `t1-${run}` });
    const thanks = await kept({ threadId: `t2-${run}`, subject: "Re: Invoice", bodyText: "Thanks!\n\nMeera" });
    const copied = await kept({ threadId: `t3-${run}`, toEmails: [`someone@${acme}`], ccEmails: [repMailbox] });
    const robot = await kept({ threadId: `t4-${run}`, fromEmail: `no-reply@${acme}`, fromName: "Acme Portal", subject: "Your ticket was updated" });
    const ofVendor = await kept({ threadId: `t5-${run}`, fromEmail: vend.email!, companyId: vendor.id, subject: "Our price list" });
    const replied = await kept({ threadId: `t6-${run}`, subject: "Meeting next week" });
    await kept({ threadId: `t6-${run}`, direction: "OUT", fromEmail: repMailbox, toEmails: [meera.email!], subject: "Re: Meeting next week", sentAt: new Date(now.getTime() - 20 * HOUR) });
    const fresh = await kept({ threadId: `t7-${run}`, sentAt: new Date(now.getTime() - 10 * HOUR) });
    const older = await kept({ threadId: `t8-${run}`, subject: "Renewal question", sentAt: new Date(now.getTime() - 60 * HOUR) });

    ok("off: nothing", (await unanswered.runUnanswered(now)).reason === "off");
    ok("switched on — reminded after 24 hours, the manager after 48", (await actions.saveEmailFollowUpSettings(settingsFor({ bouncesOn: true, unansweredOn: true }))).ok);
    const r1 = await unanswered.runUnanswered(now);
    const rowOf = async (id: string) => db.emailUnanswered.findUnique({ where: { messageId: id } });
    const [rAsks, rThanks, rCopied, rRobot, rVendor, rReplied, rFresh, rOlder] = await Promise.all([asks, thanks, copied, robot, ofVendor, replied, fresh, older].map((m) => rowOf(m.id)));
    ok("a customer asking something, a day and more: waits, and its reader is reminded — a reply to them about something else doesn't answer it", rAsks?.outcome === null && !!rAsks?.nudgedAt, rAsks);
    ok("  a plain 'thanks': no reply needed", rThanks?.outcome === "PASSED" && /thank-you/.test(rThanks.reason ?? ""), rThanks?.reason);
    ok("  only copied: no", rCopied?.outcome === "PASSED" && /Copied/.test(rCopied.reason ?? ""), rCopied?.reason);
    ok("  an automated sender: no", rRobot?.outcome === "PASSED" && /utomat/.test(rRobot.reason ?? ""), rRobot?.reason);
    ok("  a vendor's: no", rVendor?.outcome === "PASSED" && /vendor/.test(rVendor.reason ?? ""), rVendor?.reason);
    ok("  replied to in the thread: answered", rReplied?.outcome === "ANSWERED", rReplied);
    ok("  ten hours old: not looked at yet", rFresh === null);
    ok("  two and a half days old, unanswered: waits, reminded — its manager not yet", rOlder?.outcome === null && !!rOlder?.nudgedAt && rOlder?.escalatedAt === null, rOlder);
    const reminders = told.filter((t) => t.type === "EMAIL_UNANSWERED");
    ok(
      "the reminders: to the mailbox's owner, saying who and what, linked to the company",
      reminders.length === 2 && reminders.every((t) => t.userId === rep.id && /Meera Zzfollow at Zz Follow/.test(t.title) && !!t.link?.startsWith("/companies/")) && reminders.some((t) => /Need 20 licences/.test(t.message ?? "")),
      reminders,
    );
    ok("every email looked at is logged as the Follow-ups reader's", (await db.mailReadLog.count({ where: { agent: "followups", messageId: { in: [asks.id, thanks.id, older.id] } } })) === 3);
    ok("  and the heartbeat's numbers say so", r1.looked >= 7 && r1.nudged === 2 && r1.answered >= 1, r1);
    const priyaAuto = await db.mailMessage.findFirst({ where: { userId: rep.id, contactId: priya.id }, select: { id: true } });
    if (priyaAuto) {
      await db.mailMessage.update({ where: { id: priyaAuto.id }, data: { sentAt: new Date(now.getTime() - 30 * HOUR) } });
      await unanswered.runUnanswered(now);
      ok("the 'has left' auto-reply waits for nothing", (await rowOf(priyaAuto.id))?.outcome === "PASSED");
    }
    told.length = 0;
    await unanswered.runUnanswered(now);
    ok("run again: nobody reminded twice", told.length === 0, told);

    await db.user.update({ where: { id: rep.id }, data: { managerId: manager.id } });
    await db.emailUnanswered.update({ where: { messageId: older.id }, data: { nudgedAt: new Date(now.getTime() - 30 * HOUR) } });
    await unanswered.runUnanswered(now);
    const escalation = told.filter((t) => t.type === "EMAIL_UNANSWERED");
    ok("still waiting two days on, a day after the reminder: their manager is told, once", escalation.length === 1 && escalation[0]!.userId === manager.id && escalation[0]!.title.includes(rep.name), escalation);
    ok("  who wrote and when — never the subject", !/Renewal question/.test(`${escalation[0]?.title} ${escalation[0]?.message}`));
    ok("  and the one reminded a moment ago isn't escalated yet", (await rowOf(asks.id))?.escalatedAt === null);
    told.length = 0;
    await unanswered.runUnanswered(now);
    ok("  not told again", told.length === 0);

    // A colleague answers from their own mailbox; a document goes to them from Deskzo.
    await db.mailMessage.create({
      data: { userId: manager.id, provider: "GOOGLE", providerId: `zz-${run}-colleague`, threadId: "their-own-thread", direction: "OUT", fromEmail: `boss@zz-own-${run}.example`, toEmails: [meera.email!], ccEmails: [], subject: "RE: Need 20 licences", snippet: "", bodyText: "Sharing it today.", sentAt: new Date(now.getTime() - HOUR), companyId: company.id },
    });
    await db.marketingMessage.create({
      data: { token: randomUUID(), companyId: company.id, contactId: meera.id, channel: "EMAIL", messageClass: "TRANSACTIONAL", subject: "Renewal quote", body: "x", toEmail: meera.email, status: "SENT", scheduledFor: new Date(now.getTime() - HOUR), sentAt: new Date(now.getTime() - HOUR), attempts: 1, sentByUserId: admin.id },
    });
    await unanswered.runUnanswered(now);
    const [aAsks, aOlder] = await Promise.all([rowOf(asks.id), rowOf(older.id)]);
    ok("a colleague's reply about it, from their own mailbox: answered", aAsks?.outcome === "ANSWERED" && /replied to them about it/.test(aAsks.reason ?? ""), aAsks?.reason);
    ok("  a document emailed to them from Deskzo since: answered", aOlder?.outcome === "ANSWERED" && /from Deskzo/.test(aOlder.reason ?? ""), aOlder?.reason);
    const report = await unanswered.unansweredReport(now);
    ok("Settings' last 30 days count it", report.nudged >= 2 && report.answeredAfter >= 2 && report.escalated >= 1, report);

    section("7. Quote follow-ups");
    told.length = 0;
    const calendarToday = clock.calendarDate(now);
    const quote = await db.tradeDocument.create({
      data: {
        docNumber: `ZZFU-${run}-1`,
        docType: "PROPOSAL",
        direction: "SALES",
        status: "ISSUED",
        companyId: company.id,
        createdById: admin.id,
        salespersonId: admin.id,
        validUntil: new Date(calendarToday.getTime() + 20 * DAY),
        lastEmailedAt: new Date(now.getTime() - 2 * DAY),
      },
      select: { id: true },
    });
    docIds.push(quote.id);
    const emailedAt = (days: number) => db.tradeDocument.update({ where: { id: quote.id }, data: { lastEmailedAt: new Date(now.getTime() - days * DAY) } });
    const sentRow = await db.marketingMessage.create({
      data: { token: randomUUID(), companyId: company.id, contactId: asha.id, channel: "EMAIL", messageClass: "TRANSACTIONAL", subject: `Proposal ZZFU-${run}-1`, body: "x", toEmail: asha.email, status: "SENT", scheduledFor: new Date(now.getTime() - 2 * DAY), sentAt: new Date(now.getTime() - 2 * DAY), attempts: 1, sentByUserId: admin.id, tradeDocumentId: quote.id },
      select: { id: true },
    });
    await db.documentMailThread.create({ data: { documentId: quote.id, subject: `Proposal ZZFU-${run}-1`, messageIds: [`<orig-${run}@zz-own.test>`] } });
    const only = { documentIds: [quote.id] };
    ok("off: nothing drafted", (await quotes.runQuoteFollowUps(now, only)).reason === "off");
    ok("switched on — day 3, day 7, two days before it expires", (await actions.saveEmailFollowUpSettings(settingsFor({ bouncesOn: true, unansweredOn: true, quotesOn: true }))).ok);
    ok("emailed two days ago: nothing yet", (await quotes.runQuoteFollowUps(now, only)).drafted === 0);
    await emailedAt(3.2);
    await db.marketingMessage.update({ where: { id: sentRow.id }, data: { sentAt: new Date(now.getTime() - 3.2 * DAY) } });
    const q1 = await quotes.runQuoteFollowUps(now, only);
    const first = await db.quoteFollowUp.findUnique({ where: { documentId_step: { documentId: quote.id, step: 1 } } });
    ok("day 3: the first follow-up drafted, waiting for the salesperson", q1.drafted === 1 && first?.status === "WAITING" && first.ownerId === admin.id, q1);
    ok("  to the people it went to, as a reply to its thread, in their names", JSON.stringify(first?.contactIds) === JSON.stringify([asha.id]) && first?.subject === `Re: Proposal ZZFU-${run}-1` && /^Hi Asha,/.test(first?.body ?? ""), first);
    ok("  and the salesperson told, linked to the quote", told.some((t) => t.type === "QUOTE_FOLLOW_UP" && t.userId === admin.id && t.link === `/documents/${quote.id}#follow-up`), told);
    ok("run again: not drafted twice", (await quotes.runQuoteFollowUps(now, only)).drafted === 0 && (await db.quoteFollowUp.count({ where: { documentId: quote.id } })) === 1);
    const card = await quotes.quoteFollowUpCardOf(quote.id, admin.id, now);
    ok("the quote's card: the draft, its people ticked, for its salesperson to send", !!card?.open && card.isOwner && card.open.recipients.some((r) => r.id === asha.id && r.ticked) && card.open.step === 1, card?.open);
    const cardHtml = renderToStaticMarkup(createElement(QuoteFollowUpCard, { data: card! }));
    ok(
      "  and it renders: the people, the subject and words to change, Send, Don't send, Stop follow-ups",
      /Follow-ups/.test(cardHtml) && cardHtml.includes("Asha Zzfollow") && cardHtml.includes(`Re: Proposal ZZFU-${run}-1`) && /I wanted to check that our proposal/.test(cardHtml) && />Send</.test(cardHtml) && /Don&#x27;t send/.test(cardHtml) && /Stop follow-ups/.test(cardHtml),
      cardHtml.slice(0, 300),
    );
    let refused = "";
    await quotes.sendQuoteFollowUp(first!.id, rep.id, { subject: "x x x", body: "Somebody else trying to send this one.", contactIds: [asha.id] }, now).catch((err: Error) => void (refused = err.message));
    ok("somebody else can't send it — it goes from the salesperson", /Only the quote's salesperson/.test(refused), refused);
    const sent = await actions.sendQuoteFollowUpNow({ id: first!.id, subject: first!.subject, body: `${first!.body}\n\nPS: happy to help.`, contactIds: [asha.id] });
    const out = sends[sends.length - 1];
    ok("the salesperson sends it, changed", sent.ok && /PS: happy to help/.test(out?.text ?? ""), sent);
    ok("  as a reply in the quote's thread", out?.subject === `Re: Proposal ZZFU-${run}-1` && out?.thread?.inReplyTo === `<orig-${run}@zz-own.test>` && out.to.length === 1 && out.to[0]!.email === asha.email, out && { subject: out.subject, thread: out.thread });
    const log = await db.marketingMessage.findMany({ where: { tradeDocumentId: quote.id }, orderBy: { createdAt: "asc" }, select: { subject: true, toEmail: true } });
    const doc1 = await db.tradeDocument.findUnique({ where: { id: quote.id }, select: { lastEmailedAt: true } });
    const thread1 = await db.documentMailThread.findUnique({ where: { documentId: quote.id }, select: { messageIds: true } });
    ok("  on the quote's email log and its thread — its last-emailed time left as it was", log.length === 2 && thread1?.messageIds.length === 2 && Math.abs(doc1!.lastEmailedAt!.getTime() - (now.getTime() - 3.2 * DAY)) < 1000, { log: log.length, ids: thread1?.messageIds.length });
    ok("  and marked sent", (await db.quoteFollowUp.findUnique({ where: { id: first!.id } }))?.status === "SENT");

    await emailedAt(8);
    const q2 = await quotes.runQuoteFollowUps(now, only);
    const second = await db.quoteFollowUp.findUnique({ where: { documentId_step: { documentId: quote.id, step: 2 } } });
    ok("day 8: the second", q2.drafted === 1 && second?.status === "WAITING" && /Following up on/.test(second.body), q2);
    const reply = await kept({ threadId: `tq-${run}`, fromEmail: asha.email!, fromName: asha.name, subject: `Re: Proposal ZZFU-${run}-1`, bodyText: "We're reviewing it, will revert.", sentAt: new Date(now.getTime() - HOUR) });
    const q3 = await quotes.runQuoteFollowUps(now, only);
    const second2 = await db.quoteFollowUp.findUnique({ where: { id: second!.id } });
    ok("they replied about it: the waiting one set aside, saying why", q3.setAside === 1 && second2?.status === "SKIPPED" && /they replied on/.test(second2.error ?? ""), second2?.error);
    await db.mailMessage.delete({ where: { id: reply.id } });

    await db.tradeDocument.update({ where: { id: quote.id }, data: { validUntil: new Date(calendarToday.getTime() + 1 * DAY) } });
    const q4 = await quotes.runQuoteFollowUps(now, only);
    const last = await db.quoteFollowUp.findUnique({ where: { documentId_step: { documentId: quote.id, step: 3 } } });
    ok("valid one more day: the last one, saying until when", q4.drafted === 1 && last?.status === "WAITING" && /is valid until/.test(last.body), last?.body);
    ok("Don't send: set aside", (await actions.skipQuoteFollowUpNow(last!.id)).ok && (await db.quoteFollowUp.findUnique({ where: { id: last!.id } }))?.status === "SKIPPED");

    const quote2 = await db.tradeDocument.create({
      data: { docNumber: `ZZFU-${run}-2`, docType: "PROPOSAL", direction: "SALES", status: "ISSUED", companyId: company.id, createdById: admin.id, salespersonId: admin.id, validUntil: new Date(calendarToday.getTime() + 30 * DAY), lastEmailedAt: new Date(now.getTime() - 4 * DAY) },
      select: { id: true },
    });
    docIds.push(quote2.id);
    await db.marketingMessage.create({
      data: { token: randomUUID(), companyId: company.id, contactId: asha.id, channel: "EMAIL", messageClass: "TRANSACTIONAL", subject: `Proposal ZZFU-${run}-2`, body: "x", toEmail: asha.email, status: "SENT", scheduledFor: new Date(now.getTime() - 4 * DAY), sentAt: new Date(now.getTime() - 4 * DAY), attempts: 1, sentByUserId: admin.id, tradeDocumentId: quote2.id },
    });
    const only2 = { documentIds: [quote2.id] };
    await kept({ threadId: `tq2-${run}`, fromEmail: asha.email!, fromName: asha.name, subject: `Automatic reply: Proposal ZZFU-${run}-2`, bodyText: "I am out of the office until Monday.", sentAt: new Date(now.getTime() - 3.9 * DAY) });
    ok("a second quote, answered only by an out-of-office: its first is drafted all the same", (await quotes.runQuoteFollowUps(now, only2)).drafted === 1);
    await db.tradeDocument.update({ where: { id: quote2.id }, data: { status: "ACCEPTED" } });
    await quotes.runQuoteFollowUps(now, only2);
    const accepted = await db.quoteFollowUp.findUnique({ where: { documentId_step: { documentId: quote2.id, step: 1 } } });
    ok("  accepted since: set aside by itself", accepted?.status === "SKIPPED" && /accepted/i.test(accepted.error ?? ""), accepted?.error);
    await db.tradeDocument.update({ where: { id: quote2.id }, data: { status: "ISSUED" } });
    ok("Stop follow-ups", (await actions.stopQuoteFollowUpsNow(quote2.id)).ok);
    await db.tradeDocument.update({ where: { id: quote2.id }, data: { lastEmailedAt: new Date(now.getTime() - 9 * DAY) } });
    const stoppedRun = await quotes.runQuoteFollowUps(now, only2);
    const card2 = await quotes.quoteFollowUpCardOf(quote2.id, admin.id, now);
    ok("  then nothing more is drafted, and the card says so", stoppedRun.drafted === 0 && !!card2?.stopped && card2.open === null && /stopped/.test(card2.note ?? ""), card2?.note);
    const qr = await quotes.quoteFollowUpReport(now);
    ok("Settings' last 30 days count them", qr.drafted >= 4 && qr.sent >= 1, qr);

    section("8. Switched off");
    ok("all off", (await actions.saveEmailFollowUpSettings(settingsFor({}))).ok);
    ok("  the heartbeat does nothing", (await unanswered.runUnanswered(now)).reason === "off" && (await quotes.runQuoteFollowUps(now, only)).reason === "off");
  } finally {
    await db.user.update({ where: { id: rep.id }, data: { managerId: rep.managerId } }).catch(() => undefined);
    await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: docIds } }, { entityType: "Contact", createdAt: { gte: t0 }, entityLabel: { contains: "Zzfollow" } }, { entityType: "EmailFollowUpSettings", createdAt: { gte: t0 } }] } }).catch(() => undefined);
    await db.marketingMessage.deleteMany({ where: { companyId: { in: companyIds } } }).catch(() => undefined);
    await db.documentMailThread.deleteMany({ where: { documentId: { in: docIds } } }).catch(() => undefined);
    await db.quoteFollowUp.deleteMany({ where: { documentId: { in: docIds } } }).catch(() => undefined);
    await db.tradeDocument.deleteMany({ where: { id: { in: docIds } } }).catch(() => undefined);
    await db.mailMessage.deleteMany({ where: { OR: [{ userId: rep.id }, { companyId: { in: companyIds } }, { providerId: { startsWith: `zz-${run}-` } }] } }).catch(() => undefined);
    await db.mailReadGrant.deleteMany({ where: { userId: rep.id } }).catch(() => undefined);
    await db.mailReadCursor.deleteMany({ where: { userId: rep.id } }).catch(() => undefined);
    await db.mailConnection.deleteMany({ where: { userId: rep.id } }).catch(() => undefined);
    await db.contact.deleteMany({ where: { companyId: { in: companyIds } } }).catch(() => undefined);
    await db.company.deleteMany({ where: { id: { in: companyIds } } }).catch(() => undefined);
    await db.emailFollowUpSettings.deleteMany({ where: { id: "global" } });
    if (settingsBefore) await db.emailFollowUpSettings.create({ data: settingsBefore });
    if (readingBefore) await db.mailReadSettings.update({ where: { id: "default" }, data: { enabled: readingBefore.enabled } });
    else await db.mailReadSettings.deleteMany({ where: { id: "default" } });
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  if (failures) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
