/**
 * check:email-contacts — "Contacts from email" (owner, 27 Nov 2026 — src/lib/email-contacts).
 *
 *   · The signature reader gives what the Office Script gave on 18 made-up emails, and the same customer-or-vendor
 *     points, Skip List matches and company keys (scripts/email-contacts-samples.ts).
 *   · Reading an email: a contact's blank phone, designation and LinkedIn filled, never one written; a new sender
 *     suggested, one row an address however many emails; the company Deskzo has by their domain found; the workspace's
 *     own people, automated mail and the Skip List passed over.
 *   · Contacts › Suggested from email: each sees what was read in their own mailbox, an admin everybody's; one click
 *     makes the company and the contact (or the contact at the company found); Not now and the Skip List take it away.
 *
 * Its people, companies, contacts and suggestions are made here and removed.
 *
 *   npm run check:email-contacts
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";
import { SAMPLES, SCORES, SKIP_LIST, SKIPS, TYPE_KEYS } from "./email-contacts-samples";

let actor: { id: string; role: string; name: string; email: string } | null = null;
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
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
  const parse = require("../src/lib/email-contacts/parse") as typeof import("../src/lib/email-contacts/parse");
  const server = require("../src/lib/email-contacts/server") as typeof import("../src/lib/email-contacts/server");
  const actions = require("../src/actions/email-contacts") as typeof import("../src/actions/email-contacts");

  console.log("\n— The signature reader, against the Office Script —\n");
  for (const s of SAMPLES) {
    const top = parse.topMessage(parse.normalizeText(s.body));
    const skip = parse.automatedReason(s.sender, s.subject, top);
    const p = skip ? null : parse.parseSignature(top, s.sender, s.html ?? "");
    const got = p ? { signatureFound: p.strong, ...Object.fromEntries(Object.entries(p.info).filter(([, v]) => v)) } : { skipped: skip };
    ok(`${s.id} ${s.what}`, JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(s.expected).sort()), got);
  }
  ok(
    `customer or vendor, on ${SCORES.length} subjects`,
    SCORES.every((c) => {
      const p = parse.scoreEmail(c.subject, c.body);
      return p.join() === c.points.join() && parse.guessFromScores(p[0]!, p[1]!) === c.guess;
    }),
  );
  ok(`the Skip List, on ${SKIPS.length} addresses`, SKIPS.every((c) => parse.skipMatch(c.sender, SKIP_LIST) === c.hit));
  ok("whose points a guess adds up", TYPE_KEYS.every((c) => parse.typeKey(c.email) === c.key));
  ok("a Skip List entry is kept tidy", server.skipEntry("  Mailto:Advices@Bank.Example; ") === "advices@bank.example" && server.skipEntry("@bank.example") === "bank.example");

  console.log("\n— Reading an email —\n");
  const ROLE = "ZZPROBE_EMC";
  const TAG = "Zzprobe emc";
  const D = "zzprobe-emc.example";
  const clean = async () => {
    await db.emailContactSuggestion.deleteMany({ where: { email: { endsWith: D } } });
    await db.emailContactFill.deleteMany({ where: { fromEmail: { endsWith: D } } });
    await db.emailTypeScore.deleteMany({ where: { key: { contains: "zzprobe-emc" } } });
    await db.emailContactSkip.deleteMany({ where: { entry: { contains: "zzprobe-emc" } } });
    const companies = (await db.company.findMany({ where: { OR: [{ name: { startsWith: TAG } }, { contacts: { some: { email: { endsWith: D } } } }] }, select: { id: true } })).map((c) => c.id);
    await db.contact.deleteMany({ where: { companyId: { in: companies } } });
    await db.companyLocation.deleteMany({ where: { companyId: { in: companies } } });
    await db.company.deleteMany({ where: { id: { in: companies } } });
    await db.user.deleteMany({ where: { role: ROLE } });
    await db.rolePermission.deleteMany({ where: { role: ROLE } });
    await db.role.deleteMany({ where: { key: ROLE } });
  };
  await clean();
  try {
    const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true }, select: { id: true, role: true, name: true, email: true } });
    await db.role.create({ data: { key: ROLE, name: TAG } });
    for (const permission of ["contacts.view", "section.companies", "companies.viewAll"]) await db.rolePermission.create({ data: { role: ROLE, permission, allowed: true } });
    const person = (k: string) => db.user.create({ data: { name: `${TAG} ${k}`, email: `${k}@ours-${D}`, role: ROLE, passwordHash: "x".repeat(60) }, select: { id: true, role: true, name: true, email: true } });
    const rep = await person("rep");
    const other = await person("other");
    const ours = new Set([`ours-${D}`]);
    const ctx = { userId: rep.id, mailbox: `rep@ours-${D}`, ours, skips: [] as string[] };
    const mail = (from: string, subject: string, body: string, at = "2026-11-20T10:00:00Z") => ({
      providerId: `${from}-${at}`,
      threadId: null,
      fromEmail: from,
      fromName: null,
      to: [ctx.mailbox],
      cc: [],
      subject,
      sentAt: new Date(at),
      snippet: "",
      bodyText: body,
      hasAttachments: false,
    });
    const sig = (name: string, title: string, company: string, phone: string) => `Hi,\n\nPlease share the quotation for 20 licenses.\n\nThanks & Regards,\n${name}\n${title}\n${company}\nM: ${phone}`;

    // Somebody Deskzo has, with blanks — and somebody with everything filled already.
    const known = await db.company.create({ data: { name: `${TAG} Known Pvt Ltd`, normalizedName: `${TAG} known`.toLowerCase(), relationshipType: "CLIENT", createdById: admin.id }, select: { id: true } });
    const blank = await db.contact.create({ data: { companyId: known.id, name: "Meera Probe", email: `meera@known-${D}` } });
    const full = await db.contact.create({ data: { companyId: known.id, name: "Anil Probe", email: `anil@known-${D}`, phone: "+91 90000 00001", linkedinUrl: "https://www.linkedin.com/in/anil-own" } });

    const r1 = await server.readContactFrom(mail(`meera@known-${D}`, "Re: Proposal", `${sig("Meera Probe", "Purchase Manager", `${TAG} Known Pvt Ltd`, "+91 98100 12345")}\nLinkedIn: https://www.linkedin.com/in/meera-probe-example/`), ctx);
    const m1 = await db.contact.findUniqueOrThrow({ where: { id: blank.id }, include: { designationRef: { select: { name: true } } } });
    ok("a contact's blank phone, designation and LinkedIn are filled", r1 === "filled" && m1.phone === "+91 98100 12345" && m1.designationRef?.name === "Purchase Manager" && m1.linkedinUrl === "https://www.linkedin.com/in/meera-probe-example", m1);
    ok("  in the audit log", (await db.auditLog.count({ where: { entityType: "Contact", entityId: blank.id, entityLabel: { contains: "email signature" } } })) === 1);
    const r2 = await server.readContactFrom(mail(`anil@known-${D}`, "Re: Proposal", sig("Anil Probe", "IT Head", "Somewhere Else Ltd", "+91 98100 99999")), ctx);
    const a2 = await db.contact.findUniqueOrThrow({ where: { id: full.id } });
    ok("  what's written already is never replaced", a2.phone === "+91 90000 00001" && a2.linkedinUrl === "https://www.linkedin.com/in/anil-own", { r2, a2 });
    ok("  and a known sender isn't suggested", (await db.emailContactSuggestion.count({ where: { email: { in: [`meera@known-${D}`, `anil@known-${D}`] } } })) === 0);

    const r3 = await server.readContactFrom(mail(`ravi@newco-${D}`, "Re: Office Suite Quotation Required", sig("Ravi Probe", "IT Manager", "Newco Technologies Pvt Ltd", "+91 98111 22233")), ctx);
    const s3 = await db.emailContactSuggestion.findUnique({ where: { email: `ravi@newco-${D}` } });
    ok("a new sender is suggested, with their signature", r3 === "suggested" && s3?.fullName === "Ravi Probe" && s3.company === "Newco Technologies Pvt Ltd" && s3.designation === "IT Manager" && s3.mobile === "+91 98111 22233" && s3.seenBy.includes(rep.id), s3);
    await server.readContactFrom(mail(`ravi@newco-${D}`, "Re: renewal", "Ok, go ahead.", "2026-11-21T10:00:00Z"), ctx);
    const s4 = await db.emailContactSuggestion.findUniqueOrThrow({ where: { email: `ravi@newco-${D}` } });
    ok("  another email adds to the same row, keeping what it said", s4.emails === 2 && s4.company === "Newco Technologies Pvt Ltd" && s4.lastSubject === "Re: renewal", s4);
    ok("  and the points say customer", (await server.guessFor([s4.typeKey])).get(s4.typeKey) === "CLIENT");

    const r5 = await server.readContactFrom(mail(`kiran@known-${D}`, "Hello", sig("Kiran Probe", "Accounts", "", "+91 98000 11111")), ctx);
    const s5 = await db.emailContactSuggestion.findUnique({ where: { email: `kiran@known-${D}` } });
    ok("somebody new at a company Deskzo has by its domain is suggested for it", r5 === "suggested" && s5?.companyId === known.id, s5);

    ok("a colleague is never read", (await server.readContactFrom(mail(`other@ours-${D}`, "Lunch", sig("Other Probe", "Sales", "Ours", "+91 99999 00000")), ctx)) === "none");
    ok("automated mail is passed over", (await server.readContactFrom(mail(`no-reply@alerts-${D}`, "Security alert", "A new sign-in."), ctx)) === "skipped");
    ok("so is the Skip List", (await server.readContactFrom(mail(`billing@vendorbox-${D}`, "Invoice", sig("Billing", "Accounts", "Vendorbox Ltd", "+91 90000 22222")), { ...ctx, skips: [`vendorbox-${D}`] })) === "skipped");

    console.log("\n— Suggested from email —\n");
    await server.readContactFrom(mail(`sana@vendorco-${D}`, "Tax Invoice INV-9 for November", "Please find attached the invoice. Payment is due in 15 days.\n\nRegards,\nSana Probe\nAccounts Manager\nVendorco Supplies Pvt Ltd\nM: +91 98222 33344"), { ...ctx, userId: other.id });
    actor = rep;
    const mine = await actions.listEmailSuggestions();
    ok("each sees what was read in their own mailbox", !!mine && mine.rows.some((r) => r.email === `ravi@newco-${D}`) && !mine.rows.some((r) => r.email === `sana@vendorco-${D}`) && !mine.admin);
    actor = admin;
    const all = await actions.listEmailSuggestions();
    const sana = all?.rows.find((r) => r.email === `sana@vendorco-${D}`);
    ok("an admin sees everybody's, and whose mailbox", !!sana && sana.seenIn.includes(`${TAG} other`) && sana.guess === "VENDOR", sana);
    ok("  the count for the Contacts page", (await actions.emailSuggestionCount()) >= 3);

    actor = rep;
    const ravi = mine!.rows.find((r) => r.email === `ravi@newco-${D}`)!;
    const made = await actions.addEmailSuggestion(ravi.id, "CLIENT");
    const company = made.ok ? await db.company.findUnique({ where: { id: made.data.companyId }, select: { name: true, relationshipType: true, contacts: { select: { name: true, email: true, phone: true, isPrimary: true } } } }) : null;
    ok("one click makes the company and its contact", made.ok && company?.name === "Newco Technologies Pvt Ltd" && company.relationshipType === "CLIENT" && company.contacts.some((c) => c.email === `ravi@newco-${D}` && c.phone === "+91 98111 22233" && c.isPrimary), made.ok ? company : made.error);
    ok("  and it's off the list", (await db.emailContactSuggestion.findUniqueOrThrow({ where: { id: ravi.id } })).status === "ADDED");
    ok("  pressed again, it's dealt with", !(await actions.addEmailSuggestion(ravi.id, "CLIENT")).ok);
    const kiran = mine!.rows.find((r) => r.email === `kiran@known-${D}`)!;
    const added = await actions.addEmailSuggestion(kiran.id, "CLIENT");
    ok("at a company Deskzo has, only the contact is added to it", added.ok && added.data.companyId === known.id && (await db.contact.count({ where: { companyId: known.id, email: `kiran@known-${D}` } })) === 1, added);
    ok("somebody else's suggestion isn't theirs to add", !(await actions.addEmailSuggestion(sana!.id, "VENDOR")).ok);

    actor = admin;
    await server.readContactFrom(mail(`a@spam-${D}`, "Hi", sig("A Probe", "Sales", "Spam Co Ltd", "+91 90000 33333")), ctx);
    await server.readContactFrom(mail(`b@spam-${D}`, "Hi", sig("B Probe", "Sales", "Spam Co Ltd", "+91 90000 44444")), ctx);
    const a = (await actions.listEmailSuggestions())!.rows.find((r) => r.email === `a@spam-${D}`)!;
    const skipped = await actions.skipEmailSuggestion(a.id, "domain");
    ok("Skip domain puts it on the Skip List and takes everybody there off", skipped.ok && skipped.data.entry === `spam-${D}` && skipped.data.removed === 2, skipped);
    ok("  the Skip List is the admin's to see", ((await actions.listEmailSkips()) ?? []).some((s) => s.entry === `spam-${D}`));
    actor = rep;
    ok("  and not anybody else's", (await actions.listEmailSkips()) === null && !(await actions.addEmailSkip(`x-${D}`)).ok);
    actor = admin;
    const dismissed = await actions.dismissEmailSuggestion(sana!.id);
    ok("Not now takes it off the list", dismissed.ok && (await db.emailContactSuggestion.findUniqueOrThrow({ where: { id: sana!.id } })).status === "DISMISSED");
    const skip = ((await actions.listEmailSkips()) ?? []).find((s) => s.entry === `spam-${D}`)!;
    ok("an entry can come off the Skip List", (await actions.removeEmailSkip(skip.id)).ok && (await db.emailContactSkip.count({ where: { entry: `spam-${D}` } })) === 0);

    console.log("\n— Updated from email —\n");
    const fills = require("../src/actions/email-contact-fills") as typeof import("../src/actions/email-contact-fills");
    const morning = require("../src/lib/email-contacts/morning") as typeof import("../src/lib/email-contacts/morning");
    const fill = await db.emailContactFill.findFirst({ where: { contactId: blank.id } });
    const kept = (fill?.fields ?? []) as { field: string; before: string | null; after: string; shown: string }[];
    ok("each fill is kept, with what each field was and became, and the email", !!fill && fill.mailboxUserId === rep.id && fill.fromEmail === `meera@known-${D}` && fill.subject === "Re: Proposal" && kept.length === 3 && kept.every((f) => f.before === null) && kept.some((f) => f.field === "designationId" && f.shown === "Purchase Manager"), fill);
    const anil = await db.emailContactFill.findFirst({ where: { contactId: full.id } });
    ok("  for a contact with some fields written, only the blank one", ((anil?.fields ?? []) as { field: string }[]).map((f) => f.field).join() === "designationId", anil);
    actor = rep;
    const repView = await fills.listEmailFills();
    const meera = repView?.rows.find((r) => r.contact.id === blank.id);
    ok("Updated from email: today's, in their own mailbox", !!meera && meera.fields.map((f) => f.label).sort().join() === "Designation,LinkedIn,Phone" && meera.fields.every((f) => f.stillThere) && !repView!.admin, repView);
    actor = other;
    ok("  not in somebody else's", !((await fills.listEmailFills())?.rows ?? []).some((r) => r.contact.id === blank.id));
    actor = admin;
    const adminView = await fills.listEmailFills();
    ok("  an admin sees everybody's, and whose mailbox", adminView?.rows.find((r) => r.contact.id === blank.id)?.mailbox === `${TAG} rep`);
    ok("  a day with none: none", ((await fills.listEmailFills("2020-01-01"))?.rows ?? []).length === 0);
    // Somebody changes the phone after it was filled: Undo leaves it.
    await db.contact.update({ where: { id: blank.id }, data: { phone: "+91 90000 77777" } });
    const changed = (await fills.listEmailFills())?.rows.find((r) => r.contact.id === blank.id);
    ok("  a field changed since is shown so", changed?.fields.find((f) => f.label === "Phone")?.stillThere === false && changed.mayUndo);
    const undone = await fills.undoEmailFill(fill!.id);
    const m6 = await db.contact.findUniqueOrThrow({ where: { id: blank.id } });
    ok("Undo takes back what's still as filled, and keeps what was changed", undone.ok && undone.data.cleared.sort().join() === "Designation,LinkedIn" && undone.data.kept.join() === "Phone" && m6.phone === "+91 90000 77777" && m6.linkedinUrl === null && m6.designationId === null && m6.designation === "OTHER", { undone, m6 });
    ok("  once", !(await fills.undoEmailFill(fill!.id)).ok);
    ok("  in the audit log", (await db.auditLog.count({ where: { entityType: "Contact", entityId: blank.id, entityLabel: { contains: "undoing what an email signature filled" } } })) === 1);
    ok("  shown as undone", (await fills.listEmailFills())?.rows.find((r) => r.contact.id === blank.id)?.undone === true);
    actor = other;
    ok("  and nobody else's to undo", !(await fills.undoEmailFill(fill!.id)).ok);

    console.log("\n— The morning note —\n");
    ok("in words: contacts and fields, new senders and how many in all", morning.morningWords({ contacts: 14, byField: { phone: 9, designation: 6, LinkedIn: 3 }, newSenders: 6, waiting: 23 }, "Yesterday") === "Yesterday, 14 contacts were filled from email signatures (phone 9, designation 6, LinkedIn 3), and 6 new senders are waiting to be added — 23 in all.");
    ok("  one of each, in the singular", morning.morningWords({ contacts: 1, byField: { phone: 1 }, newSenders: 1, waiting: 1 }, "Since Friday") === "Since Friday, 1 contact was filled from email signatures (phone 1), and 1 new sender is waiting to be added.");
    ok("  nothing to say: no note", morning.morningWords({ contacts: 0, byField: {}, newSenders: 0, waiting: 12 }, "Yesterday") === null);
    const { workspaceClock } = require("../src/lib/time/workspace") as typeof import("../src/lib/time/workspace");
    const clock = await workspaceClock();
    ok("not at the weekend", (await morning.runContactsFromEmailMorning(clock.at(2026, 10, 28, 10))).reason === "weekend");
    ok("not before nine", (await morning.runContactsFromEmailMorning(clock.at(2026, 11, 2, 8, 30))).reason === "before nine");
    // Monday 7 Dec 2026, ten o'clock: since Friday the 4th. A fill of Meera's put on the Friday, as a fresh one.
    const monday = clock.at(2026, 11, 7, 10);
    await db.emailContactFill.create({ data: { contactId: blank.id, companyId: known.id, mailboxUserId: rep.id, fromEmail: `meera@known-${D}`, subject: "Re: Friday", fields: [{ field: "phone", before: null, after: "+91 1", shown: "+91 1" }], filledAt: clock.at(2026, 11, 4, 15) } });
    const started = new Date();
    try {
      const run = await morning.runContactsFromEmailMorning(monday);
      const note = await db.notification.findFirst({ where: { userId: rep.id, type: "CONTACTS_FROM_EMAIL", createdAt: { gte: started } }, select: { message: true, link: true } });
      ok("Monday's note: since Friday, to the person whose mailbox it was", run.told >= 1 && !!note?.message?.startsWith("Since Friday, 1 contact was filled from email signatures (phone 1)") && note.link === "/contacts/suggested?view=updated&day=2026-12-04", { run, note });
      ok("  and only once", (await morning.runContactsFromEmailMorning(monday)).reason === "already sent");
    } finally {
      await db.dailyJobRun.deleteMany({ where: { job: "contacts-from-email-daily", day: new Date("2026-12-07T00:00:00Z") } });
      await db.notification.deleteMany({ where: { type: "CONTACTS_FROM_EMAIL", createdAt: { gte: started } } });
    }
  } finally {
    await clean();
  }

  await db.$disconnect();
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

void main();
