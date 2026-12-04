"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Lock, Unlock, Wallet } from "lucide-react";
import type { getPayrollRun } from "@/actions/payroll";
import { adjustPayslip, setPayrollStatus } from "@/actions/payroll";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { SearchParamInput } from "@/components/ui/search-param-input";
import { SelectParamFilter } from "@/components/ui/select-param-filter";
import { formatCurrency } from "@/lib/utils";
import { shortMoney } from "@/lib/collections/chase";
import { monthLabel } from "@/lib/hr/calendar";
import { indiaClock } from "@/lib/time/zone";
import { personPath } from "@/lib/record-links";

type Run = NonNullable<Awaited<ReturnType<typeof getPayrollRun>>>;
type Slip = Run["payslips"][number];

const num = (v: unknown) => Number(v ?? 0);
type Working = { lines: { label: string; amount: number }[]; warnings?: string[] };
const workingOf = (slip: Slip) => (slip.incomeTaxBasis === "WORKED_OUT" && slip.taxWorking ? (slip.taxWorking as unknown as Working) : null);

/**
 * A month's payslips, and the controls that move it from draft to paid.
 *
 * Everything is editable while it is a draft and nothing is afterwards, which is the only rule that
 * matters here: a locked payslip is a statement that has been made to an employee and to the tax
 * authorities, and silently changing one would leave two different documents with the same number.
 */
export function PayrollRegister({
  run,
  totals,
  departments,
}: {
  run: Run;
  /** The whole month, so the header describes the run rather than whatever is filtered on screen. */
  totals: { count: number; gross: number; deductions: number; net: number; cost: number } | null;
  departments: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Slip | null>(null);
  const [explaining, setExplaining] = useState<Slip | null>(null);
  // On a phone, a payslip opens as a sheet with every figure and its warning (no hovering on a phone).
  const [viewing, setViewing] = useState<Slip | null>(null);

  const draft = run.status === "DRAFT";
  const shown = totals ?? { count: run.payslips.length, gross: 0, deductions: 0, net: 0, cost: 0 };
  const filtered = run.payslips.length !== shown.count;
  const withWarnings = run.payslips.filter((s) => s.note).length;

  function move(status: "LOCKED" | "PAID" | "DRAFT") {
    setError(null);
    startTransition(async () => {
      const result = await setPayrollStatus(run.id, status);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/people/payroll" className="text-sm text-muted hover:text-text">
            ← Payroll
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-text">{monthLabel(run.month, run.year)}</h1>
            <Badge tone={run.status === "PAID" ? "green" : run.status === "LOCKED" ? "blue" : "amber"}>
              {run.status}
            </Badge>
          </div>
          {run.lockedAt && (
            <p className="mt-0.5 text-xs text-subtle">
              {/* Payroll is India's (statutory): its dates are India's in every workspace. */}
              Locked {indiaClock.date(run.lockedAt)}
              {run.lockedBy && ` by ${run.lockedBy.name}`}
            </p>
          )}
        </div>

        {/* On a phone the month's buttons sit up beside "Payroll". */}
        <div className="flex flex-wrap items-center gap-2 max-md:absolute max-md:right-0 max-md:top-0">
          {draft && (
            <Button disabled={pending} onClick={() => move("LOCKED")}>
              <Lock className="mr-1.5 h-3.5 w-3.5" />
              Lock the month
            </Button>
          )}
          {run.status === "LOCKED" && (
            <>
              <Button variant="secondary" disabled={pending} onClick={() => move("DRAFT")}>
                <Unlock className="mr-1.5 h-3.5 w-3.5" />
                Unlock
              </Button>
              <Button disabled={pending} onClick={() => move("PAID")}>
                <Wallet className="mr-1.5 h-3.5 w-3.5" />
                Mark paid
              </Button>
            </>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 max-md:gap-2">
        <Stat label="Gross" value={formatCurrency(shown.gross)} short={shortMoney(shown.gross)} hint={`${shown.count} payslip(s)`} />
        <Stat label="Deductions" value={formatCurrency(shown.deductions)} short={shortMoney(shown.deductions)} hint="PF, ESI, PT and tax" />
        {/* Net first on a phone: it is what leaves the bank. */}
        <Stat label="Net to pay" value={formatCurrency(shown.net)} short={shortMoney(shown.net)} hint="what leaves the bank" className="max-md:order-first" />
        <Stat label="Cost to company" value={formatCurrency(shown.cost)} short={shortMoney(shown.cost)} hint="gross plus employer share" />
      </div>

      <div className="flex flex-wrap items-center gap-3 max-md:-mx-4 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:pb-1 max-md:[&>*]:shrink-0">
        <SearchParamInput paramName="search" placeholder="Name or employee code" className="w-56 max-md:w-44" />
        <SelectParamFilter
          paramName="departmentId"
          label="Team"
          options={departments.map((d) => ({ value: d.id, label: d.name }))}
        />
        <SelectParamFilter
          paramName="flag"
          label="Show"
          allLabel="Everyone"
          options={[
            { value: "lop", label: "Has loss of pay" },
            { value: "flagged", label: "Has a warning" },
          ]}
        />
        <SelectParamFilter
          paramName="sort"
          label="Sort"
          allLabel="By name"
          options={[
            { value: "net", label: "Highest net first" },
            { value: "lop", label: "Most loss of pay first" },
          ]}
        />
        {filtered && (
          <span className="text-xs text-muted">
            Showing {run.payslips.length} of {shown.count} — the totals above are for the whole month.
          </span>
        )}
      </div>

      {withWarnings > 0 && draft && (
        <Card className="border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning">
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <span className="max-lg:hidden">{withWarnings} payslip(s) have something worth reading before you lock the month — hover the ⚠ on the row.</span>
              <span className="lg:hidden">{withWarnings} payslip(s) need a look before you lock the month. Tap one to see why.</span>
            </span>
          </span>
        </Card>
      )}

      <Card className="overflow-hidden p-0">
        {/* Below lg (owner, 29 Nov 2026), a row a payslip with net on the right; a tap shows every figure. */}
        <ul className="divide-y divide-line lg:hidden">
          {run.payslips.map((s) => {
            const deductions = num(s.grossEarnings) - num(s.netPay);
            return (
              <li key={s.id}>
                <button type="button" onClick={() => setViewing(s)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-text">
                      <span className="truncate">{s.user.name}</span>
                      {s.note && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-label="Needs a look" />}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {[s.user.employeeProfile?.designation, `${num(s.paidDays)}/${num(s.monthDays)} days`].filter(Boolean).join(" · ")}
                      {num(s.lopDays) > 0 && <span className="text-danger"> · −{num(s.lopDays)} LOP</span>}
                    </span>
                    <span className="block truncate text-xs text-subtle">
                      Gross {shortMoney(num(s.grossEarnings))} · less {shortMoney(deductions)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums text-text">{shortMoney(num(s.netPay))}</span>
                    <span className="block text-[11px] text-subtle">net</span>
                  </span>
                </button>
              </li>
            );
          })}
          {run.payslips.length === 0 && <li className="px-4 py-8 text-center text-sm text-subtle">Nothing calculated for this month yet.</li>}
        </ul>
        <div className="overflow-x-auto max-lg:hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-surface-sunken text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-3 py-2.5 text-right">Paid days</th>
                <th className="px-3 py-2.5 text-right">Basic</th>
                <th className="px-3 py-2.5 text-right">Gross</th>
                <th className="px-3 py-2.5 text-right">PF</th>
                <th className="px-3 py-2.5 text-right">ESI</th>
                <th className="px-3 py-2.5 text-right">PT</th>
                <th className="px-3 py-2.5 text-right">Tax</th>
                <th className="px-3 py-2.5 text-right">Net</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {run.payslips.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0 hover:bg-surface-sunken">
                  <td className="px-4 py-2.5">
                    <Link href={personPath(s.user.userSeq)} className="text-text hover:underline">
                      {s.user.name}
                    </Link>
                    <div className="text-[11px] text-subtle">
                      {s.user.employeeProfile?.employeeCode ?? s.user.employeeProfile?.designation ?? ""}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                    {num(s.paidDays)}/{num(s.monthDays)}
                    {num(s.lopDays) > 0 && <span className="ml-1 text-danger">−{num(s.lopDays)}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">{formatCurrency(num(s.basic))}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-text">{formatCurrency(num(s.grossEarnings))}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">{formatCurrency(num(s.pfEmployee))}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">{formatCurrency(num(s.esiEmployee))}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">{formatCurrency(num(s.professionalTax))}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                    {workingOf(s) ? (
                      <button type="button" onClick={() => setExplaining(s)} className="underline decoration-dotted underline-offset-2 hover:text-text" title="Worked out by Deskzo — how">
                        {formatCurrency(num(s.incomeTax))}
                      </button>
                    ) : (
                      formatCurrency(num(s.incomeTax))
                    )}
                    {s.incomeTaxBasis === "TYPED" && <div className="text-[10px] text-subtle">typed</div>}
                    {s.incomeTaxBasis === "FIXED" && <div className="text-[10px] text-subtle" title="The monthly TDS fixed on their salary structure">fixed</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums text-text">{formatCurrency(num(s.netPay))}</td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-1.5">
                      {s.note && (
                        <span title={s.note} className="text-warning">
                          <AlertTriangle className="h-3.5 w-3.5" />
                        </span>
                      )}
                      {draft && (
                        <button
                          type="button"
                          onClick={() => setEditing(s)}
                          className="text-xs text-brand hover:underline"
                        >
                          Adjust
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
              {run.payslips.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-subtle">
                    Nothing calculated for this month yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {viewing && (
        <Dialog open onClose={() => setViewing(null)} title={`${viewing.user.name} — ${monthLabel(run.month, run.year)}`}>
          <div className="space-y-3 text-sm">
            {viewing.note && (
              <p className="flex items-start gap-2 rounded-base bg-warning-bg px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {viewing.note}
              </p>
            )}
            <table className="w-full">
              <tbody className="divide-y divide-line">
                {(
                  [
                    ["Paid days", `${num(viewing.paidDays)} of ${num(viewing.monthDays)}${num(viewing.lopDays) > 0 ? ` (−${num(viewing.lopDays)} loss of pay)` : ""}`],
                    ["Basic", formatCurrency(num(viewing.basic))],
                    ["Gross", formatCurrency(num(viewing.grossEarnings))],
                    ["PF", formatCurrency(num(viewing.pfEmployee))],
                    ["ESI", formatCurrency(num(viewing.esiEmployee))],
                    ["Professional tax", formatCurrency(num(viewing.professionalTax))],
                    ["Income tax (TDS)", formatCurrency(num(viewing.incomeTax))],
                    ...(num(viewing.otherDeduction) > 0 ? [[viewing.otherDeductionNote || "Other deduction", formatCurrency(num(viewing.otherDeduction))]] : []),
                  ] as [string, string][]
                ).map(([label, value]) => (
                  <tr key={label}>
                    <td className="py-1.5 pr-3 text-muted">{label}</td>
                    <td className="py-1.5 text-right tabular-nums text-text">{value}</td>
                  </tr>
                ))}
                <tr>
                  <td className="py-2 pr-3 font-medium text-text">Net pay</td>
                  <td className="py-2 text-right font-semibold tabular-nums text-text">{formatCurrency(num(viewing.netPay))}</td>
                </tr>
              </tbody>
            </table>
            <div className="flex flex-wrap gap-2">
              {draft && (
                <Button size="sm" onClick={() => (setEditing(viewing), setViewing(null))}>
                  Adjust
                </Button>
              )}
              {workingOf(viewing) && (
                <Button size="sm" variant="secondary" onClick={() => (setExplaining(viewing), setViewing(null))}>
                  How the TDS was worked out
                </Button>
              )}
              <Link href={personPath(viewing.user.userSeq)} className="inline-flex h-8 items-center px-2 text-sm text-brand">
                Their record →
              </Link>
            </div>
          </div>
        </Dialog>
      )}
      {editing && <AdjustDialog key={editing.id} slip={editing} onClose={() => setEditing(null)} />}
      {explaining && <TaxWorkingDialog slip={explaining} onClose={() => setExplaining(null)} />}
    </div>
  );
}

function AdjustDialog({ slip, onClose }: { slip: Slip; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [incomeTax, setIncomeTax] = useState(String(num(slip.incomeTax)));
  const [otherDeduction, setOtherDeduction] = useState(String(num(slip.otherDeduction)));
  const [otherDeductionNote, setOtherDeductionNote] = useState(slip.otherDeductionNote ?? "");

  function submit(workOutTax = false) {
    setError(null);
    startTransition(async () => {
      const result = await adjustPayslip({
        id: slip.id,
        workOutTax,
        incomeTax: Number(incomeTax) || 0,
        otherDeduction: Number(otherDeduction) || 0,
        otherDeductionNote,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open onClose={onClose} title={`${slip.user.name} — adjustments`}>
      <div className="space-y-4">
        <p className="rounded-base border border-line bg-surface-sunken px-3 py-2 text-xs text-muted">
          PF, ESI and professional tax come from the rules, or from PF and ESI amounts fixed on the salary structure —
          change them there. Income tax is worked out from the tax year so far and their declaration on their record,
          or is the monthly TDS fixed on their salary structure; type a different figure and it&apos;s kept when the
          month is recalculated.
        </p>
        <p className="text-xs text-muted">
          TDS on this payslip:{" "}
          {slip.incomeTaxBasis === "TYPED"
            ? "typed"
            : slip.incomeTaxBasis === "WORKED_OUT"
              ? "worked out by Deskzo"
              : slip.incomeTaxBasis === "FIXED"
                ? "fixed on their salary structure"
                : num(slip.incomeTax) > 0
                  ? "typed"
                  : "none"}
          .
          {slip.incomeTaxBasis !== "WORKED_OUT" && (
            <button type="button" className="ml-2 font-medium text-brand hover:underline" disabled={pending} onClick={() => submit(true)}>
              Let Deskzo work it out
            </button>
          )}
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="incomeTax">Income tax (TDS)</Label>
            <Input id="incomeTax" type="number" value={incomeTax} onChange={(e) => setIncomeTax(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="otherDeduction">Other deduction</Label>
            <Input
              id="otherDeduction"
              type="number"
              value={otherDeduction}
              onChange={(e) => setOtherDeduction(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="otherNote">What the other deduction is for</Label>
          <Input
            id="otherNote"
            value={otherDeductionNote}
            onChange={(e) => setOtherDeductionNote(e.target.value)}
            placeholder="Salary advance, asset recovery…"
          />
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex gap-2">
          <Button disabled={pending} onClick={() => submit()}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** How a worked-out TDS figure was reached — the estimate of the year, its tax, and what's left over the months. */
function TaxWorkingDialog({ slip, onClose }: { slip: Slip; onClose: () => void }) {
  const working = workingOf(slip);
  return (
    <Dialog open onClose={onClose} title={`${slip.user.name} — how this month's TDS was worked out`}>
      {working ? (
        <div className="space-y-3 text-sm">
          <table className="w-full">
            <tbody className="divide-y divide-line">
              {working.lines.map((l, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-3 text-muted">{l.label}</td>
                  <td className="py-1.5 text-right tabular-nums text-text">{formatCurrency(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {working.warnings?.map((w) => (
            <p key={w} className="rounded-base bg-warning-bg px-3 py-2 text-xs text-warning">
              {w}
            </p>
          ))}
          <p className="text-xs text-subtle">By the average rate (Income-tax Act, 2025 s.392): the year&apos;s estimated tax, less what&apos;s already deducted, spread over this month and the months to come.</p>
        </div>
      ) : (
        <p className="text-sm text-muted">This figure was typed.</p>
      )}
    </Dialog>
  );
}

function Stat({ label, value, hint, short, className }: { label: string; value: string; hint: string; /** A phone's narrower figure. */ short?: string; className?: string }) {
  return (
    <Card className={`px-4 py-3 max-md:px-3 max-md:py-2.5 ${className ?? ""}`}>
      <div className="text-xs uppercase tracking-wide text-subtle max-md:normal-case max-md:tracking-normal">{label}</div>
      <div className="mt-1 text-lg font-semibold text-text max-md:hidden">{value}</div>
      <div className="mt-0.5 text-base font-semibold text-text md:hidden" title={value}>{short ?? value}</div>
      <div className="mt-0.5 text-xs text-muted max-md:hidden">{hint}</div>
    </Card>
  );
}
