"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type {
  TradeDocumentStatus,
  EInvoiceStatus,
  CompanyRelationshipType,
  DocumentApprovalStatus,
} from "@prisma/client";
import { approvalStatusLabels, approvalStatusTone } from "@/lib/documents/approval";
import { Badge } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import { formatCalendarDay } from "@/lib/time/zone";
import { statusTone, tradeDocumentStatusLabels } from "@/lib/trade-documents";
import { isDraftNumber } from "@/lib/document-numbering";
import { SELECTED_PARAM } from "@/lib/view-mode";
import { SplitRow } from "@/components/ui/split-list";

type DocumentRow = {
  id: string;
  docNumber: string;
  status: TradeDocumentStatus;
  issueDate: Date | string;
  total: number;
  reference: string | null;
  einvoiceStatus: EInvoiceStatus;
  irn: string | null;
  company: { id: string; name: string; relationshipType: CompanyRelationshipType };
  createdBy: { name: string };
  approvalStatus?: DocumentApprovalStatus;
};

/**
 * The narrow list beside an open document. Deliberately a different shape to the full table: it has
 * about a third of the width, so it leads with the customer and the amount — the two things you
 * scan for — and drops the columns that only make sense side by side.
 *
 * Selection lives in the URL (`?sel=`) rather than component state, so a particular document in the
 * split view is a link somebody can send.
 */
export function DocumentSplitList({
  documents,
  selectedId,
  approvalEnabled = false,
  approvalRequiredIds,
}: {
  documents: DocumentRow[];
  selectedId: string | null;
  /** Off means nothing asked for approval, so nothing is said about it. See DocumentRows. */
  approvalEnabled?: boolean;
  /** Which documents need sign-off, when the type needs it only above a limit. Left out: all of them. */
  approvalRequiredIds?: string[];
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function hrefFor(id: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set(SELECTED_PARAM, id);
    return `${pathname}?${params.toString()}`;
  }

  return (
    <div className="divide-y divide-line">
      {/* The shared row (src/components/ui/split-list-client.tsx): it lights the moment it's clicked. */}
      {documents.map((doc) => (
        <SplitRow
          key={doc.id}
          href={hrefFor(doc.id)}
          active={doc.id === selectedId}
          title={doc.company.name}
          trailing={<span className="font-semibold">{formatCurrency(doc.total)}</span>}
          subtitle={
            <>
              <span className="font-mono">{isDraftNumber(doc.docNumber) ? "Draft" : doc.docNumber}</span> · {formatCalendarDay(doc.issueDate)}
            </>
          }
          badges={
            <>
              <Badge tone={statusTone[doc.status]}>{tradeDocumentStatusLabels[doc.status]}</Badge>
              {(approvalRequiredIds ? approvalRequiredIds.includes(doc.id) : approvalEnabled) && doc.approvalStatus && doc.approvalStatus !== "APPROVED" && (
                <Badge tone={approvalStatusTone[doc.approvalStatus]}>{approvalStatusLabels[doc.approvalStatus]}</Badge>
              )}
              {doc.irn && <Badge tone="green">IRN</Badge>}
            </>
          }
        />
      ))}
      {documents.length === 0 && <p className="px-4 py-8 text-center text-sm text-subtle">Nothing here yet.</p>}
    </div>
  );
}
