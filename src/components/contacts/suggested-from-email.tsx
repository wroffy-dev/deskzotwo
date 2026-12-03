"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { addEmailSkip, addEmailSuggestion, addEmailSuggestionTo, dismissEmailSuggestion, removeEmailSkip, skipEmailSuggestion, type EmailSuggestion } from "@/actions/email-contacts";
import { searchCompanyOptions } from "@/actions/company-options";
import { CompanyCombobox, type CompanyComboOption } from "@/components/ui/company-combobox";

/** How Deskzo found the company it adds them to (src/lib/email-contacts/company-match.ts). */
const MATCHED_BY = { domain: "others there write from this domain", website: "its website is on this domain", name: "the company named in the signature" } as const;
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CompanyLink } from "@/components/companies/company-link";
import { useClock } from "@/components/time/clock-provider";
import { toast } from "@/components/ui/toast";
import { companyPath } from "@/lib/record-links";

/**
 * The list on Contacts › Suggested from email (src/lib/email-contacts): each sender with what their signature says, the
 * customer-or-vendor guess as the choice to start from, and Add — or Not now, or the Skip List.
 */
export function SuggestedFromEmail({ rows, skips, admin }: { rows: EmailSuggestion[]; skips: { id: string; entry: string }[] | null; admin: boolean }) {
  const router = useRouter();
  const clock = useClock();
  const [pending, start] = useTransition();
  const [kinds, setKinds] = useState<Record<string, "CLIENT" | "VENDOR">>({});
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [entry, setEntry] = useState("");
  // The row whose "Add to existing company" is open, and the company picked there.
  const [picking, setPicking] = useState<string | null>(null);
  const [picked, setPicked] = useState<CompanyComboOption | null>(null);
  const kindOf = (r: EmailSuggestion) => kinds[r.id] ?? r.guess ?? "CLIENT";

  const run = (id: string, work: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>, done: string, after?: () => void) =>
    start(async () => {
      const r = await work();
      if (!r.ok) return void toast.error(r.error);
      after?.();
      setGone((g) => new Set(g).add(id));
      toast.success(done);
      router.refresh();
    });

  const shown = rows.filter((r) => !gone.has(r.id));
  return (
    <div className="space-y-4">
      {shown.length === 0 ? (
        <Card className="px-4 py-6 text-center text-sm text-muted">Nobody waiting. New people who write in show up here once their mailbox has been read.</Card>
      ) : (
        <Card className="divide-y divide-line">
          {shown.map((r) => {
            const kind = kindOf(r);
            const who = r.fullName || r.email;
            return (
              <div key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                <div className="min-w-[240px] flex-1 space-y-0.5">
                  <div className="font-medium text-text">
                    {who}
                    {r.designation && <span className="font-normal text-muted"> · {r.designation}</span>}
                  </div>
                  <div className="text-muted">
                    {r.email}
                    {(r.mobile || r.officePhone) && ` · ${r.mobile || r.officePhone}`}
                    {r.linkedIn && " · LinkedIn"}
                  </div>
                  <div className="text-xs text-subtle">
                    {r.existing ? (
                      <>
                        At{" "}
                        <CompanyLink href={companyPath(r.existing.companySeq)} className="text-text hover:underline">
                          {r.existing.name}
                        </CompanyLink>
                        , already in Deskzo{r.matchedBy ? ` (${MATCHED_BY[r.matchedBy]})` : ""} — added as its contact
                      </>
                    ) : (
                      <>{r.company ? <span className="text-text">{r.company}</span> : "No company named"}{r.website && ` · ${r.website}`}</>
                    )}
                    {r.address && ` · ${r.address}`}
                  </div>
                  {/* Several companies already on their domain (owner, 30 Nov 2026 — two L&Ts at ltts.com): one of them, in a
                      click — never a new one beside them. */}
                  {!r.existing && r.candidates.length > 0 && (
                    <div className="mt-1 rounded-base border border-brand/25 bg-brand-subtle/40 px-2.5 py-2 text-xs">
                      <p className="text-text">
                        Already in Deskzo — {r.candidates.length} companies {r.candidates[0]!.by === "domain" ? "have contacts at" : "have their website on"} {r.email.split("@")[1]}:
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {r.candidates.map((c) => (
                          <span key={c.id} className="inline-flex items-center gap-1">
                            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => run(r.id, () => addEmailSuggestionTo(r.id, c.id), `${who} added to ${c.name}`)}>
                              Add to {c.name}
                            </Button>
                            <CompanyLink href={companyPath(c.companySeq)} className="text-subtle hover:text-text" title={`Open ${c.name}`}>
                              ↗
                            </CompanyLink>
                          </span>
                        ))}
                      </div>
                      <p className="mt-1.5 text-subtle">
                        If they&apos;re the same company twice,{" "}
                        <Link href="/companies/duplicates" className="text-brand hover:underline">
                          merge them in Duplicate companies
                        </Link>
                        .
                      </p>
                    </div>
                  )}
                  <div className="text-xs text-subtle">
                    {r.emails === 1 ? "1 email" : `${r.emails.toLocaleString("en-IN")} emails`}, the last {clock.date(r.lastSeenAt)}
                    {r.lastSubject && ` — “${r.lastSubject}”`}
                    {admin && r.seenIn.length > 0 && ` · in ${r.seenIn.join(", ")}'s mailbox`}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!r.existing && r.candidates.length === 0 && (
                    <>
                      {r.guess && <Badge tone={r.guess === "VENDOR" ? "amber" : "green"}>{r.guess === "VENDOR" ? "Looks like a vendor" : "Looks like a customer"}</Badge>}
                      <select
                        aria-label={`Add ${who} as`}
                        className="h-8 rounded-md border border-line bg-surface px-2 text-sm"
                        value={kind}
                        onChange={(e) => setKinds((k) => ({ ...k, [r.id]: e.target.value as "CLIENT" | "VENDOR" }))}
                      >
                        <option value="CLIENT">Customer</option>
                        <option value="VENDOR">Vendor</option>
                      </select>
                    </>
                  )}
                  {(r.existing || r.candidates.length === 0) && (
                    <Button type="button" size="sm" disabled={pending} onClick={() => run(r.id, () => addEmailSuggestion(r.id, kind), `${who} added`)}>
                      {r.existing ? "Add contact" : "Add company and contact"}
                    </Button>
                  )}
                  {/* Any company, picked (owner, 30 Nov 2026) — whether or not Deskzo found one. */}
                  <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => setPicking((p) => (p === r.id ? null : r.id))} aria-expanded={picking === r.id}>
                    {r.existing || r.candidates.length ? "Another company…" : "Add to existing company"}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(r.id, () => dismissEmailSuggestion(r.id), "Taken off the list")}>
                    Not now
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={pending} title="Never read this address as a contact again" onClick={() => run(r.id, () => skipEmailSuggestion(r.id, "address"), `${r.email} on the Skip List`)}>
                    Skip address
                  </Button>
                  {!r.email.match(/@(gmail|yahoo|outlook|hotmail|rediffmail|icloud)\./i) && (
                    <Button type="button" size="sm" variant="ghost" disabled={pending} title="Never read anybody at this domain as a contact" onClick={() => run(r.id, () => skipEmailSuggestion(r.id, "domain"), `${r.email.split("@")[1]} on the Skip List`)}>
                      Skip domain
                    </Button>
                  )}
                </div>
                {picking === r.id && (
                  <div className="flex w-full flex-wrap items-start gap-2 rounded-lg border border-line bg-surface-sunken/40 p-2">
                    <div className="min-w-0 flex-1 basis-64">
                      <CompanyCombobox
                        companies={[...(picked && !r.candidates.some((c) => c.id === picked.id) ? [picked] : []), ...r.candidates.map((c) => ({ id: c.id, name: c.name }))]}
                        value={picked?.id ?? ""}
                        onSelect={setPicked}
                        search={(q) => searchCompanyOptions(q)}
                        placeholder={`The company ${who} works at…`}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!picked || pending}
                      onClick={() =>
                        picked &&
                        run(r.id, () => addEmailSuggestionTo(r.id, picked.id), `${who} added to ${picked.name}`, () => {
                          setPicking(null);
                          setPicked(null);
                        })
                      }
                    >
                      Add here
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => {
                        setPicking(null);
                        setPicked(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {admin && skips && (
        <Card className="space-y-2 px-4 py-3 text-sm">
          <div className="font-medium text-text">Skip List</div>
          <p className="text-xs text-muted">Addresses, domains (with their subdomains) or words in an address that are never read as a contact — bank alerts, a distributor&apos;s billing box, your own other domains.</p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const value = entry.trim();
              if (!value) return;
              start(async () => {
                const r = await addEmailSkip(value);
                if (!r.ok) return void toast.error(r.error);
                setEntry("");
                toast.success(r.data.removed ? `${r.data.entry} added; ${r.data.removed} taken off the suggestions` : `${r.data.entry} added`);
                router.refresh();
              });
            }}
          >
            <Input className="h-8 w-72" placeholder="advices@bank.example, distributor.example or noreply" value={entry} onChange={(e) => setEntry(e.target.value)} aria-label="Add to the Skip List" />
            <Button type="submit" size="sm" variant="secondary" disabled={pending || !entry.trim()}>
              Add
            </Button>
          </form>
          {skips.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {skips.map((s) => (
                <li key={s.id} className="inline-flex items-center gap-1 rounded-full bg-surface-sunken px-2.5 py-0.5 text-xs text-text">
                  {s.entry}
                  <button
                    type="button"
                    className="text-subtle hover:text-danger"
                    aria-label={`Take ${s.entry} off the Skip List`}
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await removeEmailSkip(s.id);
                        if (!r.ok) return void toast.error(r.error);
                        router.refresh();
                      })
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
