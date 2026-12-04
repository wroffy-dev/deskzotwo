import { NextResponse } from "next/server";
import { readBytesWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { readPushBody } from "@/lib/housing/api";
import { connectionForPush, receivePushed } from "@/lib/housing/server";

/**
 * Housing.com's push (owner, 4 Dec 2026 — src/lib/housing). Each enquiry is sent here as it reaches the company's
 * Housing.com account, once Housing.com's team has pointed the account at the address Settings › Housing.com shows:
 * this workspace's own host, with the connection's secret in the path.
 *
 * Housing.com doesn't publish the push's method or format, so both GET and POST are taken. The enquiry is read from
 * JSON, a form or the query string, whichever it sends. The secret address is all a sender has.
 *   · 200 for anything we've kept, already have, or will never be able to use.
 *   · 500 only when something here broke, so it may come again.
 *   · 404 for an address that isn't one, or is turned off.
 * Switched off in Settings › Integrations: 200, nothing kept.
 */

const MAX_BODY = 256_000;

async function receive(request: Request, token: string, withBody: boolean) {
  try {
    if (!(await connectionForPush(token))) return NextResponse.json({ ok: false }, { status: 404 });
    if (!(await moduleAvailableForTenant("leads"))) return NextResponse.json({ ok: true, ignored: "leads are off" });
    if (!(await integrationSwitchedOn("housing"))) return NextResponse.json({ ok: true, ignored: "Housing.com is switched off" });

    let raw = "";
    if (withBody) {
      const bytes = await readBytesWithin(request, MAX_BODY);
      if (bytes === null) return NextResponse.json({ ok: true, ignored: "too large" });
      raw = (request.headers.get("content-type") ?? "").includes("multipart/form-data") ? await multipartAsForm(request, bytes) : bytes.toString("utf8");
    }
    const enquiries = readPushBody(raw, new URL(request.url).searchParams);
    if (!enquiries.length) return NextResponse.json({ ok: true, ignored: "no enquiry in it" });
    const done = await receivePushed(enquiries);
    return NextResponse.json({ ok: true, brought: done.brought, already: done.seen });
  } catch (err) {
    if (notMigratedYet(err)) return NextResponse.json({ ok: false }, { status: 404 });
    console.error("housing push failed", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** A multipart form's text fields, as a url-encoded form. Its files, if any, aren't read. */
async function multipartAsForm(request: Request, bytes: Buffer): Promise<string> {
  try {
    const form = await new Response(new Uint8Array(bytes), { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
    const out = new URLSearchParams();
    for (const [k, v] of form) if (typeof v === "string") out.append(k, v);
    return out.toString();
  } catch {
    return "";
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return receive(request, (await params).token, true);
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return receive(request, (await params).token, false);
}
