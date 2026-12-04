import type { PaymentGatewayMode, PaymentMethod } from "@prisma/client";
import { GATEWAY_TIMEOUT_MS, GatewayError } from "@/lib/billing/gateway";
import { formEncode } from "@/lib/billing/stripe";
import { getCurrency } from "@/lib/currency";
import type { GatewayKeys, GatewayLink, LinkRequest } from "@/lib/collect/gateway-api";

/**
 * A business's own Stripe account, for pay-now links (owner, 4 Dec 2026) — the third gateway, beside Razorpay and
 * Cashfree (src/lib/collect/gateway-api.ts). Plain fetch, no SDK, as the other two are.
 *
 * Not Deskzo's platform billing (src/lib/billing/stripe.ts), which charges Deskzo's own customers through Deskzo's
 * own Stripe account. Only its two pure helpers are shared: Stripe's form encoding here, and the signature check
 * in src/lib/collect/stripe-notice.ts. The keys here are always the business's.
 *
 * Why a Payment Link and not a Checkout Session: a pay-now link here lives for 30 days and goes out in every reminder,
 * on the invoice and in the customer portal (src/lib/collect/links.ts). A Checkout Session lapses within a day, so a
 * reminder would carry a dead link by the next morning. A Payment Link stays open until it is closed, which is what
 * the other gateways' links do, and it is closed the same way when the balance changes.
 *
 *   · A link is a Price for the amount owed, in the invoice's currency and in its smallest unit (cents, paise, whole
 *     yen), and a Payment Link for one of it, limited to one completed payment so it can't be paid twice.
 *   · Paid is read back from Stripe: the link's completed Checkout Sessions whose payment_status is "paid". A bank
 *     debit still processing is "unpaid", and is recorded once Stripe says it has gone through.
 *   · Closed is the Payment Link switched off, and any checkout still open on it expired.
 *   · Lapsed: a Payment Link has no end date of its own, so the link's 30 days are kept in its notes, and a link read
 *     unpaid after them is closed then, as Razorpay's and Cashfree's lapse at the gateway.
 *
 * Never tried against Stripe's real API — only the fake in scripts/check-stripe.ts.
 */

const API = "https://api.stripe.com/v1";
/** The API version these calls were written against, so the shapes read here don't change under them. */
const STRIPE_VERSION = "2024-06-20";

type Fetcher = typeof fetch;

let checkFetcher: Fetcher | null = null;

/** For scripts/check-stripe.ts only: Stripe is answered by a fake. Null puts the real Stripe back. */
export function setStripeFetcherForChecks(fetcher: Fetcher | null): void {
  checkFetcher = fetcher;
}

const fetcherNow = (): Fetcher => checkFetcher ?? fetch;

// ─── Keys ──────────────────────────────────────────────────────────────────────────────────────

/** Test or live from the key's own prefix: sk_test_ / sk_live_, or rk_ for a restricted key. Null for anything else. */
export function stripeKeyMode(secretKey: string): PaymentGatewayMode | null {
  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{8,}$/.exec(secretKey.trim());
  if (!m) return null;
  return m[2] === "live" ? "LIVE" : "TEST";
}

/** What is kept as the key's name: its prefix and last four, as Stripe's own dashboard shows a key. Not a secret. */
export function stripeKeyHint(secretKey: string): string {
  const key = secretKey.trim();
  const prefix = /^(sk|rk)_(test|live)_/.exec(key)?.[0] ?? "";
  return `${prefix}…${key.slice(-4)}`;
}

export type StripeKeysTyped = { ok: true; mode: PaymentGatewayMode; keyId: string } | { ok: false; error: string };

/**
 * What an admin typed for Stripe, read: the secret key (blank keeps the one saved) and the webhook's signing secret
 * (blank keeps the one saved; one is needed, or a payment would only be seen by the sweep). The mode is the key's.
 */
export function readStripeKeys(input: {
  secretKey: string | null;
  webhookSecret: string | null;
  saved: { keyId: string; mode: PaymentGatewayMode; hasWebhookSecret: boolean } | null;
}): StripeKeysTyped {
  const key = input.secretKey?.trim() || null;
  let mode: PaymentGatewayMode;
  let keyId: string;
  if (key) {
    if (/^pk_/.test(key)) return { ok: false, error: "That's Stripe's publishable key (pk_…). Deskzo needs the secret key — sk_test_… or sk_live_… — from Developers › API keys." };
    if (/^whsec_/.test(key)) return { ok: false, error: "That's the webhook's signing secret. Put it in the box below, and the secret key (sk_test_… or sk_live_…) here." };
    const found = stripeKeyMode(key);
    if (!found) return { ok: false, error: "A Stripe secret key starts sk_test_ or sk_live_ (rk_ for a restricted key). Copy it whole from Developers › API keys." };
    mode = found;
    keyId = stripeKeyHint(key);
  } else if (input.saved) {
    mode = input.saved.mode;
    keyId = input.saved.keyId;
  } else {
    return { ok: false, error: "Enter Stripe's secret key." };
  }
  const hook = input.webhookSecret?.trim() || null;
  if (hook && !/^whsec_\S{16,}$/.test(hook)) return { ok: false, error: "The webhook's signing secret starts whsec_. Copy it whole from the webhook's page in Stripe." };
  if (!hook && !input.saved?.hasWebhookSecret) {
    return { ok: false, error: "Enter the webhook's signing secret (whsec_…). Add the webhook in Stripe first — the address and events are shown here." };
  }
  return { ok: true, mode, keyId };
}

// ─── Calls ─────────────────────────────────────────────────────────────────────────────────────

/** How many of a currency's smallest unit make one: 100 cents, 1 yen. Stripe takes every amount in it. */
const unitOf = (currency: string) => 10 ** getCurrency(currency).decimals;

async function call<T>(
  k: GatewayKeys,
  method: "GET" | "POST",
  path: string,
  params: Record<string, unknown> | null,
  opts: { fetcher?: Fetcher; idempotencyKey?: string } = {},
): Promise<T> {
  const encoded = params ? formEncode(params) : "";
  const url = method === "GET" && encoded ? `${API}${path}?${encoded}` : `${API}${path}`;
  let res: Response;
  try {
    res = await (opts.fetcher ?? fetcherNow())(url, {
      method,
      headers: {
        Authorization: `Bearer ${k.secret}`,
        "Stripe-Version": STRIPE_VERSION,
        Accept: "application/json",
        ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        // A create sent twice — a timeout, a retry — makes one, not two.
        ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
      },
      body: method === "POST" ? encoded : undefined,
      signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
    });
  } catch (err) {
    throw new GatewayError(`Stripe could not be reached: ${err instanceof Error ? err.message : String(err)}`);
  }
  const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) {
    const said = json?.error?.message;
    throw new GatewayError(said ? `Stripe: ${said}` : `Stripe answered ${res.status}.`, res.status);
  }
  return json as T;
}

type StripePrice = { id: string };
type StripePaymentLink = { id: string; url?: string; active?: boolean; currency?: string | null; metadata?: Record<string, string> | null };
type StripeCharge = { payment_method_details?: { type?: string } | null };
type StripeSession = {
  id: string;
  status?: string;
  payment_status?: string;
  amount_total?: number | null;
  currency?: string | null;
  created?: number;
  payment_intent?: string | { id: string; latest_charge?: string | StripeCharge | null } | null;
};

/** Stripe's payment method words, as the payment's method here. */
function stripeMethod(type: string | undefined): PaymentMethod {
  if (type === "card" || type === "link" || type === "apple_pay" || type === "google_pay") return "CARD";
  if (type === "upi") return "UPI";
  if (type && /bank|debit|transfer|ach|sepa|bacs|becs|netbanking|customer_balance/.test(type)) return "BANK_TRANSFER";
  return "OTHER";
}

/** The sessions on a link that are paid: complete, and Stripe says the money came. */
const paidOf = (sessions: StripeSession[]) => sessions.filter((s) => s.status === "complete" && s.payment_status === "paid");

/**
 * The completed checkouts on a link, each with its payment's charge where Stripe will give it (for how it was paid).
 * Asked plainly if the fuller answer is refused — the method is a nicety; the payment is the point.
 */
async function completedSessions(k: GatewayKeys, linkId: string, fetcher?: Fetcher): Promise<StripeSession[]> {
  const params = { payment_link: linkId, status: "complete", limit: 100 };
  try {
    return (await call<{ data?: StripeSession[] }>(k, "GET", "/checkout/sessions", { ...params, expand: ["data.payment_intent.latest_charge"] }, { fetcher })).data ?? [];
  } catch (err) {
    if (!(err instanceof GatewayError) || err.status !== 400) throw err;
    return (await call<{ data?: StripeSession[] }>(k, "GET", "/checkout/sessions", params, { fetcher })).data ?? [];
  }
}

/** Past the day it was made to lapse (its `deskzo_expires`, seconds): a Payment Link has no lapse of its own. */
const lapsed = (body: StripePaymentLink, nowMs: number) => {
  const at = Number(body.metadata?.deskzo_expires ?? NaN);
  return Number.isFinite(at) && at * 1000 <= nowMs;
};

/** The link switched off and any checkout still open on it expired; then its completed checkouts, read again. */
async function closeLink(k: GatewayKeys, id: string, fetcher?: Fetcher): Promise<StripeSession[]> {
  await call(k, "POST", `/payment_links/${encodeURIComponent(id)}`, { active: false }, { fetcher });
  const open = await call<{ data?: StripeSession[] }>(k, "GET", "/checkout/sessions", { payment_link: id, status: "open", limit: 100 }, { fetcher }).catch(() => ({ data: [] }));
  for (const session of open.data ?? []) {
    await call(k, "POST", `/checkout/sessions/${encodeURIComponent(session.id)}/expire`, null, { fetcher }).catch(() => undefined);
  }
  return completedSessions(k, id, fetcher);
}

function linkOf(body: StripePaymentLink, sessions: StripeSession[], expected: string, expired = false): GatewayLink {
  const paid = paidOf(sessions);
  const linkCurrency = typeof body.currency === "string" && body.currency ? body.currency.toUpperCase() : null;
  // The currency paid in is the checkout's; the link's where nothing is paid yet.
  const paidCurrency = paid.find((s) => s.currency)?.currency?.toUpperCase() ?? null;
  const currency = paidCurrency ?? linkCurrency;
  const unit = unitOf(currency ?? expected);
  const asked = Number(body.metadata?.deskzo_amount ?? NaN);
  const payments = paid.map((s) => {
    const intent = s.payment_intent;
    const charge = intent && typeof intent === "object" && intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
    return {
      id: (typeof intent === "string" ? intent : intent?.id) ?? s.id,
      amount: (s.amount_total ?? 0) / unit,
      method: stripeMethod(charge?.payment_method_details?.type),
      at: s.created ? new Date(s.created * 1000) : new Date(),
    };
  });
  const amountPaid = Math.round(payments.reduce((sum, p) => sum + p.amount, 0) * unit) / unit;
  return {
    providerLinkId: body.id,
    url: body.url ?? "",
    status: amountPaid > 0 ? "PAID" : expired ? "EXPIRED" : body.active === false ? "CANCELLED" : "ACTIVE",
    amount: Number.isFinite(asked) ? asked / unit : amountPaid,
    amountPaid,
    currency,
    payments,
  };
}

/** The gateway's calls (create, fetch, cancel, check), as src/lib/collect/gateway-api.ts has each gateway's. */
export function stripeGateway(fetcher?: Fetcher) {
  return {
    async create(k: GatewayKeys, r: LinkRequest): Promise<GatewayLink> {
      const unit = unitOf(r.currency);
      // Cents for dollars, paise for rupees, whole yen for yen.
      const unitAmount = Math.round(r.amount * unit);
      const name = r.purpose.slice(0, 250);
      const price = await call<StripePrice>(
        k,
        "POST",
        "/prices",
        { currency: r.currency.toLowerCase(), unit_amount: unitAmount, product_data: { name, metadata: { deskzo_reference: r.reference } } },
        { fetcher, idempotencyKey: `deskzo-price-${r.reference}` },
      );
      // Stripe keeps 50 notes of 500 characters each, under names of 40 at most.
      const notes = Object.fromEntries(Object.entries(r.notes).slice(0, 40).map(([key, value]) => [key.slice(0, 40), value.slice(0, 500)]));
      const body = await call<StripePaymentLink>(
        k,
        "POST",
        "/payment_links",
        {
          line_items: [{ price: price.id, quantity: 1 }],
          // One payment, and it closes: a customer can't pay the same link twice.
          restrictions: { completed_sessions: { limit: 1 } },
          inactive_message: "This pay-now link is closed: it has been paid, it lapsed, or a newer link replaced it. Ask for the latest one if anything is still owed.",
          // What it asks, in the smallest unit, and when it lapses — a Payment Link keeps neither of its own.
          metadata: { ...notes, deskzo_reference: r.reference, deskzo_amount: String(unitAmount), deskzo_expires: String(Math.floor(r.expiresAt.getTime() / 1000)) },
          payment_intent_data: { description: r.purpose.slice(0, 1000), metadata: { ...notes, deskzo_reference: r.reference } },
        },
        { fetcher, idempotencyKey: `deskzo-link-${r.reference}` },
      );
      return { ...linkOf(body, [], r.currency), amount: unitAmount / unit, currency: body.currency ? body.currency.toUpperCase() : r.currency };
    },

    /**
     * Where the link stands. `currency` is the one it was made in, for reading its amounts where Stripe's answer doesn't
     * name one. Unpaid past its 30 days, it is switched off here and read as lapsed — as Razorpay's and Cashfree's links
     * lapse at the gateway — so it can't be paid after the invoice moved on, and the sweep stops asking about it.
     */
    async fetch(k: GatewayKeys, id: string, currency = "INR", nowMs = Date.now()): Promise<GatewayLink> {
      const body = await call<StripePaymentLink>(k, "GET", `/payment_links/${encodeURIComponent(id)}`, null, { fetcher });
      const sessions = await completedSessions(k, id, fetcher);
      if (paidOf(sessions).length > 0 || body.active === false || !lapsed(body, nowMs)) return linkOf(body, sessions, currency);
      // A payment that landed as it was being closed is paid, not lapsed.
      return linkOf({ ...body, active: false }, await closeLink(k, id, fetcher), currency, true);
    },

    /**
     * Closed: the link switched off, so no new checkout starts on it, and any checkout already open expired, so none
     * finishes. Then read once more — a payment that landed in between refuses the close, and src/lib/collect/links.ts
     * `retireLink` asks again and records it, as it does when another gateway won't close a paid link.
     */
    async cancel(k: GatewayKeys, id: string): Promise<void> {
      if (paidOf(await closeLink(k, id, fetcher)).length > 0) throw new GatewayError("Stripe: the link was paid as it was being closed.", 409);
    },

    /** The key tried on a harmless read: the newest Payment Link, if any — which also says it may read them. */
    async check(k: GatewayKeys): Promise<void> {
      await call(k, "GET", "/payment_links", { limit: 1 }, { fetcher });
    },
  };
}
