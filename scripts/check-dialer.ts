/**
 * check:dialer — the dialer on the rail (owner, 3 Dec 2026 — src/actions/dialer.ts, src/components/calls/rail-dialer.tsx).
 *
 *   1. Who a number is: matched however it was typed (+91, spaces, a leading 0); a number on nobody is said to be nobody;
 *      a contact who has left is nobody's.
 *   2. Names: a contact by their name or their company's, those with a number first.
 *   3. The card: open leads, the last call, a callback owed.
 *   4. The queue: callbacks owed by today's end, oldest first, overdue marked, a missed call marked; tomorrow's not yet;
 *      done ones gone; calling activities with records waiting; calls in nobody took.
 *
 * Against the local database, as its super admin; everything made is removed.
 *
 *   npm run check:dialer
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let actor = { id: "", role: "ADMIN", name: "Zz", email: "zz@example.invalid" };
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/modules-access" || request.endsWith("lib/modules-access")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, requireModuleUser: async () => actor, requireModuleAccess: async () => actor, moduleAvailableForTenant: async () => true };
  }
  if (request === "@/actions/module" || request.endsWith("actions/module")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, isModuleEnabled: async () => true };
  }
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
const HOUR = 3_600_000;

async function main() {
  const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true, active: true }, select: { id: true, name: true, email: true } });
  actor = { id: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
  const run = Date.now().toString(36);
  // A number nobody else in the database has: 98 then eight digits from the run.
  const digits = `98${String(Date.now()).slice(-8)}`;
  const company = await db.company.create({ data: { name: `Zz Dialer ${run}`, normalizedName: `zz dialer ${run}`, relationshipType: "CLIENT", createdById: admin.id, ownerUserId: admin.id }, select: { id: true } });
  const dialer = await import("../src/actions/dialer");
  try {
    const rakesh = await db.contact.create({ data: { companyId: company.id, name: `Zz Rakesh ${run}`, phone: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`, isPrimary: true }, select: { id: true } });
    await db.contact.create({ data: { companyId: company.id, name: `Zz Nophone ${run}` } });
    await db.contact.create({ data: { companyId: company.id, name: `Zz Gone ${run}`, phone: `0${digits.slice(0, 9)}7`, leftAt: new Date(Date.now() - 86_400_000) } });
    const lead = await db.lead.create({ data: { companyId: company.id, title: `Zz E3 upgrade ${run}`, ownerUserId: admin.id } as never, select: { id: true } });

    section("1. Who a number is");
    for (const typed of [digits, `+91 ${digits}`, `0${digits}`, `${digits.slice(0, 5)}-${digits.slice(5)}`]) {
      const r = await dialer.dialerLookup(typed);
      ok(`"${typed.replace(/\d{6}(\d{4})$/, "******$1")}" is Rakesh`, r.kind === "number" && r.card?.contact.id === rakesh.id, r);
    }
    const nobody = await dialer.dialerLookup(`97${digits.slice(2)}`);
    ok("a number on nobody: nobody", nobody.kind === "number" && nobody.card === null, nobody);
    const gone = await dialer.dialerLookup(`0${digits.slice(0, 9)}7`);
    ok("a contact who has left: nobody's", gone.kind === "number" && gone.card === null, gone);

    section("2. Names");
    const byName = await dialer.dialerLookup(`Zz Rakesh ${run}`);
    ok("by their name", byName.kind === "names" && byName.hits[0]?.contact.id === rakesh.id, byName);
    const byCompany = await dialer.dialerLookup(`Zz Dialer ${run}`);
    ok("by their company's name — those with a number first", byCompany.kind === "names" && byCompany.hits.length === 2 && byCompany.hits[0]?.contact.id === rakesh.id && byCompany.hits[1]?.contact.phone === null, byCompany);
    ok("one letter: nothing asked", (await dialer.dialerLookup("Z")).kind === "none");

    section("3. The card");
    await db.callLog.create({ data: { companyId: company.id, contactId: rakesh.id, phoneNumber: digits, outcome: "CONNECTED", startedAt: new Date(Date.now() - 9 * 24 * HOUR), userId: admin.id } });
    const card = await dialer.dialerCard(rakesh.id);
    ok("open leads, the last call", !!card && card.leads.some((l) => l.id === lead.id) && card.last_call?.outcome === "CONNECTED" && card.company.id === company.id, card);

    section("4. The queue");
    const call = (data: Record<string, unknown>) => db.callLog.create({ data: { companyId: company.id, phoneNumber: digits, startedAt: new Date(), userId: admin.id, outcome: "NO_ANSWER", ...data } as never, select: { id: true } });
    const overdue = await call({ contactId: rakesh.id, followUpAt: new Date(Date.now() - 2 * HOUR), notes: "Wants pricing for 85 seats", leadId: lead.id });
    const missed = await call({ direction: "INBOUND", followUpAt: new Date(Date.now() - HOUR), startedAt: new Date(Date.now() - HOUR) });
    const tomorrow = await call({ contactId: rakesh.id, followUpAt: new Date(Date.now() + 36 * HOUR) });
    const done = await call({ contactId: rakesh.id, followUpAt: new Date(Date.now() - 3 * HOUR), followUpDone: true });
    const q = await dialer.dialerQueue();
    const mine = (q?.callbacks ?? []).filter((c) => c.company.id === company.id);
    ok("callbacks owed by today, oldest first", mine.map((c) => c.id).join() === [overdue.id, missed.id].join(), mine.map((c) => c.id));
    ok("  overdue marked, with its note and lead", mine[0]?.overdue === true && mine[0].notes === "Wants pricing for 85 seats" && mine[0].leadId === lead.id && mine[0].contact?.id === rakesh.id);
    ok("  a missed call marked so", mine[1]?.missed === true && mine[1].contact === null && !!mine[1].number);
    ok("  tomorrow's not yet, done ones gone", !mine.some((c) => c.id === tomorrow.id || c.id === done.id));
    ok("calls in nobody took", (q?.missed ?? []).some((m) => m.id === missed.id));
    const { completeFollowUp } = await import("../src/actions/call");
    await completeFollowUp(overdue.id);
    ok("a callback done: off the queue", !((await dialer.dialerQueue())?.callbacks ?? []).some((c) => c.id === overdue.id));

    const book = await db.workbook.create({ data: { name: `Zz calling ${run}`, filters: {}, ownerUserId: admin.id, mode: "COLD_CALLING" }, select: { id: true } });
    try {
      await db.workbookRecord.create({ data: { workbookId: book.id, companyId: company.id, assignedToUserId: admin.id } });
      const withBook = await dialer.dialerQueue();
      ok("a calling activity with a record waiting", withBook?.activities.some((a) => a.id === book.id && a.waiting === 1) === true, withBook?.activities);
    } finally {
      await db.workbook.delete({ where: { id: book.id } });
    }
  } finally {
    await db.callLog.deleteMany({ where: { companyId: company.id } });
    await db.lead.deleteMany({ where: { companyId: company.id } });
    await db.contact.deleteMany({ where: { companyId: company.id } });
    await db.company.delete({ where: { id: company.id } });
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main();
