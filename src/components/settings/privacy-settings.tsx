"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { retryPrivacyNotices, savePrivacySettings, sendNoticeToExisting } from "@/actions/privacy";
import type { PrivacyView } from "@/lib/privacy/notice";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { ActionNotice } from "@/components/ui/action-notice";
import { confirmAction } from "@/components/ui/confirm";

/**
 * Settings › Privacy's form (src/lib/privacy/notice.ts): the grievance officer, the notice in the workspace's words — a new
 * version when they change — and its sending to existing contacts, with how that stands.
 */
export function PrivacySettingsForm({ view }: { view: PrivacyView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({ grievanceName: view.grievanceName, grievanceEmail: view.grievanceEmail, subject: view.subject, body: view.body });
  const [notice, setNotice] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const n = (v: number) => v.toLocaleString("en-IN");

  const save = () =>
    start(async () => {
      setNotice(null);
      const r = await savePrivacySettings(form);
      if (!r.ok) return setNotice({ tone: "error", message: r.error });
      setNotice({ tone: "success", message: r.data.newVersion ? `Saved as version ${r.data.version} of the notice.` : "Saved." });
      router.refresh();
    });

  const sendAll = () =>
    start(async () => {
      if (!(await confirmAction({ title: `Send the notice to ${n(view.owed)} contacts?`, message: "It goes from your transactional mail route over the next few minutes, each with a link to stop marketing. Nobody gets the same version twice.", confirmLabel: "Send it" }))) return;
      setNotice(null);
      const r = await sendNoticeToExisting();
      if (!r.ok) return setNotice({ tone: "error", message: r.error });
      setNotice({ tone: "success", message: `${n(r.data.owed)} notices are on their way.` });
      router.refresh();
    });

  const retry = () =>
    start(async () => {
      const r = await retryPrivacyNotices();
      if (!r.ok) return setNotice({ tone: "error", message: r.error });
      setNotice({ tone: "success", message: `${n(r.data.again)} will be tried again.` });
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <Card className="space-y-3 px-4 py-4">
        <div className="text-sm font-semibold text-text">Who answers privacy concerns</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pv-name">Grievance officer</Label>
            <Input id="pv-name" value={form.grievanceName} onChange={set("grievanceName")} placeholder="Priya Sharma, Data Protection Officer" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pv-email">Their email</Label>
            <Input id="pv-email" type="email" value={form.grievanceEmail} onChange={set("grievanceEmail")} placeholder="privacy@yourcompany.com" />
          </div>
        </div>
      </Card>

      <Card className="space-y-3 px-4 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-sm font-semibold text-text">Your privacy notice</div>
          <div className="text-xs text-muted">{view.version ? `Version ${view.version} — changing the words saves a new version` : "Not saved yet — the words below are a starting point"}</div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pv-subject">Subject</Label>
          <Input id="pv-subject" value={form.subject} onChange={set("subject")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pv-body">Words</Label>
          <Textarea id="pv-body" rows={10} value={form.body} onChange={set("body")} />
          <p className="text-xs text-subtle">
            {"{company}"}, {"{grievanceName}"} and {"{grievanceEmail}"} are filled in. Each email ends with the person&apos;s own link to stop marketing or choose what they hear about.
          </p>
        </div>
        <div className="flex justify-end">
          <Button type="button" size="sm" disabled={pending} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </Card>

      <Card className="space-y-2 px-4 py-4 text-sm">
        <div className="font-semibold text-text">Send it to existing contacts</div>
        <p className="text-muted">
          People you already deal with and have no opt-in for: once told, you may keep emailing them until they stop it. Contacts without an address, who have
          left their company, who already stopped your emails, or who are a reseller&apos;s customers aren&apos;t sent it.
        </p>
        {view.version ? (
          <>
            <p className="text-text">
              Version {view.version}: {n(view.sent)} sent{view.waiting ? `, ${n(view.waiting)} on their way` : ""}
              {view.skipped ? `, ${n(view.skipped)} passed over` : ""}
              {view.failed ? `, ${n(view.failed)} failed` : ""}. {view.owed ? `${n(view.owed)} contacts haven't had it.` : "Every contact it can go to has it."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="secondary" disabled={pending || view.owed === 0} onClick={sendAll}>
                Send to {n(view.owed)} existing contacts
              </Button>
              {view.failed > 0 && (
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={retry}>
                  Try the {n(view.failed)} failed again
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="text-subtle">Save the notice first.</p>
        )}
      </Card>

      {notice && <ActionNotice tone={notice.tone}>{notice.message}</ActionNotice>}
    </div>
  );
}
