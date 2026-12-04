import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { verifyStripeSignature } from "@/lib/billing/stripe";
import { notMigratedYet } from "@/lib/not-migrated";
import { confirmLink } from "@/lib/collect/links";

/**
 * Stripe saying a checkout on one of this business's pay-now links finished (owner, 4 Dec 2026 — src/lib/collect/
 * stripe.ts), at /api/collect/stripe. The business adds that address as a webhook in its own Stripe account, and gives
 * Deskzo the webhook's signing secret.
 *
 *   · Signed, or refused: `Stripe-Signature` is checked against the raw body with that secret, and a signature more
 *     than five minutes from now is refused, so a captured notice can't be sent again later. The check is the platform
 *     billing's (src/lib/billing/stripe.ts `verifyStripeSignature`) — only the secret differs.
 *   · Even signed, it only names a link. The link is read back from Stripe with the business's key (`confirmLink`)
 *     before anything is recorded, as every gateway's notice is (src/app/api/collect/[provider]/route.ts).
 *   · Paid once: a link is claimed as it's recorded, so the same notice again, or the sweep asking at the same moment,
 *     finds it paid and does nothing.
 *   · Anything else — another event, a link that isn't ours — is answered 200 and ignored, so Stripe stops sending it.
 *
 * Switched off in Settings › Integrations, notices are still acted on, as Razorpay's and Cashfree's are: no new link is
 * made through Stripe, but a customer paying a link already sent is still recorded against the invoice
 * (src/lib/collect/gateways.ts).
 */

/** The events that can mean a link was paid: card payments at once, bank debits once they clear. */
const PAID_EVENTS = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

export type NoticeAnswer = { status: number; body: Record<string, unknown> };

/** Not migrated to 20261234700000_stripe_gateway: Postgres has no STRIPE in the enum yet. */
const noStripeYet = (err: unknown) => notMigratedYet(err) || /invalid input value for enum|22P02/.test(err instanceof Error ? err.message : String(err));

export async function receiveStripeNotice(raw: string, signature: string | null, nowMs = Date.now()): Promise<NoticeAnswer> {
  let gateway: { webhookSecretEnc: string | null } | null;
  try {
    gateway = await db.paymentGateway.findUnique({ where: { provider: "STRIPE" }, select: { webhookSecretEnc: true } });
  } catch (err) {
    if (noStripeYet(err)) return { status: 200, body: { ok: true, ignored: "not set up" } };
    throw err;
  }
  // No secret is no way to tell Stripe from anybody: refused, as a bad signature is. Disconnecting wipes it.
  if (!gateway?.webhookSecretEnc) return { status: 400, body: { ok: false, error: "Stripe isn't connected here." } };
  const secret = await decryptSecret(gateway.webhookSecretEnc);
  if (!verifyStripeSignature(raw, signature, secret, nowMs)) return { status: 400, body: { ok: false, error: "bad signature" } };

  let event: { id?: unknown; type?: unknown; data?: { object?: { object?: unknown; payment_link?: unknown } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return { status: 400, body: { ok: false, error: "not json" } };
  }
  const type = typeof event?.type === "string" ? event.type : "";
  if (!PAID_EVENTS.has(type)) return { status: 200, body: { ok: true, ignored: type || "no type" } };
  const session = event.data?.object;
  const providerLinkId = session?.object === "checkout.session" && typeof session.payment_link === "string" ? session.payment_link : null;
  if (!providerLinkId) return { status: 200, body: { ok: true, ignored: "no pay-now link" } };

  const link = await db.paymentLink.findFirst({ where: { providerLinkId, gateway: { provider: "STRIPE" } }, select: { id: true, status: true } });
  if (!link) return { status: 200, body: { ok: true, ignored: "not one of ours" } };
  // Told again, or the sweep got there first.
  if (link.status !== "ACTIVE") return { status: 200, body: { ok: true, already: link.status.toLowerCase() } };
  return { status: 200, body: { ok: true, outcome: await confirmLink(link.id) } };
}
