import { NextResponse } from "next/server";
import { readTextWithin } from "@/lib/http/body";
import { receiveTwilioStatus } from "@/lib/twilio/server";

/**
 * Twilio's status callback (owner, 4 Dec 2026 — src/lib/twilio): each status of an SMS sent through the company's
 * Twilio account — queued, sent, delivered, undelivered, failed — posted here as a form, signed in X-Twilio-Signature
 * with the account's Auth Token. Unsigned or wrongly signed, it's refused (403) and nothing is kept; signed, it's kept on
 * the message and its line on the mail log, unless Twilio is switched off in Settings › Integrations.
 */

export const dynamic = "force-dynamic";

/** A status is a few hundred bytes; anything far bigger isn't one. */
const MAX_BODY = 32_000;

export async function POST(request: Request) {
  const raw = await readTextWithin(request, MAX_BODY);
  if (raw === null) return NextResponse.json({ ok: false, error: "Too large." }, { status: 413 });
  const answer = await receiveTwilioStatus({
    signature: request.headers.get("x-twilio-signature"),
    fields: [...new URLSearchParams(raw).entries()],
    requestUrl: request.url,
  });
  return NextResponse.json(answer.body, { status: answer.status });
}
