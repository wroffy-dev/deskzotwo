"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Mail, Undo2 } from "lucide-react";
import { undoEmailFill, type FillView } from "@/actions/email-contact-fills";
import { ContactName } from "@/components/contacts/contact-card";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatCalendarDay } from "@/lib/time/zone";
import { cn } from "@/lib/utils";

/**
 * Contacts › Updated from email (owner, 29 Nov 2026 — src/actions/email-contact-fills.ts): a day's contacts filled from
 * email signatures — what was filled, from which email — with Undo for a signature misread.
 */

const shift = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function UpdatedFromEmail({ day, today, rows, admin }: { day: string; today: string; rows: FillView[]; admin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<Record<string, string>>({});
  const href = (d: string) => `/contacts/suggested?view=updated${d === today ? "" : `&day=${d}`}`;

  function undo(id: string) {
    start(async () => {
      const r = await undoEmailFill(id);
      setSaid((s) => ({ ...s, [id]: r.ok ? (r.data.cleared.length ? `Taken off: ${r.data.cleared.join(", ")}${r.data.kept.length ? ` · kept ${r.data.kept.join(", ")} (changed since)` : ""}` : "Nothing to take off — changed since.") : r.error }));
      router.refresh();
    });
  }

  const contacts = new Set(rows.map((r) => r.contact.id)).size;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {rows.length === 0 ? "Nothing filled" : `${contacts} contact${contacts === 1 ? "" : "s"} filled`} from email signatures on{" "}
          <span className="text-text">{day === today ? "today" : formatCalendarDay(new Date(`${day}T00:00:00Z`))}</span>
          {admin ? ", in everybody's mailboxes." : ", in your mailbox."}
        </p>
        <div className="flex items-center gap-1">
          <Link href={href(shift(day, -1))} aria-label="The day before">
            <Button size="icon" variant="ghost">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </Button>
          </Link>
          {day < today ? (
            <Link href={href(shift(day, 1))} aria-label="The day after">
              <Button size="icon" variant="ghost">
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Button>
            </Link>
          ) : (
            <Button size="icon" variant="ghost" disabled aria-label="This is today">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Button>
          )}
          {day !== today && (
            <Link href={href(today)} className="ml-1 text-xs text-brand hover:underline">
              Today
            </Link>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <Card className="px-6 py-10 text-center text-sm text-subtle">No contact was filled from an email signature this day.</Card>
      ) : (
        <Card className="divide-y divide-line">
          {rows.map((r) => (
            <div key={r.id} className={cn("flex flex-wrap items-start justify-between gap-3 px-4 py-3", r.undone && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 text-sm">
                  <ContactName id={r.contact.id} className="font-medium text-text">
                    {r.contact.name}
                  </ContactName>
                  {r.contact.company && <span className="text-muted">{r.contact.company}</span>}
                  {r.undone && <Badge>Undone</Badge>}
                </div>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {r.fields.map((f) => (
                    <li key={f.field} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs">
                      <span className="text-muted">{f.label}</span>
                      <span className={cn("text-text", !f.stillThere && "line-through decoration-line-strong")}>{f.value || "—"}</span>
                      {!f.stillThere && !r.undone && <span className="text-subtle">(changed since)</span>}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 flex items-center gap-1 text-xs text-subtle">
                  <Mail className="h-3 w-3" aria-hidden />
                  {r.fromEmail}
                  {r.subject ? ` · “${r.subject}”` : ""} · {time(r.at)}
                  {r.mailbox ? ` · read in ${r.mailbox}'s mailbox` : ""}
                </p>
                {said[r.id] && <p className="mt-1 text-xs text-muted">{said[r.id]}</p>}
              </div>
              {r.mayUndo && (
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => undo(r.id)}>
                  <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Undo
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
