"use strict";

const crypto = require("crypto");
const { apiUrl, throwFor } = require("./http");

/**
 * Deskzo's instant triggers, all made the same way: REST hooks (Deskzo's src/lib/api/hooks).
 *
 *   · Turning a Zap on subscribes: POST /api/v1/hooks with the event and Zapier's address for this Zap.
 *     Deskzo answers with the hook's id and its signing secret, which Zapier keeps for this Zap.
 *   · Each event is posted to that address the moment it happens, signed:
 *       X-Deskzo-Timestamp: <unix seconds>
 *       X-Deskzo-Signature: hex HMAC-SHA256 of "<timestamp>.<body>", with the hook's secret
 *     A post whose signature doesn't match is dropped.
 *   · Turning the Zap off unsubscribes: DELETE /api/v1/hooks/{id}. A hook already gone (revoked in
 *     Deskzo, or stopped after failing) is fine.
 *   · The editor's samples come from GET /api/v1/events?event=…, the latest of that kind, in the same
 *     shape and with the same ids as the posts.
 *
 * Each item is the record as Deskzo's API gives it (a lead as GET /leads/{ref} does), with:
 *   id           the event's own id (one lead moving stage twice is two events)
 *   record_id    the record's id
 *   event        like "lead.won"
 *   occurred_at  when it happened
 *   from, to     for a stage change or a win: where the lead was, and where it is now
 */

/** A post or a listed event, as a Zap step sees it: the record's fields at the top. */
function itemOf(occurrence) {
  const data = occurrence && occurrence.data && typeof occurrence.data === "object" ? occurrence.data : {};
  const item = { ...data, id: occurrence.id, record_id: data.id, event: occurrence.event, occurred_at: occurrence.occurred_at };
  if (occurrence.from) item.from = occurrence.from;
  if (occurrence.to) item.to = occurrence.to;
  return item;
}

/** A header from Zapier's raw request, whatever its case — Zapier hands them on as "Http-X-Deskzo-Signature". */
function headerOf(headers, name) {
  const want = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    const k = key.toLowerCase();
    if (k === want || k === `http-${want}`) return Array.isArray(value) ? value[0] : value;
  }
  return undefined;
}

/** Whether a post's signature is the one its hook's secret makes. */
function signatureMatches(secret, timestamp, body, given) {
  if (!secret || !timestamp || typeof body !== "string" || !given) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(given).trim().toLowerCase(), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Whether to trust a post. With the raw request in hand (a live post), its signature must match the
 * secret Deskzo gave when the Zap subscribed. Without one — Zapier's own tests and replays — there is
 * nothing to check.
 */
function trusted(bundle) {
  const raw = bundle.rawRequest;
  const secret = bundle.subscribeData && bundle.subscribeData.secret;
  if (!raw || typeof raw.content !== "string" || !raw.content || !secret) return true;
  return signatureMatches(secret, headerOf(raw.headers, "x-deskzo-timestamp"), raw.content, headerOf(raw.headers, "x-deskzo-signature"));
}

/** One instant trigger, for one Deskzo event. */
function hookTrigger({ key, event, noun, label, description, sample, outputFields }) {
  return {
    key,
    noun,
    display: { label, description },
    operation: {
      type: "hook",

      performSubscribe: async (z, bundle) => {
        const response = await z.request({ method: "POST", url: apiUrl(bundle, "/hooks"), body: { event, target_url: bundle.targetUrl } });
        // Kept by Zapier for this Zap: the id to unsubscribe with, and the secret to check posts with.
        return response.data.data;
      },

      performUnsubscribe: async (z, bundle) => {
        const id = bundle.subscribeData && bundle.subscribeData.id;
        if (!id) return { removed: false };
        const response = await z.request({ method: "DELETE", url: apiUrl(bundle, `/hooks/${encodeURIComponent(id)}`), skipThrowForStatus: true });
        // Already gone: revoked in Deskzo, or stopped after its posts kept failing.
        if (response.status === 404) return { id, removed: false };
        if (response.status >= 400) throwFor(response, z);
        return response.data.data;
      },

      perform: (z, bundle) => {
        if (!trusted(bundle)) {
          z.console.log(`Dropped a post to the ${event} trigger: its signature didn't match this Zap's secret.`);
          return [];
        }
        const body = bundle.cleanedRequest;
        const occurrences = Array.isArray(body) ? body : [body];
        return occurrences.filter((o) => o && o.id && o.event === event).map(itemOf);
      },

      performList: async (z, bundle) => {
        const response = await z.request({ url: apiUrl(bundle, "/events"), params: { event, limit: 3 } });
        return (response.data.data || []).map(itemOf);
      },

      sample,
      outputFields,
    },
  };
}

module.exports = { hookTrigger, itemOf, headerOf, signatureMatches, trusted };
