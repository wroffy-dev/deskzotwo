"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { TicketPriority } from "@prisma/client";
import { SendHorizontal } from "lucide-react";
import { addTicketComment, updateTicketPriority } from "@/actions/ticket";
import { replyToTicketByEmail } from "@/actions/support-mail";
import { ticketPriorityValues } from "@/lib/validation/ticket";
import { cn } from "@/lib/utils";
import type { TicketPane } from "@/components/tickets/ticket-panes";

/**
 * A ticket on a phone (owner, 29 Nov 2026, from the helpdesk samples he shared): the conversation first, with Tasks,
 * Meetings and Details a tab away, and the reply box fixed at the bottom. From a tablet up the page is as it was —
 * these pieces only show below md.
 */

export function TicketPanes({ tabs, children }: { tabs: { pane: TicketPane; label: string; count?: number }[]; children: ReactNode }) {
  const [pane, setPane] = useState<TicketPane>("conversation");
  return (
    <div className="group/pane space-y-6 max-md:space-y-4" data-pane={pane}>
      <div role="tablist" aria-label="Ticket sections" className="-mx-4 flex gap-x-1 overflow-x-auto border-b border-line px-4 md:hidden">
        {tabs.map((t) => (
          <button
            key={t.pane}
            type="button"
            role="tab"
            aria-selected={pane === t.pane}
            onClick={() => setPane(t.pane)}
            className={cn(
              "-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
              pane === t.pane ? "border-brand text-text" : "border-transparent text-muted",
            )}
          >
            {t.label}
            {t.count ? <span className="ml-1.5 text-xs tabular-nums text-subtle">{t.count}</span> : null}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

/** Priority as chips on a phone, as the samples have it: a tap sets it. */
export function TicketPriorityChips({ ticketId, priority, locked = null }: { ticketId: string; priority: TicketPriority; locked?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const tone: Record<TicketPriority, string> = {
    LOW: "border-success/50 bg-success-bg text-success",
    MEDIUM: "border-warning/50 bg-warning-bg text-warning",
    HIGH: "border-danger/50 bg-danger-bg text-danger",
    URGENT: "border-danger bg-danger text-white",
  };
  return (
    <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Priority">
      {ticketPriorityValues.map((p) => (
        <button
          key={p}
          type="button"
          disabled={pending || !!locked}
          title={locked ?? undefined}
          aria-pressed={p === priority}
          onClick={() =>
            p !== priority &&
            start(async () => {
              setError(null);
              const result = await updateTicketPriority({ ticketId, priority: p });
              if (!result.ok) return setError(result.error);
              router.refresh();
            })
          }
          className={cn("rounded-full border px-2.5 py-1 text-xs font-medium capitalize", p === priority ? tone[p] : "border-line bg-surface text-muted")}
        >
          {p.toLowerCase()}
        </button>
      ))}
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
}

/**
 * The reply box fixed above the phone's tab bar: Reply emails the customer (as the Email conversation's box does),
 * Note is a comment only the team sees. Reply is offered only where email can go out.
 */
export function TicketReplyBar({ ticketId, emailTo, className }: { ticketId: string; /** Where a reply goes; null when it can't be emailed. */ emailTo: string | null; className?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"reply" | "note">(emailTo ? "reply" : "note");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function send() {
    const text = body.trim();
    if (!text) return;
    setError(null);
    start(async () => {
      const result = mode === "reply" ? await replyToTicketByEmail({ ticketId, body: text, cc: [] }) : await addTicketComment({ ticketId, body: text });
      if (!result.ok) return setError(result.error);
      setBody("");
      router.refresh();
    });
  }

  return (
    <div className={cn("fixed inset-x-0 z-30 border-t border-line bg-surface px-3 pb-2 pt-1.5 md:hidden", className)} style={{ bottom: "calc(3.5rem + env(safe-area-inset-bottom))" }}>
      <div className="mb-1 flex items-center gap-3 text-xs">
        <button
          type="button"
          onClick={() => setMode("reply")}
          disabled={!emailTo}
          className={cn("font-medium", mode === "reply" ? "text-brand" : "text-muted", !emailTo && "opacity-50")}
          title={emailTo ? `Email ${emailTo}` : "Email replies aren't available on this ticket"}
        >
          Reply
        </button>
        <button type="button" onClick={() => setMode("note")} className={cn("font-medium", mode === "note" ? "text-warning" : "text-muted")}>
          Note
        </button>
        <span className="min-w-0 truncate text-subtle">{mode === "reply" ? `to ${emailTo}` : "Only your team sees it"}</span>
      </div>
      {error && <p className="mb-1 text-xs text-danger">{error}</p>}
      <div className="flex items-end gap-2">
        <textarea
          aria-label={mode === "reply" ? "Reply by email" : "Add a note"}
          rows={body.includes("\n") || body.length > 40 ? 3 : 1}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={mode === "reply" ? "Type a reply…" : "Type a note…"}
          className={cn("min-w-0 flex-1 resize-none rounded-lg border px-3 py-2 text-sm text-text outline-none", mode === "note" ? "border-warning/50 bg-warning-bg/40" : "border-line bg-surface")}
        />
        <button
          type="button"
          onClick={send}
          disabled={pending || !body.trim()}
          aria-label={mode === "reply" ? "Send reply" : "Post note"}
          className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand text-brand-contrast disabled:opacity-50"
        >
          <SendHorizontal className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
