import Link from "next/link";
import { Mail, Phone } from "lucide-react";
import { Badge } from "@/components/ui/card";
import { OUTCOME_WORDS, type SiteEnquiryRow } from "@/lib/sites/enquiries";
import { leadPath } from "@/lib/record-links";

/**
 * A website's enquiries as a list (Website › Enquiries, and the latest few on the Overview): who wrote, how to reach
 * them, what they said, when, from which page, and the lead it made — a link to it, since that's where the work on it
 * happens.
 */

const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

const TONE: Record<string, "green" | "blue" | "amber" | "red" | "default"> = { created: "green", contact: "blue", reseller: "default", refused: "amber", failed: "red" };

export function EnquiryList({ rows, compact = false }: { rows: SiteEnquiryRow[]; compact?: boolean }) {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-text">
              {r.name}
              <span className="ml-2 font-normal text-subtle">{when(r.receivedAt)}</span>
            </p>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
              {r.phone && (
                <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 hover:text-text hover:underline">
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {r.phone}
                </a>
              )}
              {r.email && (
                <a href={`mailto:${r.email}`} className="inline-flex items-center gap-1 break-all hover:text-text hover:underline">
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" /> {r.email}
                </a>
              )}
            </p>
            {r.message && <p className={`whitespace-pre-line text-text ${compact ? "line-clamp-2" : ""}`}>{r.message}</p>}
            {!compact && <p className="text-xs text-subtle">From {r.page ? `/${r.page}` : "the home page"}</p>}
            {!compact && r.note && r.outcome !== "created" && <p className="text-xs text-muted">{r.note}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <Badge tone={TONE[r.outcome] ?? "default"}>{OUTCOME_WORDS[r.outcome] ?? r.outcome}</Badge>
            {r.lead && (
              <Link href={leadPath(r.lead.seq)} className="text-xs font-medium text-brand hover:underline">
                Open the lead
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
