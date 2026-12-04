import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { confirmLink } from "@/lib/collect/links";
import { readTextWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { refundNoticed } from "@/lib/receivables/refunds";
import { receiveStripeNotice } from "@/lib/collect/stripe-notice";

/**
 * A gateway saying one of this workspace's pay-now links changed (owner, 23 Oct 2026 — src/lib/collect).
 *
 * Never believed: it only names a link, which is then read back from the gateway with the business's own keys
 * (`confirmLink`) — so a forged notice can't record a payment, and nothing here depends on how each gateway
 * signs. A link asked about in the last half-minute isn't asked again, so a flood of notices is a handful of
 * calls. Unknown links, and anything unreadable, are answered 200 so the gateway stops retrying.
 *
 *   · Razorpay: set on the business's Razorpay dashboard, events payment_link.* — the link is
 *     payload.payment_link.entity.id.
 *     And refund.* (owner, 29 Nov 2026 — src/lib/receivables/refunds.ts): the refund is payload.refund.entity.id, asked
 *     about again with the business's keys in the same way.
 *   · Cashfree: given with each link (link_meta.notify_url) — the link is data.link_id, as JSON or form data.
 *   · Stripe (owner, 4 Dec 2026): set on the business's Stripe dashboard, events checkout.session.completed and
 *     checkout.session.async_payment_succeeded. Unlike the others, its signature is checked first, and an unsigned or
 *     stale notice is refused (src/lib/collect/stripe-notice.ts) — then the link is read back all the same.
 */

const ASKED_WITHIN_MS = 30_000;

function linkIdFrom(provider: "RAZORPAY" | "CASHFREE", raw: string, contentType: string): string | null {
  try {
    if (provider === "RAZORPAY") {
      const body = JSON.parse(raw) as { payload?: { payment_link?: { entity?: { id?: unknown } } } };
      const id = body.payload?.payment_link?.entity?.id;
      return typeof id === "string" ? id : null;
    }
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const form = new URLSearchParams(raw);
      const direct = form.get("link_id") ?? form.get("linkId");
      if (direct) return direct;
      const data = form.get("data");
      return data ? (((JSON.parse(data) as { link_id?: unknown }).link_id as string) ?? null) : null;
    }
    const body = JSON.parse(raw) as { data?: { link_id?: unknown } };
    return typeof body.data?.link_id === "string" ? body.data.link_id : null;
  } catch {
    return null;
  }
}

/** A Razorpay refund notice's refund (refund.processed, refund.failed…), or null for any other notice. */
function refundIdFrom(raw: string): string | null {
  try {
    const body = JSON.parse(raw) as { event?: unknown; payload?: { refund?: { entity?: { id?: unknown } } } };
    if (typeof body.event !== "string" || !body.event.startsWith("refund.")) return null;
    const id = body.payload?.refund?.entity?.id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: segment } = await params;
  // Stripe (owner, 4 Dec 2026): signed, and checked before anything is read (src/lib/collect/stripe-notice.ts).
  if (segment === "stripe") {
    const body = await readTextWithin(request, 200_000);
    if (body === null) return NextResponse.json({ ok: true, ignored: "too large" });
    try {
      const answer = await receiveStripeNotice(body, request.headers.get("stripe-signature"));
      return NextResponse.json(answer.body, { status: answer.status });
    } catch (err) {
      console.error("stripe notice failed", err);
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }
  const provider = segment === "razorpay" ? "RAZORPAY" : segment === "cashfree" ? "CASHFREE" : null;
  if (!provider) return NextResponse.json({ ok: false }, { status: 404 });

  // Security audit, 11 Nov 2026 (SEC-27): read streamed and stopped at 200 KB; a larger notice names no link.
  const raw = await readTextWithin(request, 200_000);
  if (raw === null) return NextResponse.json({ ok: true, ignored: "too large" });
  if (provider === "RAZORPAY") {
    const refundId = refundIdFrom(raw);
    if (refundId) {
      try {
        return NextResponse.json({ ok: true, refund: await refundNoticed(refundId) });
      } catch (err) {
        console.error("refund notice failed", err);
        return NextResponse.json({ ok: false }, { status: 500 });
      }
    }
  }
  const providerLinkId = linkIdFrom(provider, raw, request.headers.get("content-type") ?? "");
  if (!providerLinkId) return NextResponse.json({ ok: true, ignored: "no link named" });

  try {
    const link = await db.paymentLink.findFirst({
      where: { providerLinkId, gateway: { provider } },
      select: { id: true, status: true, checkedAt: true },
    });
    if (!link || link.status !== "ACTIVE") return NextResponse.json({ ok: true });
    if (link.checkedAt && Date.now() - link.checkedAt.getTime() < ASKED_WITHIN_MS) return NextResponse.json({ ok: true, asked: "recently" });
    const outcome = await confirmLink(link.id);
    return NextResponse.json({ ok: true, outcome });
  } catch (err) {
    if (notMigratedYet(err)) return NextResponse.json({ ok: true });
    console.error("collect notice failed", err);
    // A 500 has the gateway try again later, which is what's wanted when something here broke.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
