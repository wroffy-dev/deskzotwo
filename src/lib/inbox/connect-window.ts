import { randomBytes } from "node:crypto";
import { openForPlatform, sealForPlatform } from "@/lib/platform/kek";
import { PLATFORM_DOMAIN } from "@/lib/tenancy/host";
import { tenantForHost } from "@/lib/tenancy/registry";

/**
 * Meta's WhatsApp sign-up runs on deskzo.com only (owner, 27 Nov 2026 — "why putting tenant name here"): Meta lets
 * its JavaScript SDK open the sign-up only from domains on the app's allow list, and a list of every workspace's
 * address would name Deskzo's customers in Meta and need a change for each new one. So "Connect…" in a workspace
 * opens a small window on deskzo.com (src/app/platform-site/whatsapp/connect), which runs the sign-up and hands what
 * Meta gave back to the workspace's page by postMessage; the workspace's server makes the number
 * (src/lib/inbox/meta-app.ts connectBusinessApp), as before.
 *
 * The window is told where to hand it by a ticket the workspace's server seals: the workspace's own address, a
 * nonce its page waits for, and a time it runs out. deskzo.com opens it, checks the address is a live workspace's,
 * and posts to that address alone — so nobody can point the window at a page of their own.
 */

export { CONNECT_MESSAGE } from "@/lib/inbox/connect-shared";
/** How long a ticket lasts: enough to find the phone and scan the code. */
export const CONNECT_TICKET_MS = 20 * 60_000;

export type ConnectTicket = { origin: string; nonce: string; exp: number };

/** deskzo.com's address as the workspace's page reaches it: the same protocol, and the same port in development. */
export function siteOriginFor(workspaceOrigin: string): string {
  const u = new URL(workspaceOrigin);
  return `${u.protocol}//${PLATFORM_DOMAIN}${u.port ? `:${u.port}` : ""}`;
}

/** The window's address for this workspace, and the nonce its page should wait for. */
export function connectWindow(workspaceOrigin: string, now = Date.now()): { url: string; nonce: string; siteOrigin: string } {
  const origin = new URL(workspaceOrigin).origin;
  const nonce = randomBytes(16).toString("base64url");
  const ticket = sealForPlatform("whatsapp-connect", JSON.stringify({ origin, nonce, exp: now + CONNECT_TICKET_MS } satisfies ConnectTicket));
  const siteOrigin = siteOriginFor(origin);
  return { url: `${siteOrigin}/whatsapp/connect?t=${encodeURIComponent(ticket)}`, nonce, siteOrigin };
}

/** A ticket opened: sealed here, not run out, and naming a workspace that's live. Null for anything else. */
export async function readConnectTicket(ticket: string | null | undefined, now = Date.now()): Promise<ConnectTicket | null> {
  if (!ticket || ticket.length > 2000) return null;
  let read: ConnectTicket;
  try {
    read = JSON.parse(openForPlatform("whatsapp-connect", ticket)) as ConnectTicket;
  } catch {
    return null;
  }
  if (typeof read?.origin !== "string" || typeof read.nonce !== "string" || typeof read.exp !== "number" || read.exp < now) return null;
  let host: string;
  try {
    host = new URL(read.origin).host;
  } catch {
    return null;
  }
  const tenant = await (testTenantForHost ?? tenantForHost)(host).catch(() => null);
  return tenant && tenant.status === "ACTIVE" ? read : null;
}

let testTenantForHost: ((host: string) => Promise<{ status: string } | null>) | null = null;
/** For the checks: which hosts are live workspaces. Null puts the registry back. */
export function setTestConnectTenants(lookup: ((host: string) => Promise<{ status: string } | null>) | null) {
  testTenantForHost = lookup;
}
