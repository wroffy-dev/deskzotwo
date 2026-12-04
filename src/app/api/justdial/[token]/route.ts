import { readTextWithin } from "@/lib/http/body";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { justdialFields } from "@/lib/justdial/api";
import { connectionForJustdial, receiveJustdial } from "@/lib/justdial/server";

/**
 * JustDial's calls (owner, 4 Dec 2026 — src/lib/justdial): each enquiry on the company's listing, the moment it's made,
 * by GET with the enquiry in the query string — or a form or JSON POST, should JustDial send it that way. Given to
 * JustDial's account manager from Settings › JustDial — this workspace's own host, the connection's secret in the path.
 *
 * JustDial signs nothing, so the secret address is all a sender has. Plain text back, as JustDial's own clients answer:
 * RECEIVED (200) for anything kept, already here, or never usable; 500 only when something here broke, so it can come
 * again; 404 for an address that isn't one. Switched off in Settings › Integrations, or Leads not in the plan: 200,
 * nothing kept — JustDial has nothing to read back, so an enquiry made while it's off isn't brought in.
 */

const MAX_BODY = 64_000;
const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

async function take(request: Request, token: string): Promise<Response> {
  try {
    if (!(await connectionForJustdial(token))) return text("Not found", 404);
    if (!(await moduleAvailableForTenant("leads"))) return text("RECEIVED");
    if (!(await integrationSwitchedOn("justdial"))) return text("RECEIVED");
    const body = request.method === "POST" ? ((await readTextWithin(request, MAX_BODY)) ?? "") : "";
    const fields = justdialFields(new URL(request.url).searchParams, body, request.headers.get("content-type") ?? "");
    const done = await receiveJustdial(fields);
    return text(done.kind === "no-id" ? "NO LEADID" : "RECEIVED");
  } catch (err) {
    if (notMigratedYet(err)) return text("Not found", 404);
    console.error("justdial enquiry failed", err);
    return text("ERROR", 500);
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return take(request, (await params).token);
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return take(request, (await params).token);
}
