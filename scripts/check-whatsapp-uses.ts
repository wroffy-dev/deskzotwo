/**
 * check:whatsapp-uses — WhatsApp beyond the inbox (owner, 28 Nov 2026: "lets do these but admin should have option to
 * choose these to start or not" — src/lib/whatsapp-uses).
 *
 *   · The rules: which templates fit which use (a Document header for a document, no more blanks than values), the values
 *     made safe for WhatsApp, the appointment hours and which step a meeting is at.
 *   · The switches: every use off to begin with; refused on without a template, or with one that can't carry it; saved on.
 *   · A send: refused while off; on, one template message to the contact's number with its values and the PDF in the
 *     header, on the customer's mail log against the document; an automatic one goes once by its key.
 *   · Appointment reminders: off, nothing; on, a meeting 20 hours away reminded once at the 24-hour step, one booked an
 *     hour ago for 20 hours on not, one past the furthest step not yet.
 *
 * Nothing leaves: WhatsApp is a stand-in. Local workspace, its own records (Zz WhatsApp …), removed after.
 *
 *   npm run check:whatsapp-uses
 */
import "dotenv/config";
import Module from "node:module";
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

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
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
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const HOUR = 3_600_000;

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const cat = require("../src/lib/whatsapp-uses/catalogue") as typeof import("../src/lib/whatsapp-uses/catalogue");
  const appts = require("../src/lib/whatsapp-uses/appointments") as typeof import("../src/lib/whatsapp-uses/appointments");
  /* eslint-enable @typescript-eslint/no-require-imports */

  section("1. The rules");
  const invoice = cat.whatsappUseDefinition("doc.invoice");
  const renewal = cat.whatsappUseDefinition("remind.renewal");
  ok("a document needs a Document header", !!cat.templateProblem(invoice, { name: "t", headerFormat: null, blanks: 3 }) && cat.templateProblem(invoice, { name: "t", headerFormat: "DOCUMENT", blanks: 3 }) === null);
  ok("an image header can't carry a reminder; none or text can", !!cat.templateProblem(renewal, { name: "t", headerFormat: "IMAGE", blanks: 1 }) && cat.templateProblem(renewal, { name: "t", headerFormat: "TEXT", blanks: 1 }) === null);
  ok("more blanks than values is refused", !!cat.templateProblem(renewal, { name: "t", headerFormat: null, blanks: renewal.values.length + 1 }));
  ok("not approved is refused", !!cat.templateProblem(renewal, null));
  const fitted = cat.fitValues(["Ravi\nKumar", "", null, "a\t\tb     c"], 3);
  ok("values: the first few, on one line, never empty", JSON.stringify(fitted) === JSON.stringify(["Ravi Kumar", "–", "–"]), fitted);
  ok("first names", cat.firstName("  Meera  Shah ") === "Meera" && cat.firstName(null) === "there");
  ok("appointment hours: offered ones only, most first, 24 by default", JSON.stringify(cat.appointmentHours({ hours: [2, 7, 24, 2] })) === "[24,2]" && JSON.stringify(cat.appointmentHours({})) === "[24]");
  ok("20 hours away is the 24-hour step", appts.appointmentStep(20 * HOUR, [24, 2]) === 24);
  ok("90 minutes away is the 2-hour step alone, though the 24-hour one was missed", appts.appointmentStep(1.5 * HOUR, [24, 2]) === 2);
  ok("further than the furthest, or past, is no step", appts.appointmentStep(30 * HOUR, [24, 2]) === null && appts.appointmentStep(-1, [24]) === null);

  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const wa = require("../src/lib/inbox/whatsapp") as typeof import("../src/lib/inbox/whatsapp");
  const server = require("../src/lib/whatsapp-uses/server") as typeof import("../src/lib/whatsapp-uses/server");
  const actions = require("../src/actions/whatsapp-uses") as typeof import("../src/actions/whatsapp-uses");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const admin = await db.user.findFirst({ where: { active: true, isSuperAdmin: true }, select: { id: true, name: true, email: true, role: true } });
  if (!admin) throw new Error("Needs the super admin in the local database.");
  actor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };

  const sent: { to: string; name: string; variables: string[]; document: string | null }[] = [];
  wa.setTestWhatsAppSender(async (m) => {
    if ("template" in m) sent.push({ to: m.to, name: m.template.name, variables: m.template.variables, document: m.template.document?.name ?? null });
    return { ok: true, id: `wamid.zz${sent.length}` };
  });

  const run = randomUUID().slice(0, 6);
  const before = await db.whatsAppUse.findMany();
  const templateIds: string[] = [];
  let companyId: string | null = null;
  let channelId: string | null = null;
  let pageId: string | null = null;
  const apptKeys: string[] = [];
  try {
    await db.whatsAppUse.deleteMany({});
    const tpl = async (name: string, headerFormat: string | null, body: string) =>
      templateIds.push((await db.whatsAppTemplate.create({ data: { wabaId: `zz-${run}`, name, language: "en", category: "UTILITY", status: "APPROVED", headerFormat, body }, select: { id: true } })).id);
    const docTpl = `zz_${run}_invoice`;
    const plainTpl = `zz_${run}_reminder`;
    await tpl(docTpl, "DOCUMENT", "Hi {{1}}, invoice {{3}} for {{2}}: {{4}}.");
    await tpl(plainTpl, null, "Hi {{1}}, {{2}} on {{3}} with {{4}}.");
    channelId = (await db.inboxChannel.create({ data: { kind: "WHATSAPP", name: `Zz WhatsApp ${run}`, phoneNumberId: `zz-${run}` }, select: { id: true } })).id;
    const company = await db.company.create({ data: { name: `Zz WhatsApp ${run} Acme`, normalizedName: `zz whatsapp ${run} acme`, createdById: admin.id, ownerUserId: admin.id }, select: { id: true } });
    companyId = company.id;
    const ravi = await db.contact.create({ data: { companyId, name: "Ravi Zzwhatsapp", phone: "98765 43210", email: `ravi.${run}@acme-${run}.example`, createdByUserId: admin.id }, select: { id: true } });

    section("2. The switches");
    const view0 = await actions.getWhatsAppUses();
    ok("every use off to begin with", !!view0 && view0.uses.every((u) => !u.enabled), view0?.uses.filter((u) => u.enabled).map((u) => u.key));
    ok("the approved templates are offered", !!view0?.templates.some((t) => t.name === docTpl && t.headerFormat === "DOCUMENT"));
    ok("on with no template is refused", !(await actions.saveWhatsAppUse({ key: "doc.invoice", enabled: true, templateName: null })).ok);
    const wrong = await actions.saveWhatsAppUse({ key: "doc.invoice", enabled: true, templateName: plainTpl });
    ok("a template with no Document header is refused for invoices, in words", !wrong.ok && /Document header/.test(wrong.error), wrong);
    ok("a key that isn't a use is refused", !(await actions.saveWhatsAppUse({ key: "zz.nothing", enabled: false, templateName: null })).ok);
    ok("appointments need at least one time", !(await actions.saveWhatsAppUse({ key: "remind.appointment", enabled: true, templateName: plainTpl, hours: [] })).ok);
    const saved = await actions.saveWhatsAppUse({ key: "remind.renewal", enabled: true, templateName: plainTpl });
    ok("renewal reminders switched on", saved.ok && !!saved.data.uses.find((u) => u.key === "remind.renewal" && u.enabled && u.templateName === plainTpl));

    section("3. A send");
    const off = await server.sendUse({ key: "chase.payment", companyId, contactId: ravi.id, values: ["Ravi"], label: "x" });
    ok("refused while off, and said so", !off.ok && !!off.skipped && /off/.test(off.error), off);
    const one = await server.sendUse({ key: "remind.renewal", companyId, contactId: ravi.id, values: ["Ravi", "Microsoft 365", "1 Jan 2027", "30", "Asha"], label: "Microsoft 365", claim: `zz-${run}:renewal` });
    ok("on: one template message to the contact's number", one.ok && sent.length === 1 && sent[0]!.name === plainTpl && sent[0]!.to === "98765 43210", { one, sent });
    ok("  with the template's four blanks filled, in order", JSON.stringify(sent[0]?.variables) === JSON.stringify(["Ravi", "Microsoft 365", "1 Jan 2027", "30"]), sent[0]?.variables);
    const again = await server.sendUse({ key: "remind.renewal", companyId, contactId: ravi.id, values: ["Ravi", "x", "y", "z"], label: "x", claim: `zz-${run}:renewal` });
    ok("the same key a second time sends nothing", !again.ok && !!again.skipped && sent.length === 1);
    const logged = await db.marketingMessage.findFirst({ where: { companyId, channel: "WHATSAPP" }, select: { status: true, providerMessageId: true, toPhone: true } });
    ok("on the customer's mail log, with WhatsApp's id for its receipts", logged?.status === "SENT" && logged.providerMessageId === "wamid.zz1", logged);

    await actions.saveWhatsAppUse({ key: "doc.invoice", enabled: true, templateName: docTpl });
    const pdf = await server.sendUse({ key: "doc.invoice", companyId, contactId: ravi.id, values: ["Ravi", "Acme", "INV/1", "₹1,000", "1 Jan", "–"], document: { bytes: Buffer.from("%PDF-1.4"), mime: "application/pdf", name: "Invoice INV-1.pdf" }, label: "INV/1" });
    ok("a document goes in the template's header", pdf.ok && sent[1]?.document === "Invoice INV-1.pdf" && sent[1]?.variables.length === 4, sent[1]);

    section("4. Appointment reminders");
    pageId = (await db.bookingPage.create({ data: { slug: `zz-${run}`, title: "Zz demo call", hours: {}, hostUserIds: [admin.id], createdById: admin.id }, select: { id: true } })).id;
    const now = new Date();
    const booking = async (startsIn: number, bookedAgo: number, phone: string) => {
      const b = await db.booking.create({
        data: { pageId: pageId!, hostUserId: admin.id, startsAt: new Date(now.getTime() + startsIn * HOUR), endsAt: new Date(now.getTime() + (startsIn + 0.5) * HOUR), name: "Meera Zzguest", email: `meera.${run}@guest.example`, phone, companyId, createdAt: new Date(now.getTime() - bookedAgo * HOUR) },
        select: { id: true },
      });
      apptKeys.push(b.id);
    };
    await booking(20, 48, "91111 22222");
    await booking(20, 1, "92222 33333");
    await booking(30, 48, "93333 44444");
    const count = () => sent.filter((s) => s.name === plainTpl && s.variables[1] === "Zz demo call").length;
    const offRun = await appts.runAppointmentReminders(now);
    ok("off: nothing", offRun.reason === "off" && count() === 0);
    await actions.saveWhatsAppUse({ key: "remind.appointment", enabled: true, templateName: plainTpl, hours: [24, 2] });
    await appts.runAppointmentReminders(now);
    const toMeera = sent.filter((s) => s.variables[1] === "Zz demo call");
    ok("on: the meeting 20 hours away, booked two days ago, reminded", toMeera.length === 1 && toMeera[0]!.to === "91111 22222" && toMeera[0]!.variables[0] === "Meera", toMeera);
    ok("  not the one booked an hour ago, nor the one 30 hours away", !toMeera.some((s) => s.to === "92222 33333" || s.to === "93333 44444"));
    await appts.runAppointmentReminders(now);
    ok("the next heartbeat sends it again to nobody", count() === 1);
  } finally {
    wa.setTestWhatsAppSender(null);
    if (pageId) await db.bookingPage.delete({ where: { id: pageId } }).catch(() => undefined);
    if (companyId) await db.company.delete({ where: { id: companyId } }).catch((e) => console.error("cleanup company", e));
    if (channelId) await db.inboxChannel.delete({ where: { id: channelId } }).catch(() => undefined);
    if (templateIds.length) await db.whatsAppTemplate.deleteMany({ where: { id: { in: templateIds } } });
    await db.whatsAppUseSend.deleteMany({ where: { OR: [{ key: { startsWith: `zz-${run}` } }, ...apptKeys.map((b) => ({ key: { startsWith: `appt:${b}:` } }))] } });
    await db.auditLog.deleteMany({ where: { entityType: "WhatsAppUse", userId: admin.id, createdAt: { gte: new Date(Date.now() - HOUR) } } }).catch(() => undefined);
    await db.whatsAppUse.deleteMany({});
    for (const row of before) await db.whatsAppUse.create({ data: { key: row.key, enabled: row.enabled, templateName: row.templateName, options: row.options ?? {}, updatedById: row.updatedById } });
  }

  console.log(`\n${passes} passed, ${failures} failed.`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
