"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { sendDocumentWhatsApp, sendChaseWhatsApp, chaseWhatsAppPeople, type DocumentWhatsApp, type WhatsAppPerson } from "@/actions/whatsapp-uses";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/**
 * "WhatsApp" on a quote, proforma or invoice (owner, 28 Nov 2026 — src/lib/whatsapp-uses), where an admin switched it on
 * in Settings › WhatsApp messages: the PDF to one of the customer's contacts, or an invoice's pay-now link alone.
 */
export function DocumentWhatsAppButton({ id, data }: { id: string; data: DocumentWhatsApp }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        WhatsApp
      </Button>
      {open && (
        <PickPerson
          title="Send on WhatsApp"
          people={data.people}
          onClose={() => setOpen(false)}
          note={data.document && !data.document.on ? data.document.why : null}
          actions={[
            ...(data.document?.on ? [{ label: "Send the PDF", run: (contactId: string) => sendDocumentWhatsApp({ id, contactId }) }] : []),
            ...(data.payLink ? [{ label: "Send the pay-now link", run: (contactId: string) => sendDocumentWhatsApp({ id, contactId, payLink: true }) }] : []),
          ]}
        />
      )}
    </>
  );
}

/** Arjun's chaser beside a customer in "Who to chase today": what's overdue, to one of their contacts. */
export function ChaseWhatsAppButton({ companyId }: { companyId: string }) {
  const [people, setPeople] = useState<WhatsAppPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = () =>
    start(async () => {
      setError(null);
      const r = await chaseWhatsAppPeople(companyId);
      if (!r.ok) return setError(r.error);
      setPeople(r.data);
    });
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={load} disabled={pending}>
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        WhatsApp
      </Button>
      {error && <span className="text-xs text-danger">{error}</span>}
      {people && (
        <PickPerson
          title="Chase on WhatsApp"
          people={people}
          onClose={() => setPeople(null)}
          note={null}
          actions={[{ label: "Send what's overdue", run: (contactId: string) => sendChaseWhatsApp({ companyId, contactId }) }]}
        />
      )}
    </>
  );
}

type Run = (contactId: string) => Promise<{ ok: true; data: { to: string } } | { ok: false; error: string }>;

function PickPerson({ title, people, onClose, note, actions }: { title: string; people: WhatsAppPerson[]; onClose: () => void; note: string | null; actions: { label: string; run: Run }[] }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(people[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = (run: Run) =>
    start(async () => {
      setError(null);
      const r = await run(chosen);
      if (!r.ok) return setError(r.error);
      setSent(r.data.to);
      router.refresh();
    });
  return (
    <Dialog open onClose={onClose} title={title}>
      <div className="space-y-3 text-sm">
        {sent ? (
          <p className="text-success">Sent to {sent} on WhatsApp. It shows as delivered and read once WhatsApp says so.</p>
        ) : people.length === 0 ? (
          <p className="text-muted">None of the customer&apos;s contacts you can see has a phone number WhatsApp can use. Add one to a contact first.</p>
        ) : (
          <>
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-muted">To</legend>
              {people.map((p) => (
                <label key={p.id} className="flex items-center gap-2">
                  <input type="radio" name="wa-person" checked={chosen === p.id} onChange={() => setChosen(p.id)} />
                  <span className="text-text">{p.name}</span>
                  <span className="text-xs text-subtle">
                    ending {p.phoneEnds}
                    {p.primary ? " · primary" : ""}
                  </span>
                </label>
              ))}
            </fieldset>
            {note && <p className="text-xs text-warning">{note}</p>}
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex flex-wrap gap-2">
              {actions.map((a, i) => (
                <Button key={a.label} type="button" size="sm" variant={i === 0 ? "primary" : "secondary"} disabled={pending || !chosen} onClick={() => go(a.run)}>
                  {pending ? "Sending…" : a.label}
                </Button>
              ))}
            </div>
            <p className="text-xs text-subtle">Goes from the company&apos;s WhatsApp number as the template approved in Settings › WhatsApp messages.</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
