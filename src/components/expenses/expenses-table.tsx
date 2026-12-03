"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CompanyLink } from "@/components/companies/company-link";
import { useRouter } from "next/navigation";
import type { ExpenseApprovalStep, ExpenseCategory, ExpensePaymentMode, ExpenseStatus } from "@prisma/client";
import { reimburseExpenses, decideExpense } from "@/actions/expense";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { BulkBar, Checkbox, useRowSelection } from "@/components/ui/bulk-select";
import { formatCurrency } from "@/lib/utils";
import { formatCalendarDay } from "@/lib/time/zone";
import {
  expenseCategoryLabels,
  expensePaymentModeLabels,
  expenseStatusLabels,
  expenseStatusTone,
  formatExpenseId,
  isPayable,
} from "@/lib/expenses";
import { expenseApprovalStepLabels, mayDecideExpense } from "@/lib/expense-approval";
import { formatVisitId } from "@/lib/visits";
import { companyPath, expensePath, visitPath } from "@/lib/record-links";

type ExpenseRow = {
  id: string;
  expenseSeq: number;
  category: ExpenseCategory;
  amount: number;
  spentOn: Date | string;
  description: string;
  paymentMode: ExpensePaymentMode;
  reimbursable: boolean;
  status: ExpenseStatus;
  approverUserId: string | null;
  approvalStep: ExpenseApprovalStep | null;
  user: { id: string; name: string };
  approver: { id: string; name: string } | null;
  company: { id: string; name: string; companySeq: number } | null;
  visit: { id: string; visitSeq: number; company: { name: string } } | null;
};

export function ExpensesTable({
  expenses,
  currentUserId,
  canReimburse,
  holdsHrApproval = false,
  emptyText = "No expenses match this filter.",
}: {
  expenses: ExpenseRow[];
  currentUserId: string;
  canReimburse: boolean;
  /** Approves claims for HR: every claim at HR's step is theirs to decide (src/lib/expense-approval.ts). */
  holdsHrApproval?: boolean;
  emptyText?: string;
}) {
  const router = useRouter();
  const selection = useRowSelection(expenses);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  // Rejecting from the list (owner, 18 Nov 2026: "no option to reject the expense claim"): one reason for those ticked.
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState("");

  const selected = expenses.filter((e) => selection.isSelected(e.id));
  const payableSelected = selected.filter((e) => isPayable(e.status, e.reimbursable));
  const payableTotal = payableSelected.reduce((sum, e) => sum + e.amount, 0);
  // Claims sitting in the current user's queue — routed to them, or at HR's step for HR. Bulk approve is
  // only offered for these; the server decides each one again.
  const decidableSelected = selected.filter(
    (e) =>
      e.status === "SUBMITTED" &&
      mayDecideExpense({
        viewerId: currentUserId,
        claimantId: e.user.id,
        step: e.approvalStep,
        approverUserId: e.approverUserId,
        holdsHrApproval,
        holdsAnyClaimApproval: false,
      }),
  );

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, message: string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        setError(result.error ?? "Something went wrong.");
        return;
      }
      setNotice(message);
      setReference("");
      selection.clear();
      router.refresh();
    });
  }

  function approveSelected() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      for (const expense of decidableSelected) {
        const result = await decideExpense({ id: expense.id, approved: true });
        if (!result.ok) {
          setError(result.error);
          return;
        }
      }
      setNotice(`Approved ${decidableSelected.length} claim(s).`);
      selection.clear();
      router.refresh();
    });
  }

  function rejectSelected() {
    const note = rejectNote.trim();
    if (!note) return;
    setError(null);
    setNotice(null);
    startTransition(async () => {
      let done = 0;
      for (const expense of decidableSelected) {
        const result = await decideExpense({ id: expense.id, approved: false, note });
        if (!result.ok) {
          setError(`${done ? `Rejected ${done}, then: ` : ""}${result.error}`);
          router.refresh();
          return;
        }
        done += 1;
      }
      setNotice(`Rejected ${done} claim(s). Each claimant sees the reason and can fix and resubmit.`);
      setRejectOpen(false);
      setRejectNote("");
      selection.clear();
      router.refresh();
    });
  }

  return (
    <div>
      <BulkBar count={selection.count} onClear={selection.clear} error={error} notice={notice}>
        {decidableSelected.length > 0 && (
          <>
            <Button size="sm" disabled={isPending} onClick={approveSelected}>
              Approve {decidableSelected.length}
            </Button>
            <Button size="sm" variant="danger" disabled={isPending} onClick={() => setRejectOpen(true)}>
              Reject {decidableSelected.length}
            </Button>
          </>
        )}
        {canReimburse && (
          <>
            <span className="text-sm text-muted">{formatCurrency(payableTotal)} payable</span>
            {/* Sits in the bulk bar with no caption of its own, so the name is spoken. */}
            <Input
              aria-label="Payment reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Payment reference"
              className="h-9 w-48"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={isPending || payableSelected.length === 0}
              onClick={() =>
                run(
                  () => reimburseExpenses({ expenseIds: selection.ids, reimbursementRef: reference }),
                  `Marked ${payableSelected.length} claim(s) reimbursed.`,
                )
              }
            >
              Mark reimbursed
            </Button>
          </>
        )}
        {decidableSelected.length === 0 && !canReimburse && (
          <span className="text-sm text-subtle">Nothing you can act on in this selection.</span>
        )}
      </BulkBar>

      {/* Below xl (owner, 29 Nov 2026), a card a claim; ticked, the bulk bar above acts on it as on a row. */}
      <Card className="divide-y divide-line p-0 xl:hidden">
        {expenses.map((e) => (
          <div key={e.id} className="flex items-start gap-3 px-4 py-3">
            <Checkbox checked={selection.isSelected(e.id)} onChange={() => selection.toggle(e.id)} aria-label={`Select ${formatExpenseId(e.expenseSeq)}`} />
            <Link href={expensePath(e.expenseSeq)} className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium text-text">
                  {expenseCategoryLabels[e.category]} · {formatCurrency(e.amount)}
                </span>
                <Badge tone={expenseStatusTone[e.status]}>{expenseStatusLabels[e.status]}</Badge>
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted">{e.description}</span>
              <span className="mt-0.5 block truncate text-xs text-subtle">
                {[
                  formatExpenseId(e.expenseSeq),
                  formatCalendarDay(e.spentOn),
                  expensePaymentModeLabels[e.paymentMode],
                  e.visit ? e.visit.company.name : e.company?.name,
                  currentUserId === e.user.id ? null : e.user.name,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </Link>
          </div>
        ))}
        {expenses.length === 0 && <p className="px-4 py-10 text-center text-sm text-subtle">{emptyText}</p>}
      </Card>

      <Card className="overflow-x-auto p-0 max-xl:hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface-sunken text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="w-10 px-4 py-2.5">
                <Checkbox
                  checked={selection.allSelected}
                  onChange={selection.toggleAll}
                  aria-label="Select all expenses on this page"
                />
              </th>
              <th className="px-4 py-2.5">Claim</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Category</th>
              <th className="px-4 py-2.5">Spent on</th>
              <th className="px-4 py-2.5 text-right">Amount</th>
              <th className="px-4 py-2.5">Against</th>
              <th className="px-4 py-2.5">Paid by</th>
              <th className="px-4 py-2.5">Claimant</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id} className="border-b border-line last:border-0 align-top hover:bg-surface-sunken">
                <td className="px-4 py-2.5">
                  <Checkbox
                    checked={selection.isSelected(e.id)}
                    onChange={() => selection.toggle(e.id)}
                    aria-label={`Select ${formatExpenseId(e.expenseSeq)}`}
                  />
                </td>
                <td className="px-4 py-2.5 font-mono text-xs">
                  <Link href={expensePath(e.expenseSeq)} className="text-text hover:underline">
                    {formatExpenseId(e.expenseSeq)}
                  </Link>
                  <div className="max-w-xs truncate font-sans text-xs text-subtle">{e.description}</div>
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={expenseStatusTone[e.status]}>{expenseStatusLabels[e.status]}</Badge>
                  {e.status === "SUBMITTED" && e.approvalStep && (
                    <div className="mt-0.5 text-xs text-subtle">{expenseApprovalStepLabels[e.approvalStep]}</div>
                  )}
                  {!e.reimbursable && (
                    <div className="mt-0.5 text-xs text-subtle">Not reimbursable</div>
                  )}
                </td>
                <td className="px-4 py-2.5 text-muted">{expenseCategoryLabels[e.category]}</td>
                {/* The day it was spent, as typed — held as midnight UTC. */}
                <td className="px-4 py-2.5 text-muted">{formatCalendarDay(e.spentOn)}</td>
                <td className="px-4 py-2.5 text-right font-medium text-text">{formatCurrency(e.amount)}</td>
                <td className="px-4 py-2.5 text-muted">
                  {e.visit ? (
                    <Link href={visitPath(e.visit.visitSeq)} className="text-text hover:underline">
                      {formatVisitId(e.visit.visitSeq)}
                    </Link>
                  ) : e.company ? (
                    <CompanyLink href={companyPath(e.company.companySeq)} className="text-text hover:underline">
                      {e.company.name}
                    </CompanyLink>
                  ) : (
                    <span className="text-subtle">General</span>
                  )}
                  {e.visit && <div className="text-xs text-subtle">{e.visit.company.name}</div>}
                </td>
                <td className="px-4 py-2.5 text-muted">{expensePaymentModeLabels[e.paymentMode]}</td>
                <td className="px-4 py-2.5 text-muted">
                  {e.user.name}
                  {e.approver && (
                    <div className="text-xs text-subtle">
                      {e.status === "SUBMITTED" ? "with" : e.status === "REJECTED" ? "rejected by" : "approved by"} {e.approver.name}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {expenses.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-subtle">
                  {emptyText}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Dialog open={rejectOpen} onClose={() => setRejectOpen(false)} title={decidableSelected.length === 1 ? "Reject this claim" : `Reject ${decidableSelected.length} claims`}>
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Each claimant sees this note and can fix and resubmit, so say what&apos;s wrong{decidableSelected.length > 1 ? " — the same reason goes on every one" : ""}.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-reject-note">Reason</Label>
            <Textarea id="bulk-reject-note" rows={3} value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button variant="danger" disabled={isPending || !rejectNote.trim()} onClick={rejectSelected}>
              {isPending ? "Rejecting…" : "Reject"}
            </Button>
            <Button variant="secondary" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
