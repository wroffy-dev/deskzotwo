"use client";

import type { PlaceResult } from "@/lib/sites/order-form";

/**
 * Sends an order or an appointment request from a published website to its own host (src/lib/sites/order-form.ts),
 * and reads the answer. `shownAt` is when the form was shown: how long the visitor took is sent with it, as the
 * enquiry form does, so a form filled faster than a person could is answered as a decoy. Never throws: a network
 * failure or an answer it can't read comes back as a message for the visitor.
 */
export async function placeOnSite(path: string, body: Record<string, unknown>, shownAt: number): Promise<PlaceResult> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, shownMs: Date.now() - shownAt }),
      credentials: "same-origin",
      cache: "no-store",
    });
    const json: unknown = await res.json().catch(() => null);
    if (json && typeof json === "object" && "ok" in json) {
      const r = json as Record<string, unknown>;
      if (r.ok === true && typeof r.reference === "string")
        return {
          ok: true,
          reference: r.reference,
          ...(typeof r.payUrl === "string" ? { payUrl: r.payUrl } : {}),
        };
      if (r.ok === false)
        return {
          ok: false,
          message: typeof r.message === "string" ? r.message : "That couldn't be sent. Please try again.",
          ...(r.errors && typeof r.errors === "object" ? { errors: r.errors as Record<string, string> } : {}),
          ...(r.stale === true ? { stale: true } : {}),
          // The prices changed: what each line costs now, for the bag to take.
          ...(Array.isArray(r.units) && r.units.every((u) => Number.isSafeInteger(u) && (u as number) >= 0) ? { units: r.units as number[] } : {}),
        };
    }
    return {
      ok: false,
      message: res.status === 429 ? "Too many orders have been sent from here just now. Please try again in a little while." : "Something went wrong on our side. Please try again, or call us.",
    };
  } catch {
    return {
      ok: false,
      message: "We couldn't reach the website. Check your connection and try again.",
    };
  }
}

/** The page's address as a site's form sends it: "" for the home page. */
export const pageAddress = (slug: string) => (slug === "home" ? "" : slug);
