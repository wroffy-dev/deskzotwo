import type { Metadata } from "next";
import { WhatsAppConnectWindow } from "@/components/site/whatsapp-connect-window";
import { metaAppForPage } from "@/lib/inbox/meta-app";
import { readConnectTicket } from "@/lib/inbox/connect-window";

/**
 * Meta's WhatsApp sign-up, on deskzo.com alone (owner, 27 Nov 2026 — src/lib/inbox/connect-window.ts): opened by
 * "Connect…" in a workspace's Settings › Customer inbox, with a ticket naming that workspace. Nothing of any
 * workspace is read here; what Meta hands back goes to the workspace's page, whose server does the rest.
 */
export const metadata: Metadata = { title: "Connect WhatsApp", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function WhatsAppConnectPage({ searchParams }: PageProps<"/platform-site/whatsapp/connect">) {
  const t = (await searchParams).t;
  const ticket = await readConnectTicket(typeof t === "string" ? t : null);
  const app = ticket ? await metaAppForPage() : null;
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      {!ticket ? (
        <div className="space-y-2 text-center">
          <h1 className="text-lg font-semibold text-text">This link has run out</h1>
          <p className="text-sm text-muted">Close this window and press “Connect…” again in your workspace’s Settings › Customer inbox.</p>
        </div>
      ) : !app ? (
        <div className="space-y-2 text-center">
          <h1 className="text-lg font-semibold text-text">Not available yet</h1>
          <p className="text-sm text-muted">Deskzo’s connection with Meta isn’t set up. Close this window; nothing was changed.</p>
        </div>
      ) : (
        <WhatsAppConnectWindow app={app} origin={ticket.origin} nonce={ticket.nonce} workspace={new URL(ticket.origin).host} />
      )}
    </main>
  );
}
