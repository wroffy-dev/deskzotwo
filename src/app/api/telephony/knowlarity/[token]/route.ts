import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { digestSecret } from "@/lib/crypto";
import { readTextWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { parsePushedCall } from "@/lib/telephony/knowlarity";
import { recordCall } from "@/lib/telephony/ingest";
import { confirmFromList } from "@/lib/telephony/sync";
import { announceCall } from "@/lib/telephony/live";
import { integrationSwitchedOn } from "@/lib/integrations/switches";

/**
 * Knowlarity's pushes (owner, 4 Dec 2026 — src/lib/telephony/knowlarity.ts): a call's CDR once it's over, and its live
 * events (ORIGINATE … HANGUP) as it rings, posted by Knowlarity to the address Settings › Cloud calling shows — this
 * workspace's own host, with the connection's secret in the path. Optional: calls are read from Knowlarity's call log
 * every five minutes without it.
 *
 * Knowlarity signs nothing, so the secret address is all a sender has, and even then a pushed call is not believed: it
 * is kept, and logged only once Knowlarity's own call log has it — asked here once it's over, and on the heartbeat if
 * the log hasn't caught up. JSON, form fields or the same fields in the address all work. A batch (an array, or
 * Knowlarity's `objects`) is read call by call. Anything unreadable is answered 200, so Knowlarity stops retrying it.
 */

const MAX_BODY = 64_000;
const MAX_IN_BATCH = 50;

type Json = Record<string, unknown>;

async function bodiesOf(request: Request): Promise<Json[]> {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  if (request.method !== "POST") return [query];
  const raw = (await readTextWithin(request, MAX_BODY)) ?? "";
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/x-www-form-urlencoded")) return [{ ...query, ...Object.fromEntries(new URLSearchParams(raw)) }];
    const body = raw.trim() ? (JSON.parse(raw) as unknown) : {};
    const list = Array.isArray(body) ? body : body && typeof body === "object" && Array.isArray((body as Json).objects) ? ((body as Json).objects as unknown[]) : [body];
    return list
      .filter((b): b is Json => !!b && typeof b === "object" && !Array.isArray(b))
      .slice(0, MAX_IN_BATCH)
      .map((b) => ({ ...query, ...b }));
  } catch {
    return [query];
  }
}

async function handle(request: Request, token: string) {
  if (!/^[A-Za-z0-9_-]{24,100}$/.test(token)) return NextResponse.json({ ok: false }, { status: 404 });
  try {
    const connection = await db.telephonyConnection.findUnique({ where: { webhookTokenHash: await digestSecret(token) }, select: { id: true, active: true, provider: true } });
    if (!connection?.active || connection.provider !== "KNOWLARITY") return NextResponse.json({ ok: false }, { status: 404 });
    if (!(await moduleAvailableForTenant("calls"))) return NextResponse.json({ ok: true, ignored: "calls are off" });
    // Switched off in Settings › Integrations: answered, so Knowlarity doesn't retry, and nothing logged.
    if (!(await integrationSwitchedOn("knowlarity"))) return NextResponse.json({ ok: true, ignored: "Knowlarity is switched off" });

    const calls = (await bodiesOf(request)).map((b) => parsePushedCall(b)).filter((c) => c !== null);
    if (!calls.length) return NextResponse.json({ ok: true, ignored: "not a call" });
    let logged = 0;
    let state: string | null = null;
    for (const call of calls) {
      const kept = await recordCall(connection.id, call, "webhook");
      state = kept.state;
      // Ringing, or over: shown to whoever it rings at once (src/lib/telephony/live.ts).
      await announceCall(kept.id);
      // Over: ask Knowlarity's call log for it now, so it's logged while the caller is still at their desk.
      const confirmed = call.live
        ? null
        : await confirmFromList(connection.id, call).catch((err) => {
            console.error("knowlarity confirm failed", err instanceof Error ? err.message : err);
            return null;
          });
      if (confirmed ?? kept.logged) logged += 1;
    }
    return NextResponse.json({ ok: true, state, calls: calls.length, logged });
  } catch (err) {
    if (notMigratedYet(err)) return NextResponse.json({ ok: true });
    console.error("knowlarity push failed", err);
    // A 500 has Knowlarity try again later, which is what's wanted when something here broke.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(request, (await params).token);
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(request, (await params).token);
}
