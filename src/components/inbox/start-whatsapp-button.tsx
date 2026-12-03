"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { startWhatsAppChat, whatsappStartOptions } from "@/actions/inbox-start";
import type { StartOptions } from "@/lib/inbox/start-chat";
import { blanksIn, fillTemplate } from "@/lib/inbox/start-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";

/**
 * "Start WhatsApp chat" on a lead or contact (src/lib/inbox/start-chat.ts): only drawn where the page found it switched on
 * and the person's to use. What it offers is asked when it opens; sending opens the chat in the Inbox.
 */
export function StartWhatsAppButton({ leadId, contactId, name, size = "icon", className }: { leadId?: string; contactId?: string; name: string; size?: "icon" | "sm" | "tile"; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<StartOptions | null>(null);
  const [channelId, setChannelId] = useState("");
  const [template, setTemplate] = useState("");
  const [values, setValues] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = options?.templates.find((t) => t.name === template) ?? null;

  function pick(name: string, opts: StartOptions | null = options) {
    setTemplate(name);
    const t = opts?.templates.find((x) => x.name === name);
    setValues(Array.from({ length: t ? blanksIn(t.body) : 0 }, () => ""));
  }

  function openDialog() {
    setOpen(true);
    setError(null);
    setOptions(null);
    start(async () => {
      const out = await whatsappStartOptions({ leadId, contactId });
      if (!out.ok) {
        setError(out.error);
        return;
      }
      if (out.data.open) {
        setOpen(false);
        router.push(`/inbox?c=${out.data.open.ref}`);
        return;
      }
      setOptions(out.data);
      setChannelId(out.data.channels[0]?.id ?? "");
      pick(out.data.templates[0]?.name ?? "", out.data);
    });
  }

  function send() {
    setError(null);
    start(async () => {
      const out = await startWhatsAppChat({ leadId, contactId, channelId, template, values });
      if (!out.ok) {
        setError(out.error);
        return;
      }
      setOpen(false);
      router.push(`/inbox?c=${out.data.ref}`);
    });
  }

  const label = `Start a WhatsApp chat with ${name}`;
  return (
    <>
      <Button type="button" variant="ghost" size={size === "tile" ? "md" : size} className={className} title={label} aria-label={label} onClick={openDialog}>
        <MessageCircle aria-hidden="true" className="h-4 w-4 text-success" />
        {size === "sm" && <span className="ml-1">WhatsApp chat</span>}
        {size === "tile" && "WhatsApp"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Start WhatsApp chat">
        <div className="space-y-3 text-sm">
          {!options && !error && <p className="text-muted">Getting it ready…</p>}
          {options && (
            <>
              <p className="text-muted">
                To <span className="text-text">{options.to.name}</span> · {options.to.phone}
              </p>
              <div className="space-y-1">
                <Label htmlFor="wa-start-from">From</Label>
                <Select id="wa-start-from" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                  {options.channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-start-template">Message — WhatsApp starts chats with an approved template</Label>
                <Select id="wa-start-template" value={template} onChange={(e) => pick(e.target.value)}>
                  {options.templates.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </div>
              {values.map((v, i) => (
                <div key={i} className="space-y-1">
                  <Label htmlFor={`wa-start-blank-${i}`}>Blank {i + 1}</Label>
                  <Input id={`wa-start-blank-${i}`} maxLength={500} value={v} onChange={(e) => setValues((vs) => vs.map((x, j) => (j === i ? e.target.value : x)))} />
                </div>
              ))}
              {chosen && (
                <div className="rounded-md bg-surface-sunken p-3">
                  <p className="whitespace-pre-line rounded-md bg-success-bg px-3 py-2 text-text">{fillTemplate(chosen.body, values)}</p>
                </div>
              )}
              <p className="text-xs text-subtle">
                Once they reply, write freely for 24 hours.
                {options.left !== null ? ` You can start ${options.left} more today.` : ""}
              </p>
            </>
          )}
          {error && (
            <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            {options && (
              <Button type="button" disabled={pending || !channelId || !template || values.some((v) => !v.trim()) || options.left === 0} onClick={send}>
                {pending ? "Sending…" : "Send and open in Inbox"}
              </Button>
            )}
          </div>
        </div>
      </Dialog>
    </>
  );
}
