"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveWhatsAppStartSettings } from "@/actions/inbox-start";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { START_LIMITS, blanksIn, type StartSettings, type StartTemplate } from "@/lib/inbox/start-shared";
import type { ApprovedTemplate } from "@/lib/inbox/templates-shared";

/**
 * Settings › Customer inbox: whether the team may start WhatsApp chats from a lead or contact (src/lib/inbox/start-chat.ts),
 * from which numbers, how many a person a day, and with which of the templates Meta approved.
 */
export function WhatsAppStartSettings({ initial, approved = [] }: { initial: StartSettings; approved?: ApprovedTemplate[] }) {
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const setTemplate = (i: number, patch: Partial<StartTemplate>) => setS((v) => ({ ...v, templates: v.templates.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));

  function save(next: StartSettings = s) {
    setMessage(null);
    start(async () => {
      const out = await saveWhatsAppStartSettings(next);
      if (out.ok) {
        setS(out.data);
        setMessage({ ok: true, text: "Saved." });
      } else setMessage({ ok: false, text: out.error });
    });
  }

  return (
    <Card id="whatsapp-start">
      <CardHeader className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-text">Starting WhatsApp chats</p>
          <p className="mt-0.5 text-xs text-muted">
            Lets the team start a chat from a lead or contact with one of your approved templates. Meta charges for each chat a business starts.
          </p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm text-text">
          <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={s.enabled} onChange={(e) => setS((v) => ({ ...v, enabled: e.target.checked }))} />
          {s.enabled ? "On" : "Off"}
        </label>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted">From</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={s.fromTeam} onChange={(e) => setS((v) => ({ ...v, fromTeam: e.target.checked }))} />
            The team&apos;s shared numbers
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={s.fromOwn} onChange={(e) => setS((v) => ({ ...v, fromOwn: e.target.checked }))} />
            A rep&apos;s own number, by that rep
          </label>
        </fieldset>
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="wa-start-cap">Most a person may start in 24 hours</Label>
          <Input
            id="wa-start-cap"
            inputMode="numeric"
            placeholder="No limit"
            value={s.dailyCap ?? ""}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "");
              setS((x) => ({ ...x, dailyCap: v ? Number(v) : null }));
            }}
          />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">Templates the team may start with</p>
          <p className="text-xs text-subtle">
            Copy each from WhatsApp Manager once Meta has approved it: its name exactly, and its words with {"{{1}}"}, {"{{2}}"} where the blanks are.
          </p>
          {s.templates.map((t, i) => (
            <div key={i} className="space-y-2 rounded-md border border-line p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={`wa-t-name-${i}`}>Name in Meta</Label>
                  <Input id={`wa-t-name-${i}`} className="font-mono text-xs" placeholder="follow_up_enquiry" value={t.name} onChange={(e) => setTemplate(i, { name: e.target.value.trim().toLowerCase() })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`wa-t-label-${i}`}>What the team sees</Label>
                  <Input id={`wa-t-label-${i}`} placeholder="Follow-up after enquiry" maxLength={START_LIMITS.label} value={t.label} onChange={(e) => setTemplate(i, { label: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`wa-t-body-${i}`}>Its words</Label>
                <Textarea id={`wa-t-body-${i}`} rows={2} maxLength={START_LIMITS.body} placeholder="Hi {{1}}, thanks for your enquiry about {{2}}…" value={t.body} onChange={(e) => setTemplate(i, { body: e.target.value })} />
              </div>
              <div className="flex items-center justify-between text-xs text-subtle">
                <span>{blanksIn(t.body) === 0 ? "No blanks" : `${blanksIn(t.body)} blank${blanksIn(t.body) === 1 ? "" : "s"} to fill when sending`}</span>
                <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-danger" onClick={() => setS((v) => ({ ...v, templates: v.templates.filter((_, j) => j !== i) }))}>
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </div>
          ))}
          {s.templates.length < START_LIMITS.templates && (
            <div className="flex flex-wrap items-center gap-2">
              {/* The approved ones from WhatsApp templates above, so nothing is copied by hand (owner, 27 Nov 2026). */}
              {approved.some((a) => !s.templates.some((t) => t.name === a.name)) && (
                <Select
                  aria-label="Add an approved template"
                  className="w-auto"
                  value=""
                  onChange={(e) => {
                    const a = approved.find((x) => x.name === e.target.value);
                    if (a) setS((v) => ({ ...v, templates: [...v.templates, { name: a.name, label: a.name.replace(/_/g, " "), body: a.body }] }));
                  }}
                >
                  <option value="">Add an approved template…</option>
                  {approved
                    .filter((a) => !s.templates.some((t) => t.name === a.name) && (!a.headerFormat || a.headerFormat === "TEXT"))
                    .map((a) => (
                      <option key={a.name} value={a.name}>
                        {a.name}
                      </option>
                    ))}
                </Select>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={() => setS((v) => ({ ...v, templates: [...v.templates, { name: "", label: "", body: "" }] }))}>
                <Plus aria-hidden="true" className="h-4 w-4" /> {approved.length ? "Type one in" : "Add a template"}
              </Button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Button type="button" disabled={pending} onClick={() => save()}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {message && (
            <span role={message.ok ? "status" : "alert"} className={message.ok ? "text-xs text-success" : "text-xs text-danger"}>
              {message.text}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
