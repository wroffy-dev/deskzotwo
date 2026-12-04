import type { LeadPayload } from "@/lib/lead-capture/intake";
import { emailOf, phoneOf } from "@/lib/indiamart/api";

/**
 * What JustDial sends (owner, 4 Dec 2026 — "JustDial"). JustDial publishes no API: its account manager sets the
 * company's listing to call an address the company gives them, once per enquiry, by GET with the enquiry in the query
 * string. It signs nothing. The fields, as integrators' guides and the sheet JustDial hands its clients name them:
 *
 *   leadid      JustDial's id for the enquiry — what makes one sent twice one lead
 *   leadtype    how they found the listing: by the company's name ("company") or its category ("category")
 *   prefix      Mr, Ms, Dr…
 *   name        the enquirer
 *   mobile      their mobile          phone     their landline         email   their email
 *   category    what they looked for — the listing's category
 *   city, area  where they looked     pincode   that area's PIN
 *   dncmobile   1 when the mobile is on the national Do Not Call registry; dncphone the same for the landline
 *   date, time  when they asked
 *   company     the listing's own company — the business they asked, not theirs (JustDial's "client" is its advertiser)
 *   brancharea, branchpin   the listing's branch      parentid   the listing's contract with JustDial
 *
 * None of that is a published contract, so everything is read defensively: any case, any of GET, a form or JSON, and an
 * enquiry with no leadid is no enquiry. Pure.
 */

export type JustdialFields = Record<string, string>;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);

/** The fields of one enquiry, from the query string and whatever body came with it, every name in lower case. */
export function justdialFields(query: URLSearchParams, body: string, contentType: string): JustdialFields {
  const out: JustdialFields = {};
  const put = (k: string, v: unknown) => {
    const value = str(v, 2000);
    if (value) out[k.toLowerCase().replace(/[^a-z0-9]/g, "")] = value;
  };
  for (const [k, v] of query) put(k, v);
  const raw = body.trim();
  if (!raw) return out;
  if (contentType.includes("json") || raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      const one = Array.isArray(parsed) ? parsed[0] : parsed;
      if (one && typeof one === "object") for (const [k, v] of Object.entries(one as Record<string, unknown>)) put(k, v);
    } catch {
      // Not JSON after all: what the query string had is all there is.
    }
    return out;
  }
  if (contentType.includes("x-www-form-urlencoded") || /^[^=&\s]+=/.test(raw)) for (const [k, v] of new URLSearchParams(raw)) put(k, v);
  return out;
}

/** JustDial's id for the enquiry, or null — then it isn't one. */
export function justdialLeadId(f: JustdialFields): string | null {
  const id = str(f.leadid ?? f.id, 100);
  return /^[A-Za-z0-9._:-]{1,100}$/.test(id) ? id : null;
}

const flagged = (v: string | undefined) => /^(1|y|yes|true)$/i.test(v ?? "");

/** How they found the listing, in words. */
export function foundBy(leadtype: string | undefined): string | null {
  const t = (leadtype ?? "").toLowerCase();
  if (!t) return null;
  if (t.includes("company")) return "searched for your company by name";
  if (t.includes("categ")) return "searched the category";
  return `lead type "${str(leadtype, 40)}"`;
}

const NO_NAME = "JustDial enquirer";

/** The enquiry as the lead capture's intake takes it (src/lib/lead-capture/intake.ts), marked JustDial. */
export function leadPayloadOfJustdial(f: JustdialFields): LeadPayload {
  const name = [str(f.prefix, 10), str(f.name, 110)].filter(Boolean).join(" ").slice(0, 120) || NO_NAME;
  const mobile = phoneOf(f.mobile);
  const landline = phoneOf(f.phone);
  const phone = mobile || landline;
  const category = str(f.category, 200);
  const area = str(f.area, 80);
  const city = str(f.city, 80);
  const pincode = str(f.pincode, 12);
  const listing = [str(f.company, 160), [str(f.brancharea, 80), str(f.branchpin, 12)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const lines = [
    `Enquiry on JustDial (${justdialLeadId(f) ?? "no id"})${foundBy(f.leadtype) ? ` — they ${foundBy(f.leadtype)}` : ""}.`,
    category ? `Looking for: ${category}` : "",
    area || city ? `Where they looked: ${[area, city].filter(Boolean).join(", ")}` : "",
    mobile && landline && landline !== mobile ? `Landline: ${landline}` : "",
    flagged(f.dncmobile) && mobile ? "Their mobile is on the Do Not Call registry (JustDial says so) — call about this enquiry, but don't market to it." : "",
    flagged(f.dncphone) && landline ? "Their landline is on the Do Not Call registry (JustDial says so)." : "",
    f.date || f.time ? `Asked on: ${[str(f.date, 20), str(f.time, 20)].filter(Boolean).join(" ")}` : "",
    listing ? `Through your listing: ${listing}${str(f.parentid, 60) ? ` (JustDial contract ${str(f.parentid, 60)})` : ""}` : "",
  ].filter(Boolean);
  return {
    name,
    email: emailOf(f.email),
    phone: phone.slice(0, 20),
    company: "",
    city,
    pincode: /^\d{6}$/.test(pincode) ? pincode : "",
    country: "India",
    product_interest: category,
    message: lines.join("\n").slice(0, 5000),
    source: "JUSTDIAL",
  } as LeadPayload;
}
