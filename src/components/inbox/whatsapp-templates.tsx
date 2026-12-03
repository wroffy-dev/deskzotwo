"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ExternalLink, Globe, Phone, Plus, RefreshCw, Reply, Trash2 } from "lucide-react";
import { deleteWhatsAppTemplate, saveTemplateAccount, sendTemplateToMeta, syncWhatsAppTemplates } from "@/actions/whatsapp-templates";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { blanksIn, fillTemplate } from "@/lib/inbox/start-shared";
import {
  CATEGORY_WORDS,
  COMMON_LANGUAGES,
  STATUS_WORDS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_LIMITS,
  type TemplateButton,
  type TemplateCategory,
  type TemplateView,
} from "@/lib/inbox/templates-shared";
import type { TemplateAccount } from "@/lib/inbox/templates";

/**
 * Settings › Customer inbox › WhatsApp templates (src/lib/inbox/templates.ts): the templates Meta has for the workspace's
 * WhatsApp Business accounts, a new one written and sent for approval, a rejected one fixed, and "Sync from Meta" for the
 * ones made in WhatsApp Manager. While any waits for Meta, the list asks again by itself when opened.
 */

type Draft = {
  id: string | null;
  wabaId: string;
  name: string;
  language: string;
  category: TemplateCategory;
  headerText: string;
  body: string;
  footer: string;
  buttons: TemplateButton[];
  examples: string[];
};

const WAITING = new Set(["PENDING", "IN_APPEAL", "PENDING_DELETION"]);
const CHANGEABLE = new Set(["REJECTED", "APPROVED", "PAUSED"]);

function tone(status: string): string {
  if (status === "APPROVED") return "bg-success-bg text-success";
  if (status === "REJECTED" || status === "DISABLED") return "bg-danger-bg text-danger";
  if (WAITING.has(status)) return "bg-warning-bg text-warning";
  return "bg-surface-sunken text-muted";
}

const blank = (wabaId: string): Draft => ({ id: null, wabaId, name: "", language: "en", category: "UTILITY", headerText: "", body: "", footer: "", buttons: [], examples: [] });

export function WhatsAppTemplates({ initial, accounts, ownAccount }: { initial: TemplateView[]; accounts: TemplateAccount[]; ownAccount: string | null }) {
  const [rows, setRows] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [account, setAccount] = useState(ownAccount ?? "");
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const asked = useRef(false);

  function sync(quiet = false) {
    if (!quiet) setMessage(null);
    start(async () => {
      const out = await syncWhatsAppTemplates();
      if (!out.ok) {
        if (!quiet) setMessage({ ok: false, text: out.error });
        return;
      }
      setRows(out.data.templates);
      if (!quiet) {
        const said = [out.data.added && `${out.data.added} new`, out.data.removed && `${out.data.removed} gone`].filter(Boolean).join(", ");
        setMessage(out.data.failed.length ? { ok: false, text: `Couldn't reach ${out.data.failed.join("; ")}` } : { ok: true, text: said ? `Synced: ${said}.` : "Up to date with Meta." });
      }
    });
  }

  // Meta's answer on a template comes by webhook to the workspace's own address only; ask again while any waits.
  useEffect(() => {
    if (asked.current || !accounts.length || !initial.some((r) => WAITING.has(r.status))) return;
    asked.current = true;
    sync(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function saveAccount() {
    setMessage(null);
    start(async () => {
      const out = await saveTemplateAccount(account);
      setMessage(out.ok ? { ok: true, text: "Saved. Reload to see its templates, or sync." } : { ok: false, text: out.error });
    });
  }

  async function remove(t: TemplateView) {
    const yes = await confirmAction({
      title: `Delete ${t.name}?`,
      message: `It's deleted at Meta too, in every language, and Meta won't take the name ${t.name} again for 30 days. Anything that sends it will stop working.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!yes) return;
    start(async () => {
      const out = await deleteWhatsAppTemplate(t.id);
      if (out.ok) {
        setRows((v) => v.filter((r) => !(r.wabaId === t.wabaId && r.name === t.name)));
        setMessage({ ok: true, text: `Deleted ${out.data.name}.` });
      } else setMessage({ ok: false, text: out.error });
    });
  }

  const edit = (t: TemplateView) =>
    setDraft({
      id: t.id,
      wabaId: t.wabaId,
      name: t.name,
      language: t.language,
      category: (TEMPLATE_CATEGORIES as readonly string[]).includes(t.category) ? (t.category as TemplateCategory) : "UTILITY",
      headerText: t.headerText ?? "",
      body: t.body,
      footer: t.footer ?? "",
      buttons: t.buttons,
      examples: t.examples,
    });

  return (
    <Card id="whatsapp-templates">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-text">WhatsApp templates</p>
          <p className="mt-0.5 text-xs text-muted">
            WhatsApp lets a business start a chat, or write after 24 hours, only with a template Meta approved. Write one here and send it for approval, usually minutes to a day.
          </p>
        </div>
        {accounts.length > 0 && (
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => sync()}>
              <RefreshCw aria-hidden="true" className="h-4 w-4" /> Sync from Meta
            </Button>
            <Button type="button" size="sm" disabled={pending} onClick={() => setDraft(blank(accounts[0]!.wabaId))}>
              <Plus aria-hidden="true" className="h-4 w-4" /> New template
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {accounts.length === 0 || !accounts.some((a) => a.source === "app") ? (
          <div className="space-y-1.5 rounded-md border border-line p-3">
            <Label htmlFor="wa-waba">WhatsApp Business account ID, for your own Meta app&apos;s token</Label>
            <p className="text-xs text-subtle">
              In WhatsApp Manager, the account&apos;s ID under its name. Not needed for a number connected from the WhatsApp Business app — it brings its account.
            </p>
            <div className="flex max-w-md gap-2">
              <Input id="wa-waba" inputMode="numeric" placeholder="102290129340398" value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))} />
              <Button type="button" variant="secondary" disabled={pending} onClick={saveAccount}>
                Save
              </Button>
            </div>
          </div>
        ) : null}

        {accounts.length > 0 && rows.length === 0 && <p className="text-xs text-subtle">No templates yet. Make one, or sync the ones you made in WhatsApp Manager.</p>}
        {rows.length > 0 && (
          <ul className="divide-y divide-line rounded-md border border-line">
            {rows.map((t) => (
              <li key={t.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-text">{t.name}</span>
                  <span className="text-xs text-subtle">
                    {t.language} · {t.category.toLowerCase()}
                    {t.headerFormat && t.headerFormat !== "TEXT" ? ` · ${t.headerFormat.toLowerCase()} header` : ""}
                  </span>
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${tone(t.status)}`}>{STATUS_WORDS[t.status] ?? t.status}</span>
                  {accounts.length > 1 && <span className="text-xs text-subtle">{accounts.find((a) => a.wabaId === t.wabaId)?.label ?? t.wabaId}</span>}
                  <span className="ml-auto flex gap-3 text-xs">
                    {CHANGEABLE.has(t.status) && t.headerFormat !== "IMAGE" && t.headerFormat !== "VIDEO" && t.headerFormat !== "DOCUMENT" && (
                      <button type="button" className="text-muted hover:text-text" onClick={() => edit(t)}>
                        {t.status === "REJECTED" ? "Fix and resend" : "Change"}
                      </button>
                    )}
                    <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-danger" disabled={pending} onClick={() => remove(t)}>
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Delete
                    </button>
                  </span>
                </div>
                <p className="line-clamp-2 whitespace-pre-line text-xs text-muted">{t.body}</p>
                {t.rejectedReason && <p className="text-xs text-danger">Meta said: {t.rejectedReason.replace(/_/g, " ").toLowerCase()}</p>}
              </li>
            ))}
          </ul>
        )}
        {message && (
          <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-xs text-success" : "text-xs text-danger"}>
            {message.text}
          </p>
        )}
      </CardContent>
      {draft && (
        <TemplateEditor
          draft={draft}
          accounts={accounts}
          onClose={() => setDraft(null)}
          onSent={(t) => {
            setRows((v) => [...v.filter((r) => r.id !== t.id), t].sort((a, b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language)));
            setDraft(null);
            setMessage({ ok: true, text: `Sent ${t.name} to Meta. It's waiting for approval.` });
          }}
        />
      )}
    </Card>
  );
}

function TemplateEditor({ draft, accounts, onClose, onSent }: { draft: Draft; accounts: TemplateAccount[]; onClose: () => void; onSent: (t: TemplateView) => void }) {
  const [d, setD] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((v) => ({ ...v, [key]: value }));
  const blanks = Math.min(blanksIn(d.body), TEMPLATE_LIMITS.blanks);
  const changing = d.id !== null;
  const setButton = (i: number, patch: Partial<TemplateButton>) => setD((v) => ({ ...v, buttons: v.buttons.map((b, j) => (j === i ? ({ ...b, ...patch } as TemplateButton) : b)) }));

  function send() {
    setError(null);
    start(async () => {
      const out = await sendTemplateToMeta({
        id: d.id,
        wabaId: d.wabaId,
        draft: { ...d, examples: d.examples.slice(0, blanks), headerText: d.headerText || null, footer: d.footer || null },
      });
      if (out.ok) onSent(out.data);
      else setError(out.error);
    });
  }

  const add = (b: TemplateButton) => setD((v) => ({ ...v, buttons: [...v.buttons, b] }));

  return (
    <Dialog open onClose={onClose} title={changing ? `Change ${d.name}` : "New WhatsApp template"} wide>
      <div className="grid gap-5 md:grid-cols-[1fr_260px]">
        <div className="space-y-3 text-sm">
          {!changing && accounts.length > 1 && (
            <div className="space-y-1">
              <Label htmlFor="wt-account">WhatsApp Business account</Label>
              <Select id="wt-account" value={d.wabaId} onChange={(e) => set("wabaId", e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.wabaId} value={a.wabaId}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="wt-name">Name</Label>
              <Input id="wt-name" className="font-mono text-xs" disabled={changing} placeholder="order_update" value={d.name} onChange={(e) => set("name", e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wt-language">Language</Label>
              <Select id="wt-language" disabled={changing} value={d.language} onChange={(e) => set("language", e.target.value)}>
                {!COMMON_LANGUAGES.some((l) => l.code === d.language) && <option value={d.language}>{d.language}</option>}
                {COMMON_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label} ({l.code})
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="wt-category">Category</Label>
            <Select id="wt-category" value={d.category} onChange={(e) => set("category", e.target.value as TemplateCategory)}>
              {TEMPLATE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_WORDS[c]}
                </option>
              ))}
            </Select>
            <p className="text-xs text-subtle">Meta charges marketing messages more, and may move a template to Marketing if it reads like one.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="wt-header">Header (optional)</Label>
            <Input id="wt-header" maxLength={TEMPLATE_LIMITS.header} placeholder="Your order has shipped" value={d.headerText} onChange={(e) => set("headerText", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wt-body">Message</Label>
            <Textarea id="wt-body" rows={5} maxLength={TEMPLATE_LIMITS.body} placeholder="Hi {{1}}, your order {{2}} is on its way. Reply here if anything's wrong." value={d.body} onChange={(e) => set("body", e.target.value)} />
            <div className="flex items-center justify-between text-xs text-subtle">
              <button type="button" className="text-muted hover:text-text" onClick={() => set("body", `${d.body}{{${blanks + 1}}}`)}>
                + Add a blank {`{{${blanks + 1}}}`}
              </button>
              <span>
                {d.body.length}/{TEMPLATE_LIMITS.body}
              </span>
            </div>
          </div>
          {blanks > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted">A sample for each blank — Meta reads the message with these</p>
              {Array.from({ length: blanks }, (_, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-10 shrink-0 font-mono text-xs text-subtle">{`{{${i + 1}}}`}</span>
                  <Input
                    aria-label={`Sample for {{${i + 1}}}`}
                    maxLength={TEMPLATE_LIMITS.example}
                    placeholder={i === 0 ? "Priya" : "DZ-1042"}
                    value={d.examples[i] ?? ""}
                    onChange={(e) => setD((v) => {
                      const examples = [...v.examples];
                      examples[i] = e.target.value;
                      return { ...v, examples };
                    })}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="wt-footer">Footer (optional)</Label>
            <Input id="wt-footer" maxLength={TEMPLATE_LIMITS.footer} placeholder="Reply STOP to stop these messages" value={d.footer} onChange={(e) => set("footer", e.target.value)} />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Buttons (optional)</p>
            {d.buttons.map((b, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-xs text-subtle">{b.type === "QUICK_REPLY" ? "Reply" : b.type === "URL" ? "Website" : "Call"}</span>
                <Input aria-label="Button words" className="w-40" maxLength={TEMPLATE_LIMITS.buttonText} value={b.text} onChange={(e) => setButton(i, { text: e.target.value })} />
                {b.type === "URL" && <Input aria-label="Web address" className="min-w-0 flex-1" placeholder="https://" value={b.url} onChange={(e) => setButton(i, { url: e.target.value })} />}
                {b.type === "PHONE_NUMBER" && <Input aria-label="Number" className="min-w-0 flex-1" placeholder="+919876543210" value={b.phone} onChange={(e) => setButton(i, { phone: e.target.value })} />}
                <button type="button" aria-label="Remove the button" className="text-muted hover:text-danger" onClick={() => setD((v) => ({ ...v, buttons: v.buttons.filter((_, j) => j !== i) }))}>
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {d.buttons.length < TEMPLATE_LIMITS.buttons && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => add({ type: "QUICK_REPLY", text: "" })}>
                  <Reply aria-hidden="true" className="h-3.5 w-3.5" /> Reply
                </Button>
                {d.buttons.filter((b) => b.type === "URL").length < TEMPLATE_LIMITS.urlButtons && (
                  <Button type="button" variant="secondary" size="sm" onClick={() => add({ type: "URL", text: "", url: "" })}>
                    <Globe aria-hidden="true" className="h-3.5 w-3.5" /> Website
                  </Button>
                )}
                {!d.buttons.some((b) => b.type === "PHONE_NUMBER") && (
                  <Button type="button" variant="secondary" size="sm" onClick={() => add({ type: "PHONE_NUMBER", text: "", phone: "" })}>
                    <Phone aria-hidden="true" className="h-3.5 w-3.5" /> Call
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">How it looks</p>
          <div className="rounded-lg bg-[#e5ddd5] p-3 dark:bg-[#0b141a]">
            <div className="max-w-full rounded-lg bg-white p-2.5 text-[13px] text-[#111b21] shadow-sm dark:bg-[#202c33] dark:text-[#e9edef]">
              {d.headerText && <p className="mb-1 font-semibold">{d.headerText}</p>}
              <p className="whitespace-pre-line break-words">{fillTemplate(d.body, d.examples) || "Your message"}</p>
              {d.footer && <p className="mt-1 text-[11px] text-[#667781]">{d.footer}</p>}
            </div>
            {d.buttons.map((b, i) => (
              <div key={i} className="mt-1 flex items-center justify-center gap-1 rounded-lg bg-white py-1.5 text-[13px] text-[#00a5f4] shadow-sm dark:bg-[#202c33]">
                {b.type === "URL" ? <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /> : b.type === "PHONE_NUMBER" ? <Phone aria-hidden="true" className="h-3.5 w-3.5" /> : <Reply aria-hidden="true" className="h-3.5 w-3.5" />}
                {b.text || "Button"}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        {error && (
          <span role="alert" className="mr-auto text-xs text-danger">
            {error}
          </span>
        )}
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={pending} onClick={send}>
          {pending ? "Sending…" : changing ? "Send the change to Meta" : "Send to Meta for approval"}
        </Button>
      </div>
    </Dialog>
  );
}
