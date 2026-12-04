import { NextResponse } from "next/server";
import { readTextWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { readPushBody } from "@/lib/indiamart/api";
import { connectionForPush, receivePushed } from "@/lib/indiamart/server";

/**
 * IndiaMART's Push API (owner, 4 Dec 2026 — src/lib/indiamart): each buyer enquiry POSTed here the moment it reaches the
 * company's Lead Manager. Set in Lead Manager › Import/Export Leads › Push API › Other, to the address Settings ›
 * IndiaMART shows — this workspace's own host, the connection's secret in the path.
 *
 * IndiaMART signs nothing, so the secret address is all a sender has. It counts a 200 as received and keeps retrying
 * anything else — switching the push off after 48 hours of refusals — so: 200 for anything we've kept, already have, or
 * will never be able to use; 500 only when something here broke, so it comes again. Switched off in Settings ›
 * Integrations: 200, nothing kept — the heartbeat's read brings it in once it's back on.
 */

const MAX_BODY = 64_000;

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    if (!(await connectionForPush(token))) return NextResponse.json({ ok: false }, { status: 404 });
    if (!(await moduleAvailableForTenant("leads"))) return NextResponse.json({ ok: true, ignored: "leads are off" });
    if (!(await integrationSwitchedOn("indiamart"))) return NextResponse.json({ ok: true, ignored: "IndiaMART is switched off" });

    const raw = (await readTextWithin(request, MAX_BODY)) ?? "";
    let body: unknown = null;
    try {
      body = raw.trim() ? JSON.parse(raw) : null;
    } catch {
      return NextResponse.json({ ok: true, ignored: "not JSON" });
    }
    const lead = readPushBody(body);
    if (!lead) return NextResponse.json({ ok: true, ignored: "no enquiry in it" });
    const done = await receivePushed(lead);
    return NextResponse.json({ ok: true, brought: done.brought, already: done.seen });
  } catch (err) {
    if (notMigratedYet(err)) return NextResponse.json({ ok: false }, { status: 404 });
    console.error("indiamart push failed", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
