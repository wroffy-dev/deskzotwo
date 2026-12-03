/**
 * check:whatsapp-start — starting a WhatsApp chat from a lead or contact, and its switch (owner, 27 Nov 2026;
 * src/lib/inbox/start-chat.ts, start-shared.ts).
 *
 *   · Off until switched on: no button, and the server refuses whatever is posted.
 *   · An admin's settings are checked: on needs a number allowed and a template; a template's name as Meta has it, its
 *     blanks {{1}}… with none missed; a daily limit a whole number.
 *   · From the team's numbers and/or a rep's own, as allowed; only listed templates, every blank filled.
 *   · Sent to the person's number with the workspace's country code, and the conversation opened, theirs, linked to the
 *     contact, company and lead; a chat already open within the 24 hours is opened instead and nothing sent.
 *   · At most so many a person in 24 hours; never a reseller's end customer, a contact with no number, or a lead with no
 *     contact; nobody without View customer conversations.
 *
 * Everything is made here and removed; nothing reaches Meta.
 *
 *   npm run check:whatsapp-start
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const ROLE = "ZZPROBE_WASTART";

async function main() {
  const lib = await import("../src/lib/inbox/start-chat");
  const shared = await import("../src/lib/inbox/start-shared");
  const whatsapp = await import("../src/lib/inbox/whatsapp");
  const { moduleAvailableForTenant } = await import("../src/lib/modules-access");

  const run = Date.now().toString(36);
  const tag = `Zzwa${run}`;
  const sent: { to: string; template?: { name: string; variables: string[] } }[] = [];
  whatsapp.setTestWhatsAppSender(async (m) => {
    sent.push({ to: m.to, template: "template" in m ? m.template : undefined });
    return { ok: true, id: `wamid.${tag}.${sent.length}` };
  });
  const before = await db.inboxWhatsappStart.findUnique({ where: { id: "global" } });
  const made = { companies: [] as string[], channels: [] as string[], users: [] as string[] };
  const clean = async () => {
    const convs = await db.conversation.findMany({ where: { channelId: { in: made.channels } }, select: { id: true } });
    await db.conversationMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
    await db.conversation.deleteMany({ where: { id: { in: convs.map((c) => c.id) } } });
    await db.inboxChannel.deleteMany({ where: { id: { in: made.channels } } });
    await db.lead.deleteMany({ where: { companyId: { in: made.companies } } });
    await db.contact.deleteMany({ where: { companyId: { in: made.companies } } });
    await db.company.deleteMany({ where: { id: { in: made.companies } } });
    await db.user.deleteMany({ where: { id: { in: made.users } } });
    await db.rolePermission.deleteMany({ where: { role: ROLE } });
    await db.role.deleteMany({ where: { key: ROLE } });
    if (before) await db.inboxWhatsappStart.update({ where: { id: "global" }, data: { enabled: before.enabled, fromTeam: before.fromTeam, fromOwn: before.fromOwn, dailyCap: before.dailyCap, templates: before.templates as never } });
    else await db.inboxWhatsappStart.deleteMany({ where: { id: "global" } });
  };

  try {
    if (!(await moduleAvailableForTenant("inbox"))) {
      console.log("  ..   Customer inbox isn't in this workspace's plan — checks skipped");
      return;
    }
    const boss = (await db.user.findFirstOrThrow({ where: { isSuperAdmin: true, active: true }, select: { id: true } })).id;
    const me = { id: boss, viewAll: true };
    const rep = await db.user.create({ data: { name: `${tag} rep`, email: `rep-${run}@zzprobe-wa.invalid`, role: "ADMIN", passwordHash: "x".repeat(60) }, select: { id: true } });
    made.users.push(rep.id);
    const company = async (name: string, extra: object = {}) => {
      const c = await db.company.create({ data: { name, normalizedName: name.toLowerCase(), relationshipType: "CLIENT", createdById: boss, ...extra }, select: { id: true } });
      made.companies.push(c.id);
      return c.id;
    };
    const northwind = await company(`${tag} Northwind`);
    const reseller = await company(`${tag} Reseller`, { relationshipType: "RESELLER" });
    const endCustomer = await company(`${tag} End`, { managedByResellerId: reseller });
    const rahul = await db.contact.create({ data: { companyId: northwind, name: "Rahul Probe", phone: "98765 43210" }, select: { id: true } });
    const priya = await db.contact.create({ data: { companyId: northwind, name: "Priya Probe", phone: "+91 91234 56789" }, select: { id: true } });
    const noPhone = await db.contact.create({ data: { companyId: northwind, name: "Silent Probe" }, select: { id: true } });
    const theirs = await db.contact.create({ data: { companyId: endCustomer, name: "End Probe", phone: "+91 90000 00001" }, select: { id: true } });
    const lead = await db.lead.create({ data: { companyId: northwind, contactId: rahul.id, title: `${tag} lead`, ownerUserId: boss, createdByUserId: boss }, select: { id: true } });
    const bare = await db.lead.create({ data: { companyId: northwind, title: `${tag} no contact`, ownerUserId: boss, createdByUserId: boss }, select: { id: true } });
    const channel = async (name: string, ownerUserId: string | null) => {
      const c = await db.inboxChannel.create({ data: { kind: "WHATSAPP", name, phoneNumberId: `${run}${made.channels.length}`, displayPhone: "+91 88517 40699", ownerUserId }, select: { id: true } });
      made.channels.push(c.id);
      return c.id;
    };
    const team = await channel(`${tag} Team`, null);
    const mine = await channel(`${tag} Mine`, boss);
    const repsOwn = await channel(`${tag} Rep's`, rep.id);
    const follow = { name: "follow_up_enquiry", label: "Follow-up", body: "Hi {{1}}, thanks for asking about {{2}}. I'm {{3}}." };

    section("1. Off");
    await db.inboxWhatsappStart.deleteMany({ where: { id: "global" } });
    ok("with no settings it is off, and no button", !(await lib.readStartSettings()).enabled && !(await lib.mayOfferStart(boss)));
    const offStart = await lib.startChat(me, { contactId: rahul.id, channelId: team, template: follow.name, values: ["Rahul", "M365", "Sakshi"] });
    ok("  a send posted anyway is refused, nothing sent", !offStart.ok && sent.length === 0);

    section("2. An admin's settings");
    ok("on with no template is refused", !(await lib.saveStartSettings(boss, { enabled: true, fromTeam: true, fromOwn: true, dailyCap: 5, templates: [] })).ok);
    ok("  on with no number allowed", !(await lib.saveStartSettings(boss, { enabled: true, fromTeam: false, fromOwn: false, templates: [follow] })).ok);
    ok("  a name Meta wouldn't have", !(await lib.saveStartSettings(boss, { enabled: true, templates: [{ ...follow, name: "Follow Up" }] })).ok);
    ok("  a blank missed", !(await lib.saveStartSettings(boss, { enabled: true, templates: [{ ...follow, body: "Hi {{1}}, {{3}}" }] })).ok);
    ok("  a daily limit that isn't a whole number", !(await lib.saveStartSettings(boss, { enabled: true, dailyCap: 2.5, templates: [follow] })).ok);
    const saved = await lib.saveStartSettings(boss, { enabled: true, fromTeam: true, fromOwn: true, dailyCap: 3, templates: [follow] });
    ok("saved: on, both kinds of number, three a day, one template", saved.ok && saved.settings.enabled && saved.settings.dailyCap === 3 && saved.settings.templates.length === 1);
    ok("  the blanks are counted, and filled for the preview", shared.blanksIn(follow.body) === 3 && shared.fillTemplate(follow.body, ["A", "B", "C"]) === "Hi A, thanks for asking about B. I'm C.");
    ok("now the button is offered", await lib.mayOfferStart(boss));

    section("3. What the dialog offers");
    const opts = await lib.startOptions(boss, { leadId: lead.id });
    ok("the lead's contact, the team number and their own — not another rep's", opts.ok && opts.data.to.name === "Rahul Probe" && opts.data.channels.map((c) => c.id).sort().join() === [team, mine].sort().join(), opts);
    ok("  the templates, and three left today", opts.ok && opts.data.templates[0]?.name === follow.name && opts.data.left === 3 && opts.data.open === null);
    await lib.saveStartSettings(boss, { enabled: true, fromTeam: true, fromOwn: false, dailyCap: 3, templates: [follow] });
    const teamOnly = await lib.startOptions(boss, { contactId: rahul.id });
    ok("reps' own numbers not allowed: the team's alone", teamOnly.ok && teamOnly.data.channels.length === 1 && teamOnly.data.channels[0]!.id === team);
    ok("  so their own can't be posted", !(await lib.startChat(me, { contactId: rahul.id, channelId: mine, template: follow.name, values: ["a", "b", "c"] })).ok);
    await lib.saveStartSettings(boss, { enabled: true, fromTeam: true, fromOwn: true, dailyCap: 3, templates: [follow] });
    ok("another rep's number can't be posted", !(await lib.startChat(me, { contactId: rahul.id, channelId: repsOwn, template: follow.name, values: ["a", "b", "c"] })).ok);

    section("4. Starting it");
    ok("a template not listed is refused", !(await lib.startChat(me, { contactId: rahul.id, channelId: team, template: "something_else", values: [] })).ok);
    ok("  a blank left empty", !(await lib.startChat(me, { contactId: rahul.id, channelId: team, template: follow.name, values: ["Rahul", "", "Sakshi"] })).ok && sent.length === 0);
    const first = await lib.startChat(me, { leadId: lead.id, channelId: team, template: follow.name, values: ["Rahul", "Microsoft 365", "Sakshi"] });
    ok("sent from the lead", first.ok && !first.existing && /^CNV-\d{6}$/.test(first.ref), first);
    ok("  to their number with India's code, the template and its values", sent.length === 1 && sent[0]!.to === "919876543210" && sent[0]!.template?.name === follow.name && sent[0]!.template.variables.join("|") === "Rahul|Microsoft 365|Sakshi", sent[0]);
    const conv = await db.conversation.findFirstOrThrow({ where: { channelId: team, waId: "919876543210" }, include: { messages: { orderBy: { createdAt: "asc" } } } });
    ok("  the conversation theirs, linked to the contact, company and lead", conv.assignedToUserId === boss && conv.contactId === rahul.id && conv.companyId === northwind && conv.leadId === lead.id && !conv.botActive);
    ok("  saying who started it, and the message as sent", conv.messages.some((m) => m.author === "SYSTEM" && /started this chat with Rahul Probe from their lead/.test(m.body)) && conv.messages.some((m) => m.author === "AGENT" && m.templateName === follow.name && m.body === "Hi Rahul, thanks for asking about Microsoft 365. I'm Sakshi."));
    await db.conversation.update({ where: { id: conv.id }, data: { lastCustomerAt: new Date() } });
    const again = await lib.startChat(me, { contactId: rahul.id, channelId: team, template: follow.name, values: ["Rahul", "x", "y"] });
    ok("they wrote back: the open chat is opened, nothing sent", again.ok && again.existing && again.ref === first.ref && sent.length === 1);
    const shown = await lib.startOptions(boss, { contactId: rahul.id });
    ok("  and the dialog goes straight to it", shown.ok && shown.data.open?.ref === first.ref);

    section("5. Limits");
    ok("a contact with no number", !(await lib.startOptions(boss, { contactId: noPhone.id })).ok);
    ok("  a lead with no contact", !(await lib.startOptions(boss, { leadId: bare.id })).ok);
    const end = await lib.startOptions(boss, { contactId: theirs.id });
    ok("  a reseller's end customer, never", !end.ok && /reseller/.test(end.error), end);
    await lib.saveStartSettings(boss, { enabled: true, fromTeam: true, fromOwn: true, dailyCap: 1, templates: [follow] });
    const capped = await lib.startChat(me, { contactId: priya.id, channelId: team, template: follow.name, values: ["Priya", "x", "y"] });
    ok("one a day, and one already sent: the next waits", !capped.ok && /24 hours/.test(capped.error) && sent.length === 1, capped);
    await db.role.create({ data: { key: ROLE, name: "Zzprobe wa" } });
    await db.rolePermission.create({ data: { role: ROLE, permission: "inbox.view", allowed: false } });
    const outsider = await db.user.create({ data: { name: `${tag} outsider`, email: `out-${run}@zzprobe-wa.invalid`, role: ROLE, passwordHash: "x".repeat(60) }, select: { id: true } });
    made.users.push(outsider.id);
    ok("somebody without View customer conversations: no button, no send", !(await lib.mayOfferStart(outsider.id)) && !(await lib.startChat({ id: outsider.id, viewAll: false }, { contactId: priya.id, channelId: team, template: follow.name, values: ["a", "b", "c"] })).ok);
    await lib.saveStartSettings(boss, { enabled: false, fromTeam: true, fromOwn: true, dailyCap: null, templates: [follow] });
    ok("switched off again: no button, and nothing goes", !(await lib.mayOfferStart(boss)) && !(await lib.startChat(me, { contactId: priya.id, channelId: team, template: follow.name, values: ["a", "b", "c"] })).ok && sent.length === 1);
  } finally {
    whatsapp.setTestWhatsAppSender(null);
    await clean();
  }
}

main()
  .catch((err) => {
    failures += 1;
    console.error(err);
  })
  .finally(async () => {
    await db.$disconnect();
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  });
