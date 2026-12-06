import { NextResponse } from "next/server";
import { clientIpFrom } from "@/lib/client-ip";
import { readBytesWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { findLiveSite } from "@/lib/sites/live-site";
import { receiveSiteEnquiry } from "@/lib/sites/enquiries";
import { ENQUIRY_MAX_BODY, ENQUIRY_MIN_FILL_MS, enquiryErrors, readEnquiryBody } from "@/lib/sites/enquiry-form";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * A published website's enquiry form posts here (owner, 6 Dec 2026 — Website › Enquiries, src/lib/sites/enquiries.ts),
 * at /enquiry.json on the site's own host: the one POST a site's host takes (src/proxy.ts).
 *
 * Only for a form that is on the published site: the page it says, a visible enquiry form section with that id. Sent
 * from another site (its Origin isn't this one), it's refused. The trap field filled, or the form sent within moments
 * of being shown, is answered as if kept and nothing is kept — a script learns nothing from the answer.
 *
 *   · 200 `{ ok: true }` — kept (or already kept, or a script's, dropped);
 *   · 400 `{ ok: false, errors }` — the fields need fixing, in words for the visitor;
 *   · 403, 404, 413, 415 — not from this site, no such form, too large, not JSON;
 *   · 429 — too many from this sender or to this website just now; 500 — something here broke.
 */

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const site = await findLiveSite((await params).slug);
    if (!site || site.kind !== "studio") return answer(404, { ok: false, error: "This website takes no enquiries." });
    const origin = request.headers.get("origin");
    if (origin && origin !== site.origin) return answer(403, { ok: false, error: "Send it from the website itself." });
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return answer(415, { ok: false, error: "Send the form as JSON." });

    const bytes = await readBytesWithin(request, ENQUIRY_MAX_BODY);
    if (bytes === null) return answer(413, { ok: false, error: "That's too long to send." });
    const body = readEnquiryBody(bytes.toString("utf8"));
    if (!body) return answer(400, { ok: false, error: "The form couldn't be read. Reload the page and try again." });

    const page = site.doc.pages.find((p) => p.slug === (body.page || "home"));
    const section = page?.sections.find((s) => s.id === body.section && s.type === "enquiryForm" && !s.hidden);
    if (!page || !section) return answer(404, { ok: false, error: "This form isn't on the website any more. Reload the page." });

    // A script's: answered as kept, and nothing is.
    if (body.trap || body.shownMs < ENQUIRY_MIN_FILL_MS) return answer(200, { ok: true });

    const fields = { name: body.name, phone: body.phone, email: body.email, message: section.props.askMessage === false ? "" : body.message };
    const errors = enquiryErrors(fields, { askMessage: section.props.askMessage !== false });
    if (Object.keys(errors).length) return answer(400, { ok: false, errors });

    const got = await runAsTenant(site.tenant, () =>
      receiveSiteEnquiry({ siteKey: site.key, siteLabel: `Website · ${site.doc.name}`, sectionId: section.id, page: page.slug === "home" ? "" : page.slug, fields, ip: clientIpFrom(request.headers) }),
    );
    return got.ok ? answer(200, { ok: true }) : answer(got.status, { ok: false, error: got.error });
  } catch (err) {
    if (notMigratedYet(err)) return answer(404, { ok: false, error: "This website takes no enquiries yet." });
    console.error("site enquiry route failed", err);
    return answer(500, { ok: false, error: "Something went wrong on our side. Please try again, or call us." });
  }
}
