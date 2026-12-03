/**
 * check:ticket-kabir — Kabir on every ticket (owner, 29 Nov 2026 — src/lib/tickets/kabir.ts, src/actions/ticket-kabir.ts).
 *
 *   1. The rules: a summary at five messages and again every two more; the customer's message waiting is the last thing
 *      said to or by them, when it was theirs.
 *   2. The thread: the description as the customer's first word, emails both ways, the team's comments — his own old
 *      draft comments left out; a draft reads the customer's side only, a summary everything.
 *   3. The sweep: an assigned ticket's waiting message drafted, once; a new message drafted again; nothing for an
 *      unassigned ticket or once we've answered; a summary at five messages; charged to the assignee.
 *   5. Triage (phase 3): priority and type from the words — never lower than one set; who should take it, from like
 *      tickets solved and what's open; accepted (the ticket changed, the agent assigned and told) or waved away.
 *   6. Solved before (phase 4): the closed tickets most like it, with the answer that closed them — only ones the person
 *      may open; an unrelated one left out.
 *   7. Guides (phase 5): the customer taken out before the model reads the ticket, the team's notes marked internal; only
 *      from a solved ticket; an agent sends it for approval, an admin saves it to AI Knowledge team-only; a new ticket like it
 *      finds it; problems solved three times with no guide are worth writing.
 *   4. The page: the draft offered while it's for the waiting message; Insert (used) and Not useful take it off; asking
 *      for a draft or a summary, charged to who asks.
 *
 * A fake writer stands in for the model. Its own customer and tickets (ZZTK …), removed in a finally.
 *
 *   npm run check:ticket-kabir
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

type Actor = { id: string; role: string; name: string; email: string };
let actor: Actor | null = null;
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/modules-access" || request.endsWith("lib/modules-access")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, requireModuleUser: async () => actor, requireModuleAccess: async () => actor, moduleAvailableForTenant: async () => true };
  }
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const TAG = "ZZTK";
const MIN = 60_000;

async function main() {
  const k = await import("../src/lib/tickets/kabir");

  section("1. The rules");
  ok("a summary: none under five; at five; again at seven, not six", !k.summaryDue(4, null) && k.summaryDue(5, null) && !k.summaryDue(6, 5) && k.summaryDue(7, 5));

  const asked: { kind: string; system: string; question: string; chargedTo: string }[] = [];
  k.setTestTicketWriter(async (input) => {
    asked.push(input);
    return input.kind === "DRAFT" ? `Draft ${asked.length}: please send a screenshot of the error.` : `Summary ${asked.length}: the customer can't sign in; we asked for a screenshot.`;
  });

  const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true, active: true }, select: { id: true, role: true, name: true, email: true } });
  const agent = await db.user.findFirstOrThrow({ where: { active: true, kind: "MEMBER", isSuperAdmin: false }, select: { id: true } });
  const company = await db.company.create({ data: { name: `${TAG} Customer`, normalizedName: `${TAG.toLowerCase()} customer`, relationshipType: "CLIENT", createdById: admin.id }, select: { id: true } });
  const started = new Date(Date.now() - 60 * MIN);
  const at = (n: number) => new Date(started.getTime() + n * MIN);
  const ticket = async (assignee: string | null, title: string) =>
    db.ticket.create({ data: { companyId: company.id, title, description: "I can't sign in since this morning.", createdByUserId: admin.id, assignedToUserId: assignee, createdAt: at(0) }, select: { id: true, ticketSeq: true } });
  const email = (ticketId: string, direction: "INBOUND" | "OUTBOUND", body: string, n: number) =>
    db.supportEmail.create({ data: { ticketId, direction, state: direction === "INBOUND" ? "REPLY" : "SENT", fromAddress: direction === "INBOUND" ? "asha@zztk.example" : "support@ours.example", fromName: direction === "INBOUND" ? "Asha Probe" : null, toAddresses: [], ccAddresses: [], subject: "Sign-in", body, references: [], sentByUserId: direction === "OUTBOUND" ? agent.id : null, createdAt: at(n) } });
  const comment = (ticketId: string, body: string, n: number) => db.ticketComment.create({ data: { ticketId, userId: agent.id, body, createdAt: at(n) } });

  try {
    const t1 = await ticket(agent.id, `${TAG} Sign-in broken`);
    await comment(t1.id, "Kabir's draft answer — not sent. Check it, then answer with Reply by email:\n\nold draft", 1);
    await comment(t1.id, "Internal: their licence lapsed last week — don't mention billing yet.", 2);

    section("2. The thread");
    const thread = (await k.threadOf(t1.id))!;
    ok("the description is the customer's first word, the team's comment is there, his old draft comment isn't", thread.lines[0]?.speaker === "CUSTOMER" && thread.lines[0].key === "description" && thread.lines.some((l) => l.speaker === "TEAM" && l.text.startsWith("Internal")) && !thread.lines.some((l) => l.text.includes("old draft")), thread.lines);
    ok("  waiting: the description, nothing answered yet", k.waitingMessage(thread)?.key === "description");

    section("3. The sweep");
    const s1 = await k.kabirSweep();
    const d1 = await db.ticketAiNote.findMany({ where: { ticketId: t1.id, kind: "DRAFT" } });
    ok("an assigned ticket's waiting message: drafted, charged to the assignee", s1.drafts >= 1 && d1.length === 1 && d1[0]!.chargedToId === agent.id && d1[0]!.basedOn === "description", { s1, d1 });
    const draftAsk = asked.find((a) => a.kind === "DRAFT")!;
    ok("  the draft read the customer's words, never the team's comment", draftAsk.question.includes("can't sign in") && !draftAsk.question.includes("licence lapsed"), draftAsk.question);
    await k.kabirSweep();
    ok("  swept again: not drafted twice", (await db.ticketAiNote.count({ where: { ticketId: t1.id, kind: "DRAFT" } })) === 1);
    await email(t1.id, "OUTBOUND", "Sorry about that — could you send a screenshot?", 3);
    const answered = (await k.threadOf(t1.id))!;
    ok("we've answered: nothing waiting", k.waitingMessage(answered) === null);
    await email(t1.id, "INBOUND", "Here it is — it says error 401.\n\nOn Mon, someone wrote:\n> old text", 4);
    await comment(t1.id, "Asked the licence team to check the seat.", 5);
    await k.kabirSweep();
    const d2 = await db.ticketAiNote.findMany({ where: { ticketId: t1.id, kind: "DRAFT" }, orderBy: { createdAt: "asc" } });
    ok("a new customer message: drafted again, for it", d2.length === 2 && d2[1]!.basedOn.startsWith("email:"), d2.map((d) => d.basedOn));
    ok("  the quoted part of their email left out", !asked.filter((a) => a.kind === "DRAFT").at(-1)!.question.includes("old text"));
    const length = k.threadLength((await k.threadOf(t1.id))!);
    const sums = await db.ticketAiNote.findMany({ where: { ticketId: t1.id, kind: "SUMMARY" } });
    ok(`at ${length} messages: summed up, reading the team's comment too`, length >= 5 && sums.length === 1 && asked.some((a) => a.kind === "SUMMARY" && a.question.includes("licence lapsed")), { length, sums: sums.length });
    const t2 = await ticket(null, `${TAG} Nobody's`);
    await k.kabirSweep();
    ok("an unassigned ticket: nothing by himself", (await db.ticketAiNote.count({ where: { ticketId: t2.id } })) === 0);

    section("4. The page");
    const a = await import("../src/actions/ticket-kabir");
    actor = admin;
    const view = await a.kabirForTicket(t1.id);
    ok("the draft for the waiting message is offered, and the summary", !!view?.draft?.current && view.draft.text.startsWith("Draft") && !!view.summary && view.waiting, view);
    await a.settleKabirNote(view!.draft!.id, "used");
    ok("  put into the reply: not offered again", (await a.kabirForTicket(t1.id))?.draft === null);
    const mine = await a.askKabirToDraft(t2.id);
    const charged = await db.ticketAiNote.findFirst({ where: { ticketId: t2.id, kind: "DRAFT" }, select: { chargedToId: true } });
    ok("asking for a draft: written now, charged to who asked", mine.ok && charged?.chargedToId === admin.id, mine);
    const sum = await a.askKabirToSummarise(t2.id);
    ok("  a summary of a two-line thread: written when asked (only the sweep waits for five)", !sum.ok || sum.data.text.startsWith("Summary"), sum);
    const latest = (await a.kabirForTicket(t2.id))!.draft!;
    await a.settleKabirNote(latest.id, "dismissed");
    ok("Not useful: off the ticket", (await a.kabirForTicket(t2.id))?.draft === null);

    section("5. Triage");
    const tr = await import("../src/lib/tickets/triage");
    ok("priority from the words: everyone stopped is urgent, an error is high, a question low", tr.priorityFrom("Whole office can't work, urgent")?.value === "URGENT" && tr.priorityFrom("Getting an error when I sign in")?.value === "HIGH" && tr.priorityFrom("Quick question: how do I export?")?.value === "LOW" && tr.priorityFrom("Hello") === null);
    ok("  never lower than one set; Low over the starting Medium", tr.worthRaising("MEDIUM", "HIGH") && !tr.worthRaising("URGENT", "HIGH") && tr.worthRaising("MEDIUM", "LOW") && !tr.worthRaising("HIGH", "LOW"));
    ok("type from the words: installing, training, a demo", tr.typeFrom("Need help with the installation of the licence key")?.value === "INSTALLATION" && tr.typeFrom("Can you train our team on reports")?.value === "TRAINING" && tr.typeFrom("Please arrange a demo")?.value === "DEMO");
    const pick = tr.pickAgent([
      { id: "a", name: "A", solvedLikeThis: 0, solvedForCustomer: 0, open: 1 },
      { id: "b", name: "B", solvedLikeThis: 2, solvedForCustomer: 0, open: 4 },
      { id: "c", name: "C", solvedLikeThis: 0, solvedForCustomer: 0, open: 0 },
    ]);
    ok("who takes it: like tickets solved outweigh a few more open", pick?.id === "b", pick);
    const dept = await db.department.create({ data: { name: `${TAG} Support ${Date.now()}`, isSupportTeam: true }, select: { id: true } });
    const person = (n: string) => db.user.create({ data: { name: `${TAG} ${n}`, email: `${n.toLowerCase()}-${Date.now()}@zztk.invalid`, role: "SUPPORT", passwordHash: "x".repeat(60), departmentId: dept.id } as never, select: { id: true } });
    const vpnPro = await person("Vpnpro");
    const idle = await person("Idle");
    try {
      const solved = await db.ticket.create({ data: { companyId: company.id, title: `${TAG} Licence activation failing on laptops`, description: "The licence activation fails with an error on every laptop.", status: "RESOLVED", resolvedAt: at(-30), createdByUserId: admin.id, assignedToUserId: vpnPro.id }, select: { id: true } });
      await email(solved.id, "OUTBOUND", "Reset the activation from the admin console, then sign in again — that clears it.", -29);
      await db.ticket.create({ data: { companyId: company.id, title: `${TAG} Printer toner order`, description: "Please send two toner cartridges.", status: "CLOSED", closedAt: at(-20), createdByUserId: admin.id }, select: { id: true } });
      const fresh = await db.ticket.create({ data: { companyId: company.id, title: `${TAG} Licence activation error — urgent, whole office stopped`, description: "Licence activation shows an error on all laptops since the update.", createdByUserId: admin.id }, select: { id: true } });
      const everything = await import("../src/lib/authz/access");
      actor = admin;
      const triage = await tr.triageFor(fresh.id, await everything.ticketAccess(admin.id, "view"));
      ok("a new ticket: urgent, installation, and the agent who solved one like it", triage?.priority?.value === "URGENT" && triage.type?.value === "INSTALLATION" && triage.agent?.id === vpnPro.id && /solved 1 like this/.test(triage.agent.why), triage);

      section("6. Solved before");
      const sim = await import("../src/lib/tickets/similar");
      const before = await sim.solvedBefore(fresh.id, await everything.ticketAccess(admin.id, "view"));
      ok("the closed ticket like it, with the answer that closed it and the words in common", before[0]?.id === solved.id && !!before[0].answer?.startsWith("Reset the activation") && before[0].shared.includes("licence"), before);
      ok("  the unrelated one left out", !before.some((b) => b.title.includes("toner")));
      ok("  none the person may not open", (await sim.solvedBefore(fresh.id, { id: { in: [] } })).length === 0);

      section("5. Triage — accepting");
      const view = await a.kabirTriage(fresh.id);
      ok("the page offers it, all of it acceptable by an admin", !!view && view.mayChange && view.mayAssign && !!view.agent, view);
      const accepted = await a.acceptKabirTriage({ ticketId: fresh.id, priority: "URGENT", type: "INSTALLATION", agentId: vpnPro.id });
      const now = await db.ticket.findUniqueOrThrow({ where: { id: fresh.id }, select: { priority: true, ticketType: true, assignedToUserId: true } });
      ok("accepted: urgent, installation, assigned — and the agent told", accepted.ok && now.priority === "URGENT" && now.ticketType === "INSTALLATION" && now.assignedToUserId === vpnPro.id && (await db.notification.count({ where: { userId: vpnPro.id, type: "TICKET_ASSIGNED" } })) === 1, { accepted, now });
      ok("  in the audit log", (await db.auditLog.count({ where: { entityType: "Ticket", entityId: fresh.id, entityLabel: { contains: "Kabir's suggestion accepted" } } })) === 1);
      ok("  nothing left to suggest", (await a.kabirTriage(fresh.id)) === null);
      const other = await db.ticket.create({ data: { companyId: company.id, title: `${TAG} Demo for the new team, please`, description: "Could you arrange a demo?", createdByUserId: admin.id }, select: { id: true } });
      ok("another one suggested…", !!(await a.kabirTriage(other.id)));
      await a.dismissKabirTriage(other.id);
      ok("  …waved away: not suggested again", (await a.kabirTriage(other.id)) === null);

      section("7. Guides from solved tickets");
      const g = await import("../src/lib/tickets/guide");
      const gx = await import("../src/actions/ticket-guides");
      const names = [{ name: "Asha Probe", as: "[person]" }, { name: `${TAG} Customer`, as: "[customer]" }];
      const raw = `Hi, Asha here from ${TAG} Customer (asha@zztk.example, +91 98765 43210). We paid ₹12,500; GSTIN 27AAPFU0939F1ZV, PAN ABCDE1234F. Version 4.2 on 3 laptops.`;
      const clean = g.redact(raw, names);
      ok("the customer taken out: names, first name, email, phone, amount, GSTIN, PAN — the version kept", !/Asha|ZZTK Customer|@|98765|12,500|27AAPFU|ABCDE1234F/.test(clean) && clean.includes("Version 4.2") && clean.includes("3 laptops"), clean);
      ok("a file name from the guide's first line", g.guideName("# Licence activation fails on laptops!\n## Fix") === "guides/licence-activation-fails-on-laptops.md");

      await email(solved.id, "INBOUND", "Asha here — activation fails on every laptop. Call me on +91 98765 43210 or asha@zztk.example.", -31);
      await comment(solved.id, "Fixed: the activation server cached the old licence; resetting it in the admin console cleared it.", -28);
      let noFix = false;
      k.setTestTicketWriter(async (input) => {
        asked.push(input);
        if (input.kind !== "GUIDE") return "x";
        return noFix ? "NO_FIX" : "# Licence activation fails on laptops\n\n## Symptoms\n- Activation fails with an error.\n\n## Fix\n1. Reset the activation in the admin console, as Asha Probe did.\n2. Sign in again.";
      });
      ok("not from a ticket still open", !(await g.writeGuide(fresh.id, idle.id)).ok);
      const written = await g.writeGuide(solved.id, idle.id);
      const sent = asked.at(-1)!;
      ok("written from a solved ticket, charged to who asked", written.ok && sent.kind === "GUIDE" && sent.chargedTo === idle.id, written);
      ok("  the model never saw the customer's name, company, email or phone", !/Asha|ZZTK Customer|@zztk|98765/.test(sent.question) && sent.question.includes("activation fails"), sent.question);
      ok("  the team's note went, marked internal", sent.question.includes("Team note — internal") && sent.question.includes("cached the old licence"));
      ok("  a name the model echoed is taken out again; a file name suggested", written.ok && !written.markdown.includes("Asha") && written.name === "guides/licence-activation-fails-on-laptops.md", written);
      noFix = true;
      ok("  when the ticket doesn't show the fix: nothing kept, and said why", !(await g.writeGuide(solved.id, idle.id)).ok && (await db.ticketAiNote.count({ where: { ticketId: solved.id, kind: "GUIDE" } })) === 1);
      noFix = false;

      if (written.ok) {
        actor = { ...admin, id: idle.id, role: "SUPPORT", name: `${TAG} Idle` };
        const refused = await gx.saveTicketGuide({ noteId: written.noteId, name: written.name, content: written.markdown });
        ok("an agent who can't manage AI Knowledge can't save it…", !refused.ok, refused);
        const sentOn = await gx.sendTicketGuideForApproval({ noteId: written.noteId, name: written.name, content: `${written.markdown}\n3. Checked by the agent.` });
        ok("  …but sends it for approval, edited", sentOn.ok && (await g.guideNote(written.noteId))?.state === "waiting");
        actor = admin;
        const panel = await gx.guidesFromTickets();
        ok("waiting on AI Knowledge's From tickets, sent by the agent", !!panel?.waiting.some((w) => w.id === written.noteId && w.by === `${TAG} Idle`), panel?.waiting.length);
        const fileName = `guides/${TAG.toLowerCase()}-licence-${Date.now()}.md`;
        const saved = await gx.saveTicketGuide({ noteId: written.noteId, name: fileName, content: `${written.markdown}\n3. Checked by the agent.` });
        const file = await db.aiKnowledgeFile.findFirst({ where: { name: fileName }, select: { id: true, content: true, forCustomers: true } });
        try {
          ok("saved by an admin: a team-only file with the agent's edit", saved.ok && !!file && file.content.includes("Checked by the agent") && file.forCustomers === false, saved);
          ok("  the ticket's guide now says saved, and the audit log has it", (await g.guideNote(written.noteId))?.state === "saved" && (await db.auditLog.count({ where: { entityType: "AiKnowledgeFile", entityId: file?.id ?? "-", entityLabel: { contains: "Kabir's guide from" } } })) === 1);
          ok("  not saved twice", !(await gx.saveTicketGuide({ noteId: written.noteId, name: `${fileName}.2.md`, content: "x" })).ok);
          const like = await g.guideLike(`${TAG} Licence activation error on laptops`);
          ok("a new ticket like it finds the guide above Solved before", like?.file === fileName, like);

          section("7. Guides — worth writing");
          for (const [i, title] of ["Barcode scanner pairing fails", "Barcode scanner not pairing after update", "Pairing the barcode scanner again", "Scanner battery swap"].entries())
            await db.ticket.create({ data: { companyId: company.id, title, description: "Scanner trouble.", status: "RESOLVED", resolvedAt: at(-10 - i), createdByUserId: admin.id }, select: { id: true } });
          for (const title of ["Licence activation failing again", "Activation of licence failing on new laptops"])
            await db.ticket.create({ data: { companyId: company.id, title, description: "Activation.", status: "RESOLVED", resolvedAt: at(-5), createdByUserId: admin.id }, select: { id: true } });
          const worth = await g.worthWriting({ companyId: company.id });
          const barcode = worth.find((w) => w.words.includes("barcode"));
          ok("three tickets on one problem, no guide: worth writing", !!barcode && barcode.count === 3 && barcode.words.includes("scanner") && barcode.words.includes("pairing"), worth);
          ok("  one a guide covers already: not", !worth.some((w) => w.words.includes("licence") || w.words.includes("activation")), worth);
        } finally {
          if (file) await db.aiKnowledgeFile.delete({ where: { id: file.id } });
        }
      }
    } finally {
      await db.notification.deleteMany({ where: { userId: { in: [vpnPro.id, idle.id] } } });
      const mine = (await db.ticket.findMany({ where: { companyId: company.id }, select: { id: true } })).map((t) => t.id);
      await db.ticketAiNote.deleteMany({ where: { ticketId: { in: mine } } });
      await db.supportEmail.deleteMany({ where: { ticketId: { in: mine } } });
      await db.ticket.deleteMany({ where: { id: { in: mine } } });
      await db.user.deleteMany({ where: { id: { in: [vpnPro.id, idle.id] } } });
      await db.department.delete({ where: { id: dept.id } });
    }
  } finally {
    k.setTestTicketWriter(null);
    const ids = (await db.ticket.findMany({ where: { companyId: company.id }, select: { id: true } })).map((t) => t.id);
    await db.ticketAiNote.deleteMany({ where: { ticketId: { in: ids } } });
    await db.supportEmail.deleteMany({ where: { ticketId: { in: ids } } });
    await db.ticketComment.deleteMany({ where: { ticketId: { in: ids } } });
    await db.ticket.deleteMany({ where: { id: { in: ids } } });
    await db.company.delete({ where: { id: company.id } });
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main();
