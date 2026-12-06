import { NextResponse } from "next/server";
import { clientIpFrom } from "@/lib/client-ip";
import { readBytesWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { findLiveSite } from "@/lib/sites/live-site";
import { placeSiteOrder } from "@/lib/sites/site-orders";
import { ORDER_MAX_BODY, ORDER_MIN_FILL_MS, readOrderBody } from "@/lib/sites/order-form";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * A published website's checkout and pickup order post here (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders.ts),
 * at /order.json on the site's own host (src/proxy.ts).
 *
 * Only while Website › Settings has the site take orders, and only for a checkout or pickup section that is on the
 * published page it names. From another site (its Origin isn't this one) it's refused. The trap field filled, or sent
 * within moments of the page being shown, is answered with a reference and nothing is kept — a script learns nothing.
 *
 *   · 200 `{ ok: true, reference, payUrl? }` — placed (or placed already, with this checkout's key);
 *   · 400 `{ ok: false, message, errors? }` — the details need fixing, in words for the visitor;
 *   · 409 `{ ok: false, message, stale: true, units? }` — prices, stock, times or payment changed since the page was
 *     drawn: nothing placed;
 *   · 403, 404, 413, 415 — not from this site, no orders here, too large, not JSON;
 *   · 429 — too many from this sender or to this website just now; 500 — something here broke.
 */

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/** What a script is told: a reference like a real one, and nothing kept. */
const decoy = () => `W-${Math.floor(1000 + Math.random() * 9000)}`;

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const site = await findLiveSite((await params).slug);
    if (!site || site.kind !== "studio" || site.offline || !site.takes.orders) return answer(404, { ok: false, message: "This website doesn't take orders online yet. Call us to order." });
    const origin = request.headers.get("origin");
    if (origin && origin !== site.origin) return answer(403, { ok: false, message: "Send it from the website itself." });
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return answer(415, { ok: false, message: "Send the order as JSON." });

    const bytes = await readBytesWithin(request, ORDER_MAX_BODY);
    if (bytes === null) return answer(413, { ok: false, message: "That order is too large to send." });
    const body = readOrderBody(bytes.toString("utf8"));
    if (!body) return answer(400, { ok: false, message: "The order couldn't be read. Reload the page and try again." });

    const page = site.doc.pages.find((p) => p.slug === (body.page || "home"));
    const kind = body.kind === "delivery" ? "checkout" : "pickupOrder";
    const section = page?.sections.find((s) => s.id === body.section && s.type === kind && !s.hidden);
    if (!page || !section) return answer(404, { ok: false, message: "This order page has changed. Reload it and try again." });

    if (body.trap || body.shownMs < ORDER_MIN_FILL_MS) return answer(200, { ok: true, reference: decoy() });

    const got = await runAsTenant(site.tenant, () =>
      placeSiteOrder({ site: { key: site.key, name: site.doc.name }, data: site.data, takes: site.takes, body: { ...body, page: page.slug === "home" ? "" : page.slug }, ip: clientIpFrom(request.headers) }),
    );
    if (got.ok) return answer(200, { ok: true, reference: got.reference, ...(got.payUrl ? { payUrl: got.payUrl } : {}) });
    return answer(got.status, { ok: false, message: got.message, ...(got.errors ? { errors: got.errors } : {}), ...(got.stale ? { stale: true } : {}), ...(got.units ? { units: got.units } : {}) });
  } catch (err) {
    if (notMigratedYet(err)) return answer(404, { ok: false, message: "This website doesn't take orders online yet. Call us to order." });
    console.error("site order route failed", err);
    return answer(500, { ok: false, message: "Something went wrong on our side. Please try again, or call us." });
  }
}
