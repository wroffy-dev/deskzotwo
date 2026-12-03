"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ExternalLink, Newspaper, Pin, PinOff, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { actOnNews, checkCompanyNews, deleteRemark, pinRemark, saveRemark, setNewsWatch } from "@/actions/insights";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { REMARK_KINDS, REMARK_MAX, REMARK_WORDS, type Health, type NewsAction, type RemarkKind, type Signal } from "@/lib/customers/insight-rules";
import { cn } from "@/lib/utils";

/**
 * The Insights tab's view (owner, 30 Nov 2026 — src/components/companies/company-insights.tsx reads and words it): the
 * health score and why, the signals, the account manager's remarks, the news with what to do about it, and the figures.
 * Anybody who can see the customer reads it; adding remarks, the weekly news watch and acting on news is for whoever
 * may change the customer (the server asks again every time).
 */

export type InsightsShown = {
  health: Health;
  signals: Signal[];
  ready: boolean;
  tiles: { label: string; value: string; note: string; tone: "danger" | "warning" | "success" | null }[];
  contact: string;
  support: string;
  buys: { brand: string; value: string }[];
  elsewhere: { product: string; renewsOn: string | null }[];
  remarks: { id: string; kind: RemarkKind; body: string; pinned: boolean; author: string | null; at: string; mine: boolean }[];
  news: { id: string; title: string; url: string; source: string | null; at: string | null; summary: string | null; suggestion: string | null; action: NewsAction; acted: boolean }[];
  newsWatch: { on: boolean; checked: string | null };
};

const KIND_TONE: Record<RemarkKind, string> = { RELATIONSHIP: "text-muted", RISK: "text-danger", OPPORTUNITY: "text-success", NEXT_STEP: "text-brand" };
const ACTION_WORDS: Record<NewsAction, string> = { LEAD: "A chance to sell", TASK: "Something to do", CONTACT: "Someone to know", RISK: "A risk to watch", NONE: "For your information" };
const toneText = { danger: "text-danger", warning: "text-warning", success: "text-success" } as const;

export function InsightsView({ companyId, canEdit, shown }: { companyId: string; canEdit: boolean; shown: InsightsShown }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<{ kind: RemarkKind; body: string; pinned: boolean } | null>(null);
  const h = shown.health;
  const scoreTone = h.score === null ? "text-muted" : h.score >= 75 ? "text-success" : h.score >= 50 ? "text-warning" : "text-danger";

  function run(fn: () => Promise<{ ok: true; data?: unknown } | { ok: false; error: string }>, done?: (data: unknown) => void) {
    start(async () => {
      const out = await fn();
      if (!out.ok) return void toast.error(out.error);
      done?.(out.data);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {!shown.ready && <p className="text-xs text-warning">Remarks and news arrive with this workspace&apos;s next update; the figures below are live.</p>}

      <div className="grid gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
        <Card>
          <CardContent className="py-4 text-center">
            <p className="text-xs text-muted">Account health</p>
            <p className={cn("mt-1 text-4xl font-semibold", scoreTone)}>{h.score ?? "—"}</p>
            <p className={cn("text-xs", scoreTone)}>{h.label}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-3">
            <p className="mb-1.5 text-xs text-muted">Why</p>
            {h.reasons.length === 0 ? (
              <p className="text-sm text-muted">{h.score === null ? "No orders or invoices yet to judge by." : "Nothing stands out either way."}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {h.reasons.map((r) => (
                  <li key={r.text} className="flex justify-between gap-3">
                    <span className="text-text">{r.text}</span>
                    <span className={cn("shrink-0 tabular-nums", r.points < 0 ? "text-danger" : "text-success")}>
                      {r.points > 0 ? "+" : "−"}
                      {Math.abs(r.points)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {shown.signals.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shown.signals.map((s) => (
            <span key={s.text} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs", s.tone === "danger" ? "bg-danger-bg text-danger" : "bg-warning-bg text-warning")}>
              {s.tone === "danger" && <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />}
              {s.text}
            </span>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-text">Account manager&apos;s remarks</p>
            {canEdit && !draft && (
              <Button size="sm" variant="secondary" onClick={() => setDraft({ kind: "RELATIONSHIP", body: "", pinned: false })}>
                Add remark
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {draft && (
              <div className="space-y-2 rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="ins-kind" className="sr-only">
                    Kind
                  </Label>
                  <Select id="ins-kind" className="w-auto" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as RemarkKind })}>
                    {REMARK_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {REMARK_WORDS[k]}
                      </option>
                    ))}
                  </Select>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input type="checkbox" checked={draft.pinned} onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })} />
                    Pin as the account plan
                  </label>
                </div>
                <Textarea aria-label="Remark" rows={3} maxLength={REMARK_MAX} placeholder="What you know that the records don't — a change at their end, what they want next…" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" disabled={pending || draft.body.trim().length < 2} onClick={() => run(() => saveRemark({ companyId, ...draft }), () => setDraft(null))}>
                    Save remark
                  </Button>
                </div>
              </div>
            )}
            {shown.remarks.length === 0 && !draft && <p className="text-muted">No remarks yet.{canEdit ? " Add what you know about where this account is going." : ""}</p>}
            {shown.remarks.map((r) => (
              <div key={r.id} className={cn("rounded-md p-2.5", r.pinned ? "bg-brand/5 ring-1 ring-brand/20" : "border-t border-line")}>
                <div className="flex items-center justify-between gap-2">
                  <p className={cn("text-xs", r.pinned ? "text-brand" : KIND_TONE[r.kind])}>
                    {r.pinned && <Pin aria-hidden="true" className="mr-1 inline h-3 w-3" />}
                    {r.pinned ? "Account plan" : REMARK_WORDS[r.kind]} · {r.author ?? "Somebody who has left"} · {r.at}
                  </p>
                  {canEdit && (
                    <span className="flex gap-2">
                      <button type="button" className="text-muted hover:text-text" aria-label={r.pinned ? "Unpin" : "Pin as the account plan"} title={r.pinned ? "Unpin" : "Pin as the account plan"} onClick={() => run(() => pinRemark(companyId, r.id, !r.pinned))}>
                        {r.pinned ? <PinOff aria-hidden="true" className="h-3.5 w-3.5" /> : <Pin aria-hidden="true" className="h-3.5 w-3.5" />}
                      </button>
                      {r.mine && (
                        <button type="button" className="text-muted hover:text-danger" aria-label="Take the remark away" onClick={() => run(() => deleteRemark(companyId, r.id))}>
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-line text-text">{r.body}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-text">
              <Sparkles aria-hidden="true" className="h-4 w-4 text-brand" /> News and developments
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <label className="flex items-center gap-1.5 text-xs text-muted" title="Looked for every Monday, as you, using your AI credits">
                  <input type="checkbox" checked={shown.newsWatch.on} disabled={pending} onChange={(e) => run(() => setNewsWatch(companyId, e.target.checked))} />
                  Every week
                </label>
              )}
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  run(
                    () => checkCompanyNews(companyId),
                    (d) => {
                      const r = d as { found: number; added: number; note: string | null };
                      toast.success(r.added ? `${r.added} new ${r.added === 1 ? "story" : "stories"}.` : r.found ? "Nothing new since last time." : "No recent news found.");
                      if (r.note) toast.info(r.note);
                    },
                  )
                }
              >
                <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" /> Check for news
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {shown.news.length === 0 && <p className="text-muted">No news kept yet. Check for news to look now.</p>}
            {shown.news.map((n) => (
              <div key={n.id} className="space-y-1 border-t border-line pt-2.5 first:border-t-0 first:pt-0">
                <a href={n.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 font-medium text-text hover:underline">
                  {n.title}
                  <ExternalLink aria-hidden="true" className="mt-1 h-3 w-3 shrink-0 text-subtle" />
                </a>
                <p className="text-xs text-subtle">{[n.source, n.at].filter(Boolean).join(" · ")}</p>
                {n.summary && <p className="text-xs text-muted">{n.summary}</p>}
                {n.suggestion && (
                  <p className="text-xs">
                    <span className={n.action === "RISK" ? "text-danger" : n.action === "LEAD" ? "text-success" : "text-brand"}>{ACTION_WORDS[n.action]}:</span> <span className="text-text">{n.suggestion}</span>
                  </p>
                )}
                {canEdit && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {n.acted && <Badge tone="default">Acted on</Badge>}
                    {(n.action === "LEAD" || n.action === "NONE") && (
                      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => actOnNews(n.id, "LEAD"), (d) => (d as { href: string | null }).href && router.push((d as { href: string }).href))}>
                        Make a lead
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => actOnNews(n.id, "TASK"), () => toast.success("Task raised for the account manager."))}>
                      Task for the account manager
                    </Button>
                    {n.action === "CONTACT" && (
                      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => actOnNews(n.id, "CONTACT"), (d) => (d as { href: string | null }).href && router.push((d as { href: string }).href))}>
                        Add as contact
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => actOnNews(n.id, "DISMISS"))}>
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            ))}
            <p className="flex items-center gap-1 text-[11px] text-subtle">
              <Newspaper aria-hidden="true" className="h-3 w-3" />
              From Google News. Only the company&apos;s name and website are searched — nothing from Deskzo is sent.
              {shown.newsWatch.checked ? ` Last looked ${shown.newsWatch.checked}.` : ""}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {shown.tiles.map((t) => (
          <div key={t.label} className="rounded-lg bg-surface-sunken px-4 py-3">
            <p className="text-xs text-muted">{t.label}</p>
            <p className="mt-0.5 text-xl font-semibold text-text">{t.value}</p>
            <p className={cn("text-xs", t.tone ? toneText[t.tone] : "text-muted")}>{t.note}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="space-y-3 py-3 text-sm">
          <p className="font-semibold text-text">What they buy, and what they don&apos;t</p>
          <div className="flex flex-wrap gap-2 text-xs">
            {shown.buys.length === 0 && <span className="text-muted">Nothing bought from us in two years.</span>}
            {shown.buys.map((b) => (
              <span key={b.brand} className="rounded-md bg-success-bg px-2 py-1 text-success">
                {b.brand} · {b.value}
              </span>
            ))}
            {shown.elsewhere.map((e) => (
              <span key={e.product} className="rounded-md border border-dashed border-line-strong px-2 py-1 text-muted">
                {e.product} — installed elsewhere{e.renewsOn ? `, renews ${e.renewsOn}` : ""}
              </span>
            ))}
          </div>
          <p className="text-xs text-muted">
            {shown.contact} · {shown.support}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
