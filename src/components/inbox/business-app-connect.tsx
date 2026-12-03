"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Smartphone } from "lucide-react";
import { businessAppConnectWindow, connectInboxBusinessApp } from "@/actions/inbox-admin";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { CONNECT_MESSAGE } from "@/lib/inbox/connect-shared";

/**
 * "Connect your WhatsApp Business app" (owner, 27 Nov 2026 — src/lib/inbox/meta-app.ts): a number already on the
 * WhatsApp Business app, which stays on the phone. Meta's sign-up runs in a small window on deskzo.com — the one domain
 * on Deskzo's Meta app (src/lib/inbox/connect-window.ts) — which hands back a one-time code and the number it connected;
 * with those, this workspace's server makes it a number in the inbox. Only a message from deskzo.com, carrying the
 * nonce this window was opened with, is taken. `available` is false until Deskzo's Meta app is set up in the console.
 */

type Waiting = { nonce: string; siteOrigin: string; popup: Window | null };

export function BusinessAppConnect({ available, people }: { available: boolean; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("WhatsApp");
  const [owner, setOwner] = useState("");
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const form = useRef({ name, owner });
  useEffect(() => {
    form.current = { name, owner };
  });

  useEffect(() => {
    if (!waiting) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== waiting.siteOrigin) return;
      const data = event.data as { type?: string; nonce?: string; cancelled?: boolean; code?: string; phoneNumberId?: string; wabaId?: string } | null;
      if (data?.type !== CONNECT_MESSAGE || data.nonce !== waiting.nonce) return;
      setWaiting(null);
      if (data.cancelled || !data.code || !data.phoneNumberId || !data.wabaId) {
        setError("The sign-up was closed before it finished. Nothing was connected.");
        return;
      }
      const { code, phoneNumberId, wabaId } = data;
      startTransition(async () => {
        const r = await connectInboxBusinessApp({ code, phoneNumberId, wabaId, name: form.current.name, ownerUserId: form.current.owner || null });
        if (!r.ok) return setError(r.error);
        setDone(`${r.data.displayPhone ?? "The number"} ${r.data.again ? "is connected again" : "is connected"}. Messages to it now come into the inbox, and replies sent from the app show here too.`);
        setOpen(false);
        router.refresh();
      });
    };
    window.addEventListener("message", onMessage);
    // The window closed without a word: stop waiting.
    const watch = window.setInterval(() => {
      if (waiting.popup?.closed) setWaiting((w) => (w === waiting ? null : w));
    }, 1000);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(watch);
    };
  }, [waiting, router]);

  function start() {
    setError(null);
    setDone(null);
    // Opened from the click itself, so no pop-up blocker stops it; its address follows once the server gives it.
    const popup = window.open("about:blank", "deskzo-whatsapp-connect", "width=560,height=720");
    startTransition(async () => {
      const r = await businessAppConnectWindow();
      if (!r.ok) {
        popup?.close();
        return setError(r.error);
      }
      if (!popup) return setError("The browser blocked the sign-up window. Allow pop-ups for this site and press Connect again.");
      popup.location.href = r.data.url;
      setWaiting({ nonce: r.data.nonce, siteOrigin: r.data.siteOrigin, popup });
    });
  }

  return (
    <div className="space-y-3 rounded-base border border-line p-3">
      <div className="flex items-start gap-3">
        <Smartphone aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-text">Already on the WhatsApp Business app?</p>
          <p className="mt-0.5 text-xs text-muted">
            Connect that number and keep using the app on your phone: customers&apos; messages come into the inbox too, and what you send from the phone shows here as
            yours. No Meta app or token to set up. Groups and calls stay on the phone, and somebody must open the app at least once every 14 days to keep it connected.
          </p>
        </div>
        {!open && available && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Connect…
          </Button>
        )}
      </div>
      {!available && <p className="text-xs text-subtle">Not available yet: Deskzo&apos;s connection with Meta isn&apos;t set up. Set a number up by hand below meanwhile.</p>}
      {open && available && (
        <div className="space-y-3 border-t border-line pt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ba-name">Name in the inbox</Label>
              <Input id="ba-name" className="mt-1" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="ba-owner">Whose number</Label>
              <Select id="ba-owner" className="mt-1" value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">Shared — the team answers it</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}&apos;s own
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted">
            A small Deskzo window opens, then Meta&apos;s. Have the phone ready with WhatsApp Business 2.24.17 or later: sign in to Facebook, choose the business, then scan
            the QR code from the app (Settings › Linked devices) and allow sharing your chats.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={!!waiting || pending || name.trim().length < 2} onClick={start}>
              {(waiting || pending) && <LoaderCircle aria-hidden="true" className="mr-1 h-3.5 w-3.5 animate-spin" />}
              {pending ? "Connecting…" : waiting ? "Finish in the Deskzo window…" : "Connect your WhatsApp Business app"}
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div aria-live="polite">
        {error && <p className="text-xs text-danger">{error}</p>}
        {done && <p className="text-xs text-success">{done}</p>}
      </div>
    </div>
  );
}
