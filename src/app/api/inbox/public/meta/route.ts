import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { restoreInProgressFor } from "@/lib/backup/maintenance";
import { readTextWithin } from "@/lib/http/body";
import { metaApp, tenantForPhoneNumber, touchNumberRoute } from "@/lib/inbox/meta-app";
import { deliverMetaWebhook, type MetaDelivery } from "@/lib/inbox/meta-webhook";
import { verifySignature } from "@/lib/inbox/whatsapp";

/**
 * Meta's WhatsApp webhook for Deskzo's own Meta app (owner, 27 Nov 2026 — src/lib/inbox/meta-app.ts): one address
 * for every workspace's numbers connected from the WhatsApp Business app, set once on the app in Meta.
 *
 *   GET   Meta checking the address: the console's verify token must match, and the challenge is echoed.
 *   POST  messages, receipts and the business's own replies from the phone, signed with Deskzo's app secret
 *         (X-Hub-Signature-256) — nothing is read until it checks out. Each is taken to the workspace its number
 *         belongs to (the control plane's WhatsAppNumberRoute); a number no workspace has is dropped. A failure
 *         answers 500 so Meta tries again; what was already kept is skipped then.
 *
 * Any host will do, the workspace coming from the number; outside the proxy, like the workspace's own address
 * (src/app/api/inbox/public/whatsapp).
 */

export const dynamic = "force-dynamic";

const BODY_LIMIT = 1024 * 1024;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(req: NextRequest) {
  const app = await metaApp().catch(() => null);
  const q = req.nextUrl.searchParams;
  if (!app || q.get("hub.mode") !== "subscribe" || !same(q.get("hub.verify_token") ?? "", app.verifyToken)) return new Response("Forbidden", { status: 403 });
  return new Response((q.get("hub.challenge") ?? "").slice(0, 200), { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function POST(req: NextRequest) {
  const raw = await readTextWithin(req, BODY_LIMIT);
  if (raw === null) return NextResponse.json({ ok: false }, { status: 413 });
  const app = await metaApp().catch(() => null);
  if (!app || !verifySignature(raw, req.headers.get("x-hub-signature-256"), app.appSecret)) return NextResponse.json({ ok: false }, { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const outcome: MetaDelivery = await deliverMetaWebhook(body, {
    tenantFor: tenantForPhoneNumber,
    held: (tenant) => tenant.status !== "ACTIVE" || restoreInProgressFor(tenant),
    heard: touchNumberRoute,
  });
  if (outcome.retry) return NextResponse.json({ ok: false }, { status: outcome.retry === "held" ? 503 : 500, ...(outcome.retry === "held" ? { headers: { "retry-after": "60" } } : {}) });
  return NextResponse.json({ ok: true });
}
