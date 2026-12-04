"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, KeyRound } from "lucide-react";
import { connectMsg91, disconnectMsg91, previewSmsTemplate, saveSmsUseAction, type SmsSettingsView } from "@/actions/msg91";
import type { Msg91TemplateDetail } from "@/lib/msg91/api";
import { SMS_USES, smsTemplateProblem, type SmsUseDefinition } from "@/lib/msg91/uses";
import { APPOINTMENT_HOURS, appointmentHours } from "@/lib/whatsapp-uses/catalogue";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";

/**
 * Settings › SMS messages (owner, 4 Dec 2026 — src/lib/msg91): the company's MSG91 account, and the reminders that go by
 * SMS beside their email — renewals, payments, appointments — each switched on by an admin with the DLT-approved MSG91
 * template it goes as.
 */
export function SmsSettings({ view: first }: { view: SmsSettingsView }) {
  const [view, setView] = useState(first);
  return (
    <div className="space-y-4">
      {!view.switchedOn && (
        <p className="rounded-base border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning">
          MSG91 is switched off for this company, so no SMS goes. An admin can switch it back on in{" "}
          <Link href="/settings/integrations" className="underline">
            Settings › Integrations
          </Link>
          .
        </p>
      )}
      <AccountCard view={view} />
      <Card>
        <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
          <BellRing className="h-4 w-4 text-brand" aria-hidden="true" />
          Reminders by SMS
        </CardHeader>
        <CardContent className="divide-y divide-line p-0">
          {!view.setup.connected && <p className="px-5 py-3 text-xs text-muted">Connect MSG91 above to choose the templates these go as.</p>}
          {view.templatesError && <p className="px-5 py-3 text-xs text-danger">MSG91&apos;s templates couldn&apos;t be read: {view.templatesError}</p>}
          {view.templates?.length === 0 && (
            <p className="px-5 py-3 text-xs text-muted">Your MSG91 account has no SMS templates yet. Add them in MSG91 under SMS › Templates, with the DLT template ID each was approved with.</p>
          )}
          {SMS_USES.map((u) => (
            <UseRow key={u.key} use={u} view={view} onSaved={setView} />
          ))}
        </CardContent>
      </Card>
      <p className="text-xs text-subtle">
        Each SMS goes on the customer&apos;s mail log, as sent or failed with why. In India an SMS goes only as a template registered on DLT under your sender ID, and
        MSG91 charges for each one.
      </p>
    </div>
  );
}

function AccountCard({ view }: { view: SmsSettingsView }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { setup } = view;

  const connect = () =>
    start(async () => {
      setError(null);
      setMessage(null);
      const result = await connectMsg91(key);
      if (!result.ok) return setError(result.error);
      setKey("");
      setMessage(`Connected — MSG91 lists ${result.data.templates} template${result.data.templates === 1 ? "" : "s"}.`);
      router.refresh();
    });
  const disconnect = async () => {
    const sure = await confirmAction({
      title: "Disconnect MSG91?",
      message: "No SMS goes until a key is added again. What each reminder is set to stays, and the SMS already sent stay on the mail log.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!sure) return;
    start(async () => {
      setError(null);
      const result = await disconnectMsg91();
      if (!result.ok) return setError(result.error);
      setMessage(null);
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
        <KeyRound className="h-4 w-4 text-brand" aria-hidden="true" />
        Your MSG91 account
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {setup.connected ? (
          <>
            <p className="text-text">
              Connected
              {setup.connectedAt ? ` since ${new Date(setup.connectedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : ""}.
            </p>
            {setup.error && <p className="text-xs text-danger">The last time MSG91 was asked: {setup.error}</p>}
            <Button type="button" size="sm" variant="secondary" onClick={disconnect} disabled={pending}>
              Disconnect
            </Button>
          </>
        ) : (
          <>
            <p className="text-muted">
              In MSG91, open the menu under your name and choose <span className="font-medium text-text">Authkey</span>. Copy the key — or make one for Deskzo — and paste it
              here. Deskzo checks it with MSG91 and keeps it encrypted.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="password"
                autoComplete="off"
                aria-label="MSG91 auth key"
                placeholder="MSG91 auth key"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className="max-w-sm"
              />
              <Button type="button" size="sm" onClick={connect} disabled={pending || !view.switchedOn}>
                {pending ? "Checking…" : "Connect MSG91"}
              </Button>
            </div>
          </>
        )}
        {message && <p className="text-xs text-success">{message}</p>}
        {error && <p className="text-xs text-danger">{error}</p>}
      </CardContent>
    </Card>
  );
}

function UseRow({ use, view, onSaved }: { use: SmsUseDefinition; view: SmsSettingsView; onSaved: (v: SmsSettingsView) => void }) {
  const saved = view.uses.find((u) => u.key === use.key)!;
  const [enabled, setEnabled] = useState(saved.enabled);
  const [templateId, setTemplateId] = useState(saved.templateId ?? "");
  const [hours, setHours] = useState<number[]>(appointmentHours(saved.options));
  const [preview, setPreview] = useState<Msg91TemplateDetail | null>(
    saved.templateId && saved.text
      ? { id: saved.templateId, name: saved.templateName ?? saved.templateId, text: saved.text, variables: saved.variables, senderId: saved.senderId, dltTemplateId: saved.dltTemplateId, approved: true }
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const listed = view.templates ?? [];
  const unlisted = templateId && !listed.some((t) => t.id === templateId);
  const shown = preview && preview.id === templateId ? preview : null;
  // The same template chosen again after its words changed on MSG91: saving reads them in.
  const reworded = !!shown && !!saved.text && shown.id === saved.templateId && shown.text !== saved.text;
  const changed = enabled !== saved.enabled || templateId !== (saved.templateId ?? "") || reworded || (use.key === "remind.appointment" && hours.join() !== appointmentHours(saved.options).join());
  const problem = shown ? smsTemplateProblem(use, shown) : null;

  const choose = (id: string) => {
    setTemplateId(id);
    setError(null);
    setDone(false);
    if (!id) return setPreview(null);
    start(async () => {
      const result = await previewSmsTemplate(id);
      if (!result.ok) {
        setPreview(null);
        return setError(result.error);
      }
      setPreview(result.data);
    });
  };

  const save = () =>
    start(async () => {
      setError(null);
      setDone(false);
      const result = await saveSmsUseAction({ key: use.key, enabled, templateId: templateId || null, hours });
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
        <span className="text-xs text-subtle">Goes by itself</span>
      </div>
      <p className="text-muted">{use.description}</p>
      <div className="flex flex-wrap items-center gap-2">
        {view.templates ? (
          <Select aria-label={`MSG91 template for ${use.label.toLowerCase()}`} value={templateId} onChange={(e) => choose(e.target.value)} className="max-w-xs" disabled={pending}>
            <option value="">Choose an MSG91 template…</option>
            {unlisted && <option value={templateId}>{saved.templateName ?? templateId} (not listed by MSG91 now)</option>}
            {listed.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-xs text-subtle">{saved.templateName ? `Template: ${saved.templateName}` : "No template chosen."}</span>
        )}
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
      {shown && !problem && (
        <div className="space-y-1 rounded-base bg-surface-sunken px-3 py-2 text-xs text-muted">
          <p className="whitespace-pre-line text-text">{shown.text}</p>
          {shown.variables.length > 0 && (
            <p>
              {shown.variables.map((v, i) => (
                <span key={v} className="mr-3 inline-block">
                  <code>##{v}##</code> ← {use.values[i]}
                </span>
              ))}
            </p>
          )}
          <p className="text-subtle">
            {shown.senderId ? `From ${shown.senderId}` : "Sender ID as set on MSG91"}
            {shown.dltTemplateId ? ` · DLT template ${shown.dltTemplateId}` : ""}
          </p>
        </div>
      )}
      <details className="text-xs text-subtle">
        <summary className="cursor-pointer">What fills the variables</summary>
        <ul className="mt-1 space-y-0.5 pl-4">
          {use.values.map((v, i) => (
            <li key={v}>
              {i + 1}. {v}
            </li>
          ))}
        </ul>
        <p className="mt-1">
          A template&apos;s <code>##variables##</code> are filled in the order they first appear in it, with these values in this order — it may use the first few. For
          example: <span className="italic">{use.sample}</span>
        </p>
      </details>
      {error && <p className="text-xs text-danger">{error}</p>}
    </section>
  );
}
