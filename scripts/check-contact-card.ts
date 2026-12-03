/**
 * check:contact-card — the contact card (owner, 29 Nov 2026: "a contact card which opens on clicking the contact person on
 * lead or company or in contact list" — src/lib/contacts/card.ts, src/actions/contact-card.ts).
 *
 *   · The card: name, initials, role, company and its link, email and phone, the others still at the company; a contact
 *     that isn't there refused in words.
 *   · Notes: written about the person, kept, listed newest first with the lead's own notes beside them; an empty one refused.
 *   · Deals: the leads they're the contact on, open first, with the stage and value. Docs: what was emailed to them, once.
 *   · Activity: their lines only.
 *
 * Local workspace, its own records (Zz Card …), removed after.
 *
 *   npm run check:contact-card
 */
import "dotenv/config";
import Module from "node:module";
import { randomBytes, randomUUID } from "node:crypto";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};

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

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const actions = require("../src/actions/contact-card") as typeof import("../src/actions/contact-card");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const admin = await db.user.findFirst({ where: { active: true, isSuperAdmin: true }, select: { id: true, name: true, email: true, role: true } });
  if (!admin) throw new Error("Needs the super admin in the local database.");
  actor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };
  const run = randomUUID().slice(0, 6);
  let companyId: string | null = null;
  try {
    const company = await db.company.create({ data: { name: `Zz Card ${run} Nordic Soft`, normalizedName: `zz card ${run} nordic soft`, createdById: admin.id, ownerUserId: admin.id }, select: { id: true } });
    companyId = company.id;
    const emma = await db.contact.create({ data: { companyId, name: "Emma Zzcard Johansson", email: `emma.${run}@nordic-${run}.example`, phone: "98765 22222", designation: "CEO", isPrimary: true, createdByUserId: admin.id }, select: { id: true } });
    await db.contact.create({ data: { companyId, name: "Olle Zzcard", createdByUserId: admin.id } });
    const open = await db.lead.create({ data: { title: `Zz Card ${run} open`, companyId, contactId: emma.id, ownerUserId: admin.id, createdByUserId: admin.id, status: "QUALIFIED", estimatedValue: 250000 }, select: { id: true } });
    await db.lead.create({ data: { title: `Zz Card ${run} won`, companyId, contactId: emma.id, ownerUserId: admin.id, createdByUserId: admin.id, status: "WON" } });
    await db.activity.create({ data: { leadId: open.id, userId: admin.id, type: "NOTE", notes: "Asked for a demo next week" } });

    const card = await actions.getContactCard(emma.id);
    ok(
      "the card: name, initials, role, company, email, phone, the others there",
      card.ok && card.data.name === "Emma Zzcard Johansson" && card.data.initials === "EZ" && card.data.role === "CEO" && card.data.company.href.includes("?tab=contacts") && !!card.data.email && !!card.data.phone && card.data.colleagues === 1 && card.data.primary,
      card.ok ? { name: card.data.name, initials: card.data.initials, role: card.data.role, colleagues: card.data.colleagues } : card.error,
    );
    const none = await actions.getContactCard("nope");
    ok("a contact that isn't there is refused in words", !none.ok && /isn't there/.test(none.error));

    ok("an empty note is refused", !(await actions.addContactCardNote({ id: emma.id, body: "   " })).ok);
    const noted = await actions.addContactCardNote({ id: emma.id, body: "Prefers WhatsApp to calls" });
    ok(
      "a note about them is kept and listed first, with the lead's own note beside it",
      noted.ok && noted.data[0]?.body === "Prefers WhatsApp to calls" && noted.data[0].mine && noted.data[0].on === null && noted.data.some((n) => n.body === "Asked for a demo next week" && n.on?.label === `Zz Card ${run} open`),
      noted.ok ? noted.data.map((n) => `${n.body}${n.on ? ` (on ${n.on.label})` : ""}`) : noted.error,
    );

    const deals = await actions.getContactCardTab(emma.id, "deals");
    ok(
      "deals: their leads, open first, with stage and value",
      deals.ok && deals.data.tab === "deals" && deals.data.items.length === 2 && deals.data.items[0]!.closed === null && !!deals.data.items[0]!.value && deals.data.items[1]!.closed === "WON",
      deals.ok && deals.data.tab === "deals" ? deals.data.items.map((d) => `${d.title} · ${d.stage} · ${d.value}`) : "",
    );

    const doc = await db.tradeDocument.findFirst({ where: { docType: "INVOICE", status: { not: "DRAFT" } }, select: { id: true } });
    if (doc) {
      for (let k = 0; k < 2; k++) {
        await db.marketingMessage.create({ data: { token: randomBytes(18).toString("base64url"), companyId, contactId: emma.id, channel: "EMAIL", messageClass: "TRANSACTIONAL", subject: "Invoice", body: "x", toEmail: `emma.${run}@nordic-${run}.example`, status: "SENT", scheduledFor: new Date(), sentAt: new Date(), tradeDocumentId: doc.id } });
      }
      const docs = await actions.getContactCardTab(emma.id, "docs");
      ok("docs: what was emailed to them, each once", docs.ok && docs.data.tab === "docs" && docs.data.items.length === 1 && docs.data.items[0]!.id === doc.id, docs.ok && docs.data.tab === "docs" ? docs.data.items : "");
    } else ok("docs: (no issued invoice locally to send — skipped)", true);

    const activity = await actions.getContactCardTab(emma.id, "activity");
    ok("activity: their lines, the lead note among them", activity.ok && activity.data.tab === "activity" && activity.data.items.some((a) => /Asked for a demo/.test(`${a.title} ${a.detail ?? ""}`)), activity.ok && activity.data.tab === "activity" ? activity.data.items.slice(0, 4).map((a) => a.title) : "");
  } finally {
    if (companyId) {
      await db.contactNote.deleteMany({ where: { companyId } });
      await db.marketingMessage.deleteMany({ where: { companyId } });
      await db.lead.deleteMany({ where: { companyId } });
      await db.company.delete({ where: { id: companyId } }).catch((e) => console.error("cleanup", e));
    }
  }
  console.log(`\n${passes} passed, ${failures} failed.`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
