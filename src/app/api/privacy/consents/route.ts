import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { canViewContacts } from "@/lib/authz/contact-access";
import { maskContactRows } from "@/lib/contacts/masking";
import { csvFilename, csvRow } from "@/lib/csv";
import { workspaceClock } from "@/lib/time/workspace";
import { getSecurityPolicy } from "@/lib/security/store";
import { exportDecision } from "@/lib/security/policy";
import { noteRecordsRead } from "@/lib/security/bulk-read";
import { consentRegister, consentRegisterAll } from "@/lib/privacy/consents";

export const dynamic = "force-dynamic";

/**
 * The consent register as a CSV (owner, 28 Nov 2026 — the DPDP toolkit; src/lib/privacy/consents.ts), filtered as the page
 * is: for whoever manages the workspace's settings and works with contacts, within the workspace's export limit, names
 * and emails as the field policy shows them in a list, the download in the audit log.
 */
export async function GET(request: Request) {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage")) || !(await canViewContacts(user.id))) return new NextResponse("Not found", { status: 404 });
  const sp = new URL(request.url).searchParams;
  const filter = { topic: sp.get("topic") ?? undefined, status: sp.get("status") ?? undefined, source: sp.get("source") ?? undefined, q: sp.get("q") ?? undefined };
  const { total } = await consentRegister(filter, 1, 1);
  const decision = exportDecision(total, await getSecurityPolicy());
  if (!decision.allowed) return new NextResponse(decision.reason, { status: 403 });

  const clock = await workspaceClock();
  const lines = [csvRow(["Person", "Email", "Company", "About", "Status", "How", "Evidence", "Since", "Recorded by", "Withdrawn"])];
  for await (const rows of consentRegisterAll(filter)) {
    const masked = await maskContactRows(user.id, "list", rows.map((r) => ({ id: r.contactId, name: r.contactName, email: r.email, phone: null })));
    rows.forEach((r, i) =>
      lines.push(csvRow([masked[i]!.name, masked[i]!.email ?? "", r.company, r.topicLabel, r.status, r.sourceLabel, r.evidence ?? "", clock.date(r.capturedAt), r.capturedBy ?? "", r.withdrawnAt ? clock.date(r.withdrawnAt) : ""])),
    );
  }
  await noteRecordsRead({ userId: user.id, userName: user.name, count: total, what: "consent records", path: "/settings/privacy/consents" }).catch(() => {});
  return new NextResponse(String.fromCharCode(0xfeff) + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFilename("consent-register", new Date(), clock)}"`,
      "Cache-Control": "no-store",
    },
  });
}
