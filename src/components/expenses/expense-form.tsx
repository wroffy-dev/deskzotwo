"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, Upload, X } from "lucide-react";
import { createExpense, updateExpense } from "@/actions/expense";
import { readExpenseReceipt } from "@/actions/receipt-reader";
import { shrinkPhoto } from "@/lib/images/shrink";
import { TeammateAvatar, useTeammate } from "@/components/ai/teammate-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import {
  expenseCategoryValues,
  expenseCategoryLabels,
  expensePaymentModeValues,
  expensePaymentModeLabels,
  MAX_RECEIPT_BYTES,
  ALLOWED_RECEIPT_TYPES,
} from "@/lib/expenses";
import { formatVisitId } from "@/lib/visits";
import { expensePath } from "@/lib/record-links";
import { CompanyCombobox } from "@/components/ui/company-combobox";
import { searchCompanyOptions } from "@/actions/company-options";

export type ExpenseFormDefaults = {
  id?: string;
  /** With `id`: where Cancel goes back to. */
  expenseSeq?: number;
  category: string;
  amount: string;
  taxAmount: string;
  spentOn: string;
  description: string;
  paymentMode: string;
  reimbursable: boolean;
  visitId: string;
  companyId: string;
  leadId: string;
  receiptName: string;
};

export function ExpenseForm({
  companies,
  companySearch = false,
  visit,
  defaults,
  mayReadReceipts = false,
}: {
  companies: { id: string; name: string }[];
  /** `companies` is only the first page of the book: the picker searches the server past it. */
  companySearch?: boolean;
  /** Set when the claim is being raised from a visit — the company then comes from the visit. */
  visit: { id: string; visitSeq: number; companyName: string } | null;
  defaults: ExpenseFormDefaults;
  /** Arjun may fill the claim in from its receipt (src/actions/receipt-reader.ts `mayReadReceipts`). */
  mayReadReceipts?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const receiptInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  // One key for every try of a new claim — a double click or a retry saves it once (src/lib/request-once.ts).
  const [requestId] = useState(() => crypto.randomUUID());

  const [category, setCategory] = useState(defaults.category);
  const [amount, setAmount] = useState(defaults.amount);
  const [taxAmount, setTaxAmount] = useState(defaults.taxAmount);
  const [spentOn, setSpentOn] = useState(defaults.spentOn);
  const [description, setDescription] = useState(defaults.description);
  const [paymentMode, setPaymentMode] = useState(defaults.paymentMode);
  const [reimbursable, setReimbursable] = useState(defaults.reimbursable);
  const [companyId, setCompanyId] = useState(defaults.companyId);
  const [receiptDataUrl, setReceiptDataUrl] = useState("");
  const [receiptName, setReceiptName] = useState(defaults.receiptName);
  const arjun = useTeammate("arjun");
  const [reading, setReading] = useState(false);
  const [readNotes, setReadNotes] = useState<{ filled: boolean; checks: { level: string; text: string }[] } | null>(null);

  async function attach(chosen: File) {
    setError(null);
    setReadNotes(null);
    if (!ALLOWED_RECEIPT_TYPES.includes(chosen.type)) {
      setError("Attach a PNG, JPEG, WebP or PDF receipt.");
      return;
    }
    // A phone photo is shrunk to fit, rather than refused (owner, 20 Nov 2026).
    const file = await shrinkPhoto(chosen, { maxSide: 1600, underBytes: MAX_RECEIPT_BYTES - 16 * 1024 });
    if (file.size > MAX_RECEIPT_BYTES) {
      setError("That receipt is over 512KB — use a smaller file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptDataUrl(String(reader.result));
      setReceiptName(file.name);
    };
    reader.readAsDataURL(file);
  }

  /** Arjun reads the attached receipt and fills the claim in — what he read only; the person checks and saves. */
  function readReceipt() {
    if (!receiptDataUrl) return;
    setError(null);
    setReading(true);
    startTransition(async () => {
      const r = await readExpenseReceipt({ name: receiptName, dataUrl: receiptDataUrl, expenseId: defaults.id ?? null });
      setReading(false);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const f = r.data.fill;
      const stopped = r.data.checks.some((c) => c.level === "stop");
      if (!stopped) {
        if (f.amount) setAmount(f.amount);
        if (f.taxAmount) setTaxAmount(f.taxAmount);
        if (f.spentOn) setSpentOn(f.spentOn);
        if (f.category) setCategory(f.category);
        if (f.description) setDescription(f.description);
        if (f.paymentMode) setPaymentMode(f.paymentMode);
      }
      setReadNotes({ filled: !stopped, checks: r.data.checks });
    });
  }

  function submit(andSubmit: boolean) {
    setError(null);
    const payload = {
      ...(defaults.id ? { id: defaults.id } : {}),
      category,
      amount,
      taxAmount,
      spentOn,
      description,
      paymentMode,
      reimbursable,
      visitId: visit?.id ?? defaults.visitId,
      companyId: visit ? "" : companyId,
      leadId: defaults.leadId,
      receiptDataUrl,
      receiptName,
      ...(defaults.id ? {} : { submit: andSubmit, requestId }),
    };
    startTransition(async () => {
      const result = defaults.id ? await updateExpense(payload) : await createExpense(payload);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(expensePath(result.data.expenseSeq));
      router.refresh();
    });
  }

  /** Arjun's read of the attached receipt — the button and what he noticed. */
  const readBlock = mayReadReceipts && receiptDataUrl && (
    <div className="mt-2 space-y-1.5">
      <Button type="button" variant="subtle" size="sm" disabled={reading || pending} onClick={readReceipt}>
        <TeammateAvatar teammate="arjun" size="xs" className="mr-1" />
        {reading ? `${arjun.name} is reading it…` : "Fill in from the receipt"}
      </Button>
      {readNotes?.filled && <p className="text-xs text-muted">{arjun.name} filled this in from the receipt — check it before you submit.</p>}
      {readNotes && readNotes.checks.length > 0 && (
        <ul className="space-y-1">
          {readNotes.checks.map((c) => (
            <li key={c.text} className={`flex items-start gap-1.5 text-xs ${c.level === "stop" ? "text-danger" : "text-warning"}`}>
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {c.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void attach(file);
    e.target.value = "";
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(true);
      }}
      className="animate-fade-rise space-y-5 max-md:pb-16"
    >
      {/* On a phone (owner, 29 Nov 2026), the receipt first: a photo, and Arjun fills the rest in from it. */}
      <Card className="border-brand/30 bg-brand-subtle/40 md:hidden">
        <CardContent className="space-y-2 py-4">
          <p className="text-sm font-medium text-text">Start with the receipt</p>
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => cameraInput.current?.click()}>
              <Camera className="h-3.5 w-3.5" /> Take a photo
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => receiptInput.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Choose a file
            </Button>
          </div>
          {receiptName ? (
            <span className="flex items-center gap-1 text-sm text-muted">
              <span className="truncate">{receiptName}</span>
              <button
                type="button"
                aria-label="Remove receipt"
                className="text-subtle hover:text-danger"
                onClick={() => {
                  setReceiptDataUrl("");
                  setReceiptName("");
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ) : (
            <p className="text-xs text-subtle">{mayReadReceipts ? `${arjun.name} reads it and fills the claim in — you check it before you submit.` : "A photo is shrunk to fit."}</p>
          )}
          {readBlock}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="text-sm font-medium text-text">What was spent</CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="category">Category</Label>
            <Select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {expenseCategoryValues.map((c) => (
                <option key={c} value={c}>
                  {expenseCategoryLabels[c]}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="amount">Amount</Label>
            <Input
              id="amount"
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="taxAmount">Of which tax</Label>
            <Input
              id="taxAmount"
              type="number"
              step="0.01"
              min="0"
              value={taxAmount}
              onChange={(e) => setTaxAmount(e.target.value)}
            />
            <p className="text-xs text-subtle">Optional — tracked separately where input credit can be claimed.</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="spentOn">Spent on</Label>
            <Input id="spentOn" type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} required />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="paymentMode">Paid by</Label>
            <Select id="paymentMode" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              {expensePaymentModeValues.map((m) => (
                <option key={m} value={m}>
                  {expensePaymentModeLabels[m]}
                </option>
              ))}
            </Select>
          </div>

          <label className="flex items-center gap-2 self-end pb-2 text-sm text-text">
            <input
              type="checkbox"
              checked={reimbursable}
              onChange={(e) => setReimbursable(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            Reimburse me for this
          </label>

          <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
            <Label htmlFor="description">What it was for</Label>
            <Textarea
              id="description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Cab to client office and back"
              required
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="text-sm font-medium text-text">What it was against</CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {visit ? (
            <div className="sm:col-span-2 rounded-base border border-line bg-surface-sunken px-3 py-2 text-sm">
              Claimed against visit{" "}
              <span className="font-mono text-xs">{formatVisitId(visit.visitSeq)}</span> — {visit.companyName}.
              <span className="block text-xs text-subtle">The company comes from the visit.</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="companyId">Company</Label>
              <CompanyCombobox
                id="companyId"
                companies={companies}
                // The same accounts the page listed — no kind or side asked for.
                search={companySearch ? (query) => searchCompanyOptions(query) : undefined}
                value={companyId}
                onSelect={(company) => setCompanyId(company?.id ?? "")}
                placeholder="Type to search — or leave blank"
              />
              <p className="text-xs text-subtle">
                Leave blank for general business spend — office supplies, subscriptions, and so on.
              </p>
            </div>
          )}

          <div className="space-y-1.5 max-md:hidden">
            <Label>Receipt</Label>
            <div className="flex items-center gap-3">
              <input
                ref={receiptInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                className="hidden"
                onChange={pick}
              />
              <Button type="button" variant="secondary" size="sm" onClick={() => receiptInput.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Attach
              </Button>
              {receiptName ? (
                <span className="flex items-center gap-1 text-sm text-muted">
                  {receiptName}
                  <button
                    type="button"
                    aria-label="Remove receipt"
                    className="text-subtle hover:text-danger"
                    onClick={() => {
                      setReceiptDataUrl("");
                      setReceiptName("");
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ) : (
                <span className="text-xs text-subtle">PNG, JPEG, WebP or PDF, up to 512KB — a photo is shrunk to fit.</span>
              )}
            </div>
            {readBlock}
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-base border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger">{error}</div>
      )}

      {/* On a phone, fixed above the tab bar so Submit is always in reach. */}
      <div
        className="flex flex-wrap items-center gap-3 max-md:fixed max-md:inset-x-0 max-md:z-30 max-md:flex-nowrap max-md:gap-2 max-md:border-t max-md:border-line max-md:bg-surface max-md:px-4 max-md:py-2 max-md:[&>button:first-child]:flex-1"
        style={{ bottom: "calc(3.5rem + env(safe-area-inset-bottom))" }}
      >
        <Button type="submit" disabled={pending || !amount || !description.trim()}>
          {pending ? "Saving…" : defaults.id ? "Save changes" : "Submit for approval"}
        </Button>
        {!defaults.id && (
          <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(false)}>
            Save as draft
          </Button>
        )}
        <Button type="button" variant="ghost" className="max-md:hidden" onClick={() => router.push(defaults.expenseSeq ? expensePath(defaults.expenseSeq) : "/expenses")}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
