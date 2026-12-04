import { NextResponse } from "next/server";
import { readBytesWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { readPushBody } from "@/lib/magicbricks/api";
import { connectionForPush, receivePushed } from "@/lib/magicbricks/server";

/**
 * MagicBricks' push (owner, 4 Dec 2026 — src/lib/magicbricks): each enquiry sent here as it reaches the company's
 * MagicBricks account, once MagicBricks' account manager has pointed the account at the address Settings › MagicBricks
 * shows — this workspace's own host, the connection's secret in the path.
 *
 * MagicBricks publishes neither its method nor its format, so both GET and POST are taken, and the enquiry is read from
 * JSON, XML, a form or the query string, whichever it sends. It signs nothing: the secret address is all a sender has.
 * 200 for anything we've kept, already have, or will never be able to use; 500 only when something here broke, so it
 * may come again; 404 for an address that isn't one (or is turned off). Switched off in Settings › Integrations: 200,
 * nothing kept.
 */

const MAX_BODY = 64_000;

async function receive(request: Request, token: string, withBody: boolean) {
  try {
    if (!(await connectionForPush(token))) return NextResponse.json({ ok: false }, { status: 404 });
    if (!(await moduleAvailableForTenant("leads"))) return NextResponse.json({ ok: true, ignored: "leads are off" });
    if (!(await integrationSwitchedOn("magicbricks"))) return NextResponse.json({ ok: true, ignored: "MagicBricks is switched off" });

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
    console.error("magicbricks push failed", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** A multipart form's text fields, as a url-encoded form — its files, if any, aren't read. */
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
