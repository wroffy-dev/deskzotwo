"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { FileText, BellRing, UsersRound } from "lucide-react";
import { saveWhatsAppUse, type WhatsAppUsesView } from "@/actions/whatsapp-uses";
import { APPOINTMENT_HOURS, appointmentHours, templateProblem, USES, type UseDefinition } from "@/lib/whatsapp-uses/catalogue";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * Settings › WhatsApp messages (owner, 28 Nov 2026 — src/lib/whatsapp-uses): what the workspace uses WhatsApp for besides
 * the inbox, each switched on or off by an admin with the Meta-approved template it goes as. Documents and the pay-now
 * link are buttons people press; renewal, payment and appointment reminders go by themselves.
 *
 * And a consumer business's customer messages (Phase 0 D — bookings, deposits, orders, points, memberships, fees), each
 * listed once the module that sends it is installed: the view carries only the uses this workspace has.
 */
export function WhatsAppUsesSettings({ view: first }: { view: WhatsAppUsesView }) {
  const [view, setView] = useState(first);
  const group = (g: UseDefinition["group"]) => USES.filter((u) => u.group === g && view.uses.some((s) => s.key === u.key));
  const customer = group("customers");
  return (
    <div className="space-y-4">
      {!view.ready && (
        <p className="rounded-base border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning">
          WhatsApp isn&apos;t set up for this workspace yet, so nothing here can go. Connect a number in{" "}
          <Link href="/settings/inbox" className="underline">
            Settings › Customer inbox
          </Link>{" "}
          first.
        </p>
      )}
      {view.templates.length === 0 && view.ready && (
        <p className="rounded-base border border-line px-3 py-2 text-sm text-muted">
          No approved templates yet. WhatsApp lets a business write first only with a template Meta approved — write them, or sync the ones made in WhatsApp Manager, in{" "}
          <Link href="/settings/inbox" className="text-brand hover:underline">
            Settings › Customer inbox
          </Link>
          .
        </p>
      )}
      <Card>
        <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
          <FileText className="h-4 w-4 text-brand" aria-hidden="true" />
          Documents — sent from their page
        </CardHeader>
        <CardContent className="divide-y divide-line p-0">
          {!view.inboxNumber && (
            <p className="px-5 py-3 text-xs text-warning">A PDF goes on WhatsApp only from a number in the Customer inbox — connect one there before switching documents on.</p>
          )}
          {group("documents").map((u) => (
            <UseRow key={u.key} use={u} view={view} onSaved={setView} />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
          <BellRing className="h-4 w-4 text-brand" aria-hidden="true" />
          Reminders
        </CardHeader>
        <CardContent className="divide-y divide-line p-0">
          {group("reminders").map((u) => (
            <UseRow key={u.key} use={u} view={view} onSaved={setView} />
          ))}
        </CardContent>
      </Card>
      {customer.length > 0 && (
        <Card>
          <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
            <UsersRound className="h-4 w-4 text-brand" aria-hidden="true" />
            Customer messages
          </CardHeader>
          <CardContent className="divide-y divide-line p-0">
            <p className="px-5 py-3 text-xs text-muted">
              Sent by the modules they belong to, only to customers who agreed to WhatsApp. Each goes as a template Meta approved in the Utility category.
            </p>
            {customer.map((u) => (
              <UseRow key={u.key} use={u} view={view} onSaved={setView} />
            ))}
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-subtle">
        Each message goes on the customer&apos;s mail log — and the document&apos;s, for a document — where it shows when WhatsApp says it was delivered and read. Meta charges for each
        conversation a business starts.
      </p>
    </div>
  );
}

function UseRow({ use, view, onSaved }: { use: UseDefinition; view: WhatsAppUsesView; onSaved: (v: WhatsAppUsesView) => void }) {
  const saved = view.uses.find((u) => u.key === use.key)!;
  const [enabled, setEnabled] = useState(saved.enabled);
  const [template, setTemplate] = useState(saved.templateName ?? "");
  const [hours, setHours] = useState<number[]>(appointmentHours(saved.options));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const chosen = view.templates.find((t) => t.name === template) ?? null;
  const problem = template && chosen ? templateProblem(use, chosen) : null;
  // A name typed in Settings › Payment collection before, not in the approved list here.
  const unlisted = template && !chosen;
  const changed = enabled !== saved.enabled || template !== (saved.templateName ?? "") || (use.key === "remind.appointment" && hours.join() !== appointmentHours(saved.options).join());

  const save = () =>
    start(async () => {
      setError(null);
      setDone(false);
      const result = await saveWhatsAppUse({ key: use.key, enabled, templateName: template || null, hours });
      if (!result.ok) return setError(result.error);
      onSaved(result.data);
      setDone(true);
    });

  return (
    <section className="space-y-2 px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-medium text-text">
          <input type="checkbox" className="h-4 w-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {use.label}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-normal ${saved.enabled ? "bg-success-bg text-success" : "bg-surface-sunken text-muted"}`}>{saved.enabled ? "On" : "Off"}</span>
        </label>
        <span className="text-xs text-subtle">{use.automatic ? "Goes by itself" : "A button people press"}</span>
      </div>
      <p className="text-muted">{use.description}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label={`Template for ${use.label.toLowerCase()}`} value={template} onChange={(e) => setTemplate(e.target.value)} className="max-w-xs">
          <option value="">Choose an approved template…</option>
          {unlisted && <option value={template}>{template} (not in the approved list)</option>}
          {view.templates.map((t) => (
            <option key={t.name} value={t.name}>
              {t.name}
              {t.headerFormat === "DOCUMENT" ? " · with a document" : ""}
            </option>
          ))}
        </Select>
        <Button type="button" size="sm" onClick={save} disabled={pending || !changed}>
          Save
        </Button>
        {done && !changed && <span className="text-xs text-success">Saved.</span>}
      </div>
      {use.key === "remind.appointment" && (
        <div className="flex flex-wrap items-center gap-3 text-muted">
          <span>Before the meeting:</span>
          {APPOINTMENT_HOURS.map((h) => (
            <label key={h} className="flex items-center gap-1">
              <input type="checkbox" checked={hours.includes(h)} onChange={(e) => setHours((was) => (e.target.checked ? [...was, h] : was.filter((x) => x !== h)).sort((a, b) => b - a))} />
              {h >= 24 ? `${h / 24} day${h > 24 ? "s" : ""}` : `${h} hour${h > 1 ? "s" : ""}`}
            </label>
          ))}
        </div>
      )}
      {problem && <p className="text-xs text-danger">{problem}</p>}
      {chosen && !problem && <p className="whitespace-pre-line rounded-base bg-surface-sunken px-3 py-2 text-xs text-muted">{chosen.body}</p>}
      <details className="text-xs text-subtle">
        <summary className="cursor-pointer">
          What fills the blanks{use.document ? ", and the header" : ""}
        </summary>
        <ul className="mt-1 space-y-0.5 pl-4">
          {use.document && <li>Header: the PDF (the template needs a Document header)</li>}
          {use.values.map((v, i) => (
            <li key={v}>
              {`{{${i + 1}}}`} — {v}
            </li>
          ))}
        </ul>
        <p className="mt-1">
          A template may use the first few of these, in this order. For example: <span className="italic">{use.sample}</span>
        </p>
      </details>
      {error && <p className="text-xs text-danger">{error}</p>}
    </section>
  );
}
