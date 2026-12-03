import { Paperclip } from "lucide-react";
import { Badge } from "@/components/ui/card";
import { fileSize } from "@/lib/support-mail/rules";
import { workspaceClock } from "@/lib/time/workspace";
import { cn } from "@/lib/utils";

type Email = {
  id: string;
  direction: string;
  state: string;
  fromAddress: string;
  fromName: string | null;
  createdAt: string;
  note: string | null;
  visible: string;
  quoted: string | null;
  sentBy: { name: string } | null;
  attachments: { id: string; fileName: string; sizeBytes: number }[];
};

type Item = { key: string; at: number; kind: "start" | "in" | "out" | "note"; who: string; body: string; email?: Email };

/**
 * A ticket's description, emails and comments as one conversation, oldest first — the phone's view (owner, 29 Nov
 * 2026, from the helpdesk samples). The customer's words on the left; ours on the right, notes tinted so they can't be
 * mistaken for something the customer saw.
 */
export async function TicketPhoneThread({
  description,
  openedBy,
  openedAt,
  emails,
  comments,
}: {
  description: string | null;
  openedBy: string;
  openedAt: Date | string;
  emails: Email[];
  comments: { id: string; body: string; createdAt: Date | string; user: { name: string } }[];
}) {
  const clock = await workspaceClock();
  const items: Item[] = [
    { key: "start", at: new Date(openedAt).getTime(), kind: "start" as const, who: openedBy, body: description || "" },
    ...emails.map<Item>((e) => {
      const ours = e.direction === "OUTBOUND";
      return { key: e.id, at: new Date(e.createdAt).getTime(), kind: ours ? "out" : "in", who: ours ? (e.sentBy?.name ?? "Automatic reply") : (e.fromName ?? e.fromAddress), body: e.visible, email: e };
    }),
    ...comments.map<Item>((c) => ({ key: c.id, at: new Date(c.createdAt).getTime(), kind: "note", who: c.user.name, body: c.body })),
  ].sort((a, b) => a.at - b.at);

  // Each item knows its day; a day heading goes over the first of each.
  const days = items.map((it) => clock.date(new Date(it.at)));
  return (
    <ol className="space-y-3">
      {items.map((it, i) => {
        const day = days[i]!;
        const showDay = i === 0 || day !== days[i - 1];
        const right = it.kind === "out" || it.kind === "note";
        return (
          <li key={it.key}>
            {showDay && <p className="mb-2 text-center text-xs text-subtle">{day}</p>}
            <div className={cn("max-w-[88%] rounded-2xl px-3 py-2", right ? "ml-auto" : "mr-auto", it.kind === "out" ? "bg-brand-subtle" : it.kind === "note" ? "border border-warning/40 bg-warning-bg" : "bg-surface-sunken")}>
              <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
                <span className={cn("font-medium", it.kind === "out" ? "text-brand" : it.kind === "note" ? "text-warning" : "text-text")}>{it.kind === "note" ? `Note · ${it.who}` : it.who}</span>
                <span className="text-subtle">
                  {it.kind === "start" ? "opened it" : it.kind === "note" ? "" : "email"} · {clock.time(new Date(it.at))}
                </span>
                {it.email?.state === "FAILED" && <Badge tone="red">Not sent</Badge>}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-text">{it.body || <span className="text-subtle">{it.kind === "start" ? "No description provided." : "(No text.)"}</span>}</p>
              {it.email?.quoted && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-muted">Earlier conversation</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words border-l-2 border-line pl-3 text-xs text-muted">{it.email.quoted}</p>
                </details>
              )}
              {it.email?.state === "FAILED" && it.email.note && <p className="mt-1 text-xs text-danger">{it.email.note}</p>}
              {it.email && it.email.attachments.length > 0 && (
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {it.email.attachments.map((a) => (
                    <li key={a.id}>
                      <a href={`/api/support-email/attachments/${a.id}`} className="inline-flex items-center gap-1 rounded-base border border-line bg-surface px-2 py-0.5 text-xs text-text">
                        <Paperclip className="h-3 w-3" aria-hidden />
                        {a.fileName} <span className="text-subtle">({fileSize(a.sizeBytes)})</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
