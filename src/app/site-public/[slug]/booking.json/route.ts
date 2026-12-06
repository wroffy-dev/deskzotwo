import { NextResponse } from "next/server";
import { clientIpFrom } from "@/lib/client-ip";
import { readBytesWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { findLiveSite } from "@/lib/sites/live-site";
import { placeSiteBooking } from "@/lib/sites/site-orders";
import { BOOKING_MAX_BODY, ORDER_MIN_FILL_MS, readBookingBody } from "@/lib/sites/order-form";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * A published website's booking journey posts here (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders.ts), at
 * /booking.json on the site's own host (src/proxy.ts): an appointment request, for the business to confirm in
 * Website › Bookings.
 *
 * Only while Website › Settings has the site take appointment requests, and only for a booking section that is on the
 * published page it names. Answers as /order.json does: 200 `{ ok: true, reference }`, 400 with the fields to fix, 409
 * when the treatment, the person or the time can't be had any more, 403/404/413/415/429/500 otherwise.
 */

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

const decoy = () => `A-${Math.floor(1000 + Math.random() * 9000)}`;

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const site = await findLiveSite((await params).slug);
    if (!site || site.kind !== "studio" || site.offline || !site.takes.bookings) return answer(404, { ok: false, message: "This website doesn't take appointment requests online yet. Call us to book." });
    const origin = request.headers.get("origin");
    if (origin && origin !== site.origin) return answer(403, { ok: false, message: "Send it from the website itself." });
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return answer(415, { ok: false, message: "Send the request as JSON." });

    const bytes = await readBytesWithin(request, BOOKING_MAX_BODY);
    if (bytes === null) return answer(413, { ok: false, message: "That request is too large to send." });
    const body = readBookingBody(bytes.toString("utf8"));
    if (!body) return answer(400, { ok: false, message: "The request couldn't be read. Reload the page and try again." });

    const page = site.doc.pages.find((p) => p.slug === (body.page || "home"));
    const section = page?.sections.find((s) => s.id === body.section && s.type === "bookingFlow" && !s.hidden);
    if (!page || !section) return answer(404, { ok: false, message: "This booking page has changed. Reload it and try again." });

    if (body.trap || body.shownMs < ORDER_MIN_FILL_MS) return answer(200, { ok: true, reference: decoy() });

    const got = await runAsTenant(site.tenant, () => placeSiteBooking({ site: { key: site.key, name: site.doc.name }, data: site.data, body: { ...body, page: page.slug === "home" ? "" : page.slug }, ip: clientIpFrom(request.headers) }));
    if (got.ok) return answer(200, { ok: true, reference: got.reference });
    return answer(got.status, { ok: false, message: got.message, ...(got.errors ? { errors: got.errors } : {}), ...(got.stale ? { stale: true } : {}) });
  } catch (err) {
    if (notMigratedYet(err)) return answer(404, { ok: false, message: "This website doesn't take appointment requests online yet. Call us to book." });
    console.error("site booking route failed", err);
    return answer(500, { ok: false, message: "Something went wrong on our side. Please try again, or call us." });
  }
}
