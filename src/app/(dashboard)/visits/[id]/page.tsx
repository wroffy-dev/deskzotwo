import Link from "next/link";
import { CompanyLink, RecordLink } from "@/components/companies/company-link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { db } from "@/lib/db";
import { canonicalise, parseRecordRef } from "@/lib/record-url";
import { getVisit } from "@/actions/visit";
import { mapLink, visitPlaces } from "@/lib/visits/locations";
import { reachesPerson } from "@/lib/authz/access";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { VisitActions } from "@/components/visits/visit-actions";
import { RecordMeetings } from "@/components/calendar/record-meetings";
import { isModuleEnabled } from "@/actions/module";
import { EmailAddress } from "@/components/contacts/email-address";
import { PhoneFold } from "@/components/ui/phone-fold";
import { formatCurrency } from "@/lib/utils";
import {
  formatVisitId,
  visitPurposeLabels,
  visitStatusLabels,
  visitStatusTone,
  visitDuration,
  formatDuration,
} from "@/lib/visits";
import { expenseCategoryLabels, expenseStatusLabels, expenseStatusTone, formatExpenseId } from "@/lib/expenses";
import { viewerHas } from "@/actions/permission";
import { workspaceClock } from "@/lib/time/workspace";
import { formatCalendarDay } from "@/lib/time/zone";
import { companyPath, expensePath, leadPath } from "@/lib/record-links";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { getWording } from "@/lib/terms/server";
import { slot } from "@/lib/terms/dictionary";

export default async function VisitDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await isModuleEnabled("visits"))) return <ModuleDisabledNotice moduleKey="visits" />;
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!(await viewerHas("visits.view"))) notFound();
  /**
   * The sequence resolves to the cuid before the action runs, so every check that action already
   * made still happens — this translates the reference, it does not bypass anything. A sequence
   * matching nothing falls through as the original segment and the action answers null, which is
   * the same refusal a bad cuid gets.
   */
  const ref = parseRecordRef(id);
  const resolved =
    ref.kind === "seq"
      ? ((await db.visit.findUnique({ where: { visitSeq: ref.seq }, select: { id: true } }))?.id ?? id)
      : ref.id;

  const [visit, viewer, clock, w] = await Promise.all([getVisit(resolved), requireUser(), workspaceClock(), getWording()]);
  if (!visit) notFound();
  /** When it was planned, arrived and left — on the workspace's clock, whatever zone the server renders in. */
  const stamp = (value: Date | string | null) => clock.dateTime(value);

  // After the check, never before — see `canonicalise`.
  canonicalise(id, "/visits", formatVisitId(visit.visitSeq), query);

  const userId = viewer.id;
  // The visit rule's answer for changing it (src/lib/authz/access.ts) — the same one the actions ask.
  const canEdit = await reachesPerson(userId, "visits", "edit", visit.userId);
  // The visit goes into the calendar of whoever is making it, and only they put it there.
  const calendarEnabled = await isModuleEnabled("calendar");
  const canCalendar = calendarEnabled && visit.userId === userId && visit.status === "PLANNED";

  // Where the phone was as they checked in and out, from the Deskzo app (owner, 22 Oct 2026) — to whoever may open the visit.
  const places = await visitPlaces(visit.id);

  const claimed = visit.expenses.reduce((sum, e) => sum + e.amount, 0);
  const duration = visitDuration(visit.checkInAt, visit.checkOutAt);

  // On a phone, where to go and who to ask for, first (owner, 29 Nov 2026).
  const placeWords = visit.address ?? visit.location?.label ?? null;
  const directions = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeWords ?? visit.company.name)}`;
  const dial = visit.contact?.phone ? visit.contact.phone.replace(/[^\d+]/g, "") : "";

  return (
    <div className="animate-fade-rise max-md:pb-16">
      <Link href="/visits" className="text-sm text-muted hover:text-text">
        ← {slot(w, "Field visits", "visit")}
      </Link>

      <div className="mt-2 md:hidden">
        <h1 className="text-lg font-semibold text-text">{visit.company.name}</h1>
        <p className="text-xs text-muted">
          {formatVisitId(visit.visitSeq)} · {visitPurposeLabels[visit.purpose]} · {stamp(visit.scheduledFor)}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Badge tone={visitStatusTone[visit.status]}>{visitStatusLabels[visit.status]}</Badge>
          {duration !== null && <span className="text-xs text-subtle">{formatDuration(duration)} on site</span>}
        </div>
        <Card className="mt-3">
          <CardContent className="space-y-2.5 py-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-text">{placeWords ?? <span className="text-subtle">No address on file</span>}</span>
              <a href={directions} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 shrink-0 items-center rounded-full border border-line px-3 text-xs font-medium text-brand">
                Directions
              </a>
            </div>
            {visit.contact && (
              <div className="flex items-center justify-between gap-3 border-t border-line pt-2.5">
                <span className="min-w-0 truncate text-text">{visit.contact.name}</span>
                {dial && (
                  <a href={`tel:${dial}`} className="inline-flex h-8 shrink-0 items-center rounded-full border border-line px-3 text-xs font-medium text-brand">
                    Call
                  </a>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-2 flex flex-wrap items-start justify-between gap-4 max-md:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-text">{formatVisitId(visit.visitSeq)}</h1>
            <Badge tone={visitStatusTone[visit.status]}>{visitStatusLabels[visit.status]}</Badge>
            <Badge tone="brand">{visitPurposeLabels[visit.purpose]}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">
            <CompanyLink href={companyPath(visit.company.companySeq)} className="hover:underline">
              {visit.company.name}
            </CompanyLink>
            {visit.contact ? ` · ${visit.contact.name}` : ""}
            {` · ${visit.user.name}`}
          </p>
        </div>
        <div className="text-right">
          <div className="text-lg font-semibold text-text">{stamp(visit.scheduledFor)}</div>
          {duration !== null && <div className="text-xs text-subtle">{formatDuration(duration)} on site</div>}
        </div>
      </div>

      {/* On a phone the actions sit in a bar fixed at the bottom, so this card steps aside. */}
      <Card className="mt-5 max-md:contents">
        <CardContent className="max-md:contents">
          <VisitActions
            id={visit.id}
            status={visit.status}
            distanceKm={visit.distanceKm !== null ? String(visit.distanceKm) : ""}
            canEdit={canEdit}
          />
          {!canEdit && <p className="text-sm text-subtle">{slot(w, "You can see this visit but it isn't yours to change.", "visit", "You can see this {one:lower} but it isn't yours to change.")}</p>}
        </CardContent>
      </Card>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader className="text-sm font-medium text-text">{slot(w, "Visit", "visit", "{one}")}</CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Field label="Agenda" value={visit.agenda} />
              <Field label="Outcome" value={visit.outcome} placeholder="Not written up yet." />
            </CardContent>
          </Card>

          <PhoneFold title={`Expenses claimed · ${formatCurrency(claimed)}`}>
          <Card>
            <CardHeader className="flex items-center justify-between text-sm font-medium text-text">
              <span>Expenses claimed</span>
              <span className="text-sm font-semibold text-text">{formatCurrency(claimed)}</span>
            </CardHeader>
            <CardContent className={visit.expenses.length === 0 ? undefined : "p-0"}>
              {visit.expenses.length === 0 ? (
                <p className="text-sm text-subtle">
                  {slot(w, "Nothing claimed against this visit yet.", "visit", "Nothing claimed against this {one:lower} yet.")} Travel, fuel, tolls and client meals all belong here.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="border-y border-line bg-surface-sunken text-left text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-5 py-2">Claim</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Spent on</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visit.expenses.map((expense) => (
                      <tr key={expense.id} className="border-b border-line last:border-0">
                        <td className="px-5 py-2">
                          <Link href={expensePath(expense.expenseSeq)} className="font-mono text-xs text-text hover:underline">
                            {formatExpenseId(expense.expenseSeq)}
                          </Link>
                          <div className="text-xs text-subtle">{expense.description}</div>
                        </td>
                        <td className="px-3 py-2 text-muted">{expenseCategoryLabels[expense.category]}</td>
                        <td className="px-3 py-2 text-muted">{formatCalendarDay(expense.spentOn)}</td>
                        <td className="px-3 py-2 text-right font-medium text-text">{formatCurrency(expense.amount)}</td>
                        <td className="px-3 py-2">
                          <Badge tone={expenseStatusTone[expense.status]}>{expenseStatusLabels[expense.status]}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
          </PhoneFold>
        </div>

        <PhoneFold title="Meetings, timings and more" className="space-y-5">
        <div className="space-y-5">
          {calendarEnabled && (
            <RecordMeetings
              record={{ kind: "visit", id: visit.id }}
              viewerId={userId}
              canSchedule={canCalendar}
              emptyText={canCalendar ? "Not in your calendar yet." : "Not in a calendar."}
            />
          )}
          <Card>
            <CardHeader className="text-sm font-medium text-text">Where</CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="Office" value={visit.location?.label ?? "Not on file"} />
              <Row label="Address" value={visit.address ?? "—"} />
              <Row label="Distance" value={visit.distanceKm !== null ? `${visit.distanceKm} km` : "—"} />
              {places.map((p) => (
                <div key={`${p.kind}-${p.at}`} className="flex items-start justify-between gap-3 text-muted">
                  <span className="shrink-0">{p.kind === "IN" ? "Checked in from" : "Checked out from"}</span>
                  <span className="text-right">
                    <a href={mapLink(p)} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
                      On the map
                    </a>
                    <span className="block text-xs text-subtle">
                      {p.accuracyM !== null ? `within ${p.accuracyM} m · ` : ""}
                      {stamp(p.at)}
                      {p.mocked ? " · the phone said its location was simulated" : ""}
                    </span>
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="text-sm font-medium text-text">Timings</CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="Scheduled" value={stamp(visit.scheduledFor)} />
              <Row label="Checked in" value={stamp(visit.checkInAt)} />
              <Row label="Checked out" value={stamp(visit.checkOutAt)} />
              <Row label="On site" value={formatDuration(duration)} />
            </CardContent>
          </Card>

          {visit.contact && (
            <Card>
              <CardHeader className="text-sm font-medium text-text">{slot(w, "Contact", "contact", "{one}")}</CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Name" value={visit.contact.name} />
                <div className="flex items-start justify-between gap-3 text-muted">
                  <span className="shrink-0">Email</span>
                  <EmailAddress contact={visit.contact} className="justify-end text-right" />
                </div>
                <Row label="Phone" value={visit.contact.phone ?? "—"} />
              </CardContent>
            </Card>
          )}

          {visit.lead && (
            <Card>
              <CardHeader className="text-sm font-medium text-text">{slot(w, "Against lead", "lead", "Against {one:lower}")}</CardHeader>
              <CardContent className="text-sm">
                <RecordLink href={leadPath(visit.lead.leadSeq)} className="text-text hover:underline">
                  {visit.lead.title}
                </RecordLink>
                <div className="mt-1 text-xs text-subtle">{visit.lead.status.replaceAll("_", " ")}</div>
              </CardContent>
            </Card>
          )}
        </div>
        </PhoneFold>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-muted">
      <span className="shrink-0">{label}</span>
      <span className="text-right text-text">{value}</span>
    </div>
  );
}

function Field({ label, value, placeholder }: { label: string; value: string | null; placeholder?: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-subtle">{label}</div>
      <p className={`mt-1 whitespace-pre-wrap ${value ? "text-muted" : "text-subtle"}`}>
        {value || placeholder || "—"}
      </p>
    </div>
  );
}
