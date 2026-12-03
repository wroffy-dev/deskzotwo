/**
 * check:call-popup — a customer's call ringing on the business line, shown as it rings (owner, 3 Dec 2026 —
 * src/lib/telephony/live.ts, src/actions/call-popup.ts, src/components/calls/incoming-call.tsx).
 *
 *   1. Who is told: the member it rings, as linked in Settings › Cloud calling; else the caller's account manager; else
 *      whoever the line's missed calls go to; never for a call out.
 *   2. CallerDesk's Live Call webhook: the person it rings gets the call's id on their live connection, at once.
 *   3. Who is calling: the caller's card for the person told — company, open lead — and nothing for anybody else.
 *   4. Over: told again, so the pop-up closes.
 *
 * Against the local database: its own customer, its own connection where there is none (else the one there is, its
 * settings left as they were); nothing is sent to CallerDesk. Everything made is removed.
 *
 *   npm run check:call-popup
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
const istNow = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");

async function main() {
  const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true, active: true }, select: { id: true, name: true, email: true } });
  const other = await db.user.findFirstOrThrow({ where: { active: true, isSuperAdmin: false, kind: "MEMBER" }, select: { id: true, name: true, email: true } });
  const as = (u: { id: string; name: string; email: string | null }) => (actor = { id: u.id, role: "ADMIN", name: u.name, email: u.email ?? "zz@example.invalid" });
  as(admin);
  const run = Date.now().toString(36);
  const customer = `97${String(Date.now()).slice(-8)}`;
  const agentNumber = `96${String(Date.now()).slice(-8)}`;
  const { digestSecret } = await import("../src/lib/crypto");
  const token = `zzpopup${run}${"x".repeat(20)}`;

  const existing = await db.telephonyConnection.findFirst({ select: { id: true } });
  const connection =
    existing ??
    (await db.telephonyConnection.create({
      data: { provider: "CALLERDESK", authCodeEnc: "zz-not-a-key", deskphone: "08000000000", webhookTokenHash: await digestSecret(token), webhookTokenEnc: "zz" },
      select: { id: true },
    }));
  const made = !existing;
  const company = await db.company.create({ data: { name: `Zz Popup ${run}`, normalizedName: `zz popup ${run}`, relationshipType: "CLIENT", createdById: admin.id, ownerUserId: other.id }, select: { id: true } });
  const calls: string[] = [];
  let agentId: string | null = null;
  try {
    const contact = await db.contact.create({ data: { companyId: company.id, name: `Zz Caller ${run}`, phone: `+91 ${customer}`, isPrimary: true }, select: { id: true } });
    await db.lead.create({ data: { companyId: company.id, title: `Zz Renewal ${run}`, ownerUserId: other.id } as never });
    const live = await import("../src/lib/telephony/live");
    const { phoneKey } = await import("../src/lib/companies/duplicates");

    section("1. Who is told");
    const base = { connectionId: connection.id, customerKey: phoneKey(customer), agentUserId: null as string | null };
    ok("the member it rings", (await live.whoHearsCall({ ...base, direction: "INBOUND", agentUserId: admin.id })).join() === admin.id);
    ok("  else the caller's account manager", (await live.whoHearsCall({ ...base, direction: "INBOUND" })).join() === other.id);
    const before = await db.telephonyConnection.findUniqueOrThrow({ where: { id: connection.id }, select: { missedCallsUserId: true } });
    if (made) {
      await db.telephonyConnection.update({ where: { id: connection.id }, data: { missedCallsUserId: admin.id } });
      ok("  else whoever the line's missed calls go to", (await live.whoHearsCall({ ...base, direction: "INBOUND", customerKey: phoneKey(`95${customer.slice(2)}`) })).join() === admin.id);
      await db.telephonyConnection.update({ where: { id: connection.id }, data: { missedCallsUserId: before.missedCallsUserId } });
    }
    ok("never a call out", (await live.whoHearsCall({ ...base, direction: "OUTBOUND", agentUserId: admin.id })).length === 0);

    section("2. The Live Call webhook");
    if (made) {
      const agent = await db.telephonyAgent.create({ data: { connectionId: connection.id, userId: admin.id, memberId: `zz${run}`, memberName: "Zz desk", memberNumber: agentNumber, numberKey: phoneKey(agentNumber)! }, select: { id: true } });
      agentId = agent.id;
      const bus = await import("../src/lib/chat/bus");
      const { tenantKey } = await import("../src/lib/tenancy/cache");
      const heard: unknown[] = [];
      const stop = bus.subscribe(await tenantKey(), admin.id, (e) => heard.push(e));
      const route = await import("../src/app/api/telephony/callerdesk/[token]/route");
      const callSid = `zz-sid-${run}`;
      const response = await route.POST(
        new Request(`http://deskzo.localhost/api/telephony/callerdesk/${token}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "live_call", CallSid: callSid, SourceNumber: customer, DestinationNumber: "08000000000", DialWhomNumber: agentNumber, StartTime: istNow(), Direction: "IVR" }),
        }),
        { params: Promise.resolve({ token }) },
      );
      const row = await db.telephonyCall.findFirst({ where: { connectionId: connection.id, providerCallId: callSid }, select: { id: true, state: true, agentUserId: true } });
      if (row) calls.push(row.id);
      ok("kept as ringing, the member's person on it", response.status === 200 && row?.state === "LIVE" && row.agentUserId === admin.id, row);
      ok("  the person it rings told at once — its id alone", heard.some((e) => JSON.stringify(e) === JSON.stringify({ type: "call", callId: row?.id })), heard);

      section("3. Who is calling");
      const popup = await import("../src/actions/call-popup");
      const shown = await popup.incomingCall(row!.id);
      ok("the caller's card: who, their company, the open lead", shown?.state === "LIVE" && shown.card?.contact.id === contact.id && shown.card.company.id === company.id && shown.card.leads.length === 1, shown);
      as(other);
      ok("  nothing for somebody it wasn't shown to", (await popup.incomingCall(row!.id)) === null);
      as(admin);

      section("4. Over");
      heard.length = 0;
      await db.telephonyCall.update({ where: { id: row!.id }, data: { state: "ENDED", endedAt: new Date(), outcome: "NO_ANSWER" } });
      await live.announceCall(row!.id);
      ok("told again, as over", heard.some((e) => JSON.stringify(e) === JSON.stringify({ type: "call", callId: row!.id, ended: true })), heard);
      const after = await popup.incomingCall(row!.id);
      ok("  the pop-up reads it over, and missed", after?.state === "ENDED" && after.answered === false, after);
      stop();
    } else ok("a CallerDesk connection is already set up here — the webhook part is left out, so its settings aren't touched", true);
  } finally {
    const logs = (await db.telephonyCall.findMany({ where: { id: { in: calls } }, select: { callLogId: true } })).flatMap((c) => (c.callLogId ? [c.callLogId] : []));
    await db.telephonyCall.deleteMany({ where: { id: { in: calls } } });
    if (logs.length) await db.callLog.deleteMany({ where: { id: { in: logs } } });
    if (agentId) await db.telephonyAgent.delete({ where: { id: agentId } });
    if (made) await db.telephonyConnection.delete({ where: { id: connection.id } });
    await db.lead.deleteMany({ where: { companyId: company.id } });
    await db.contact.deleteMany({ where: { companyId: company.id } });
    await db.company.delete({ where: { id: company.id } });
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main();
