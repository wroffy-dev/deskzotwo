/**
 * The page for a host that reaches no workspace — a mistyped address, a workspace that was closed,
 * or the platform's own hosts before they have anything to show. Plain HTML from the proxy: there is
 * no workspace whose database or branding could render anything else.
 */
import { platformDomain } from "@/lib/tenancy/host";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escape(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;background:#f6f7f9;color:#1f2328}
main{max-width:30rem;padding:2rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#57606a;margin:0}
@media (prefers-color-scheme:dark){body{background:#0d1117;color:#e6edf3}p{color:#9198a1}}</style></head>
<body><main><h1>${escape(title)}</h1><p>${body}</p></main></body></html>`;
}

export function noWorkspacePage(host: string | null): string {
  const where = host ? escape(host) : "this address";
  return page(
    "No such workspace",
    `Nothing answers at <strong>${where}</strong>. Check the address — each workspace has its own, like <em>yourcompany</em>.${escape(platformDomain())}.`,
  );
}

/** A workspace that exists but is not being served: being set up, held, mid-migration or closed. */
export function unavailableWorkspacePage(name: string): string {
  return page("Unavailable right now", `<strong>${escape(name)}</strong> can't be opened at the moment. If you look after this workspace, contact support.`);
}

/** Its database is being moved to another server (src/lib/platform/workspace-move.ts): the page looks again by itself. */
export function movingWorkspacePage(): string {
  return page("Moving to another server", "This workspace is being moved. Nothing is lost, and it opens again here by itself in a few minutes.").replace("<title>", `<meta http-equiv="refresh" content="20"><title>`);
}

/** Held for billing: nothing is lost, and its owner can settle it from the billing page. */
export function billingHeldPage(name: string): string {
  return page(
    "Held until the subscription is paid",
    `<strong>${escape(name)}</strong> is held — its trial has ended or a payment is overdue. Nothing has been deleted. The workspace owner can <a href="/settings/billing">settle it here</a>, and everything opens again at once.`,
  );
}
