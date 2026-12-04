import { startAuthorization } from "@/lib/mcp/oauth";
import { notHere, oauthError, oauthOrigin } from "@/lib/mcp/oauth-http";

/**
 * Where an app sends the person to connect (RFC 6749 §4.1.1). The request is kept and the person goes to
 * /oauth/consent/<id>: an ordinary page, so the sign-in in front of it — which keeps only the path — brings them
 * back to it.
 */

export const dynamic = "force-dynamic";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function refusedPage(message: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Can't connect</title><style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#1f2937}h1{font-size:1.25rem}p{line-height:1.5;color:#4b5563}</style></head><body><h1>This app can't connect</h1><p>${escape(message)}</p></body></html>`;
  return new Response(html, { status: 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}

export async function GET(req: Request) {
  const origin = await oauthOrigin();
  if (!origin) return notHere();
  try {
    const outcome = await startAuthorization(new URL(req.url).searchParams, origin, `${origin}/api/mcp`);
    if (outcome.kind === "refused") return refusedPage(outcome.message);
    const to = outcome.kind === "back" ? outcome.url : `${origin}/oauth/consent/${outcome.requestId}`;
    return new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store" } });
  } catch (err) {
    return oauthError(err);
  }
}
