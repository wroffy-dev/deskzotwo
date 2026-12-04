import { CompanyLink } from "@/components/companies/company-link";
import { notFound } from "next/navigation";
import { CallButton } from "@/components/calls/call-button";
import { ScheduleMeetingButton } from "@/components/calendar/schedule-meeting-button";
import { DomainIntelButton } from "@/components/tickets/domain-intel-button";
import { RecordMeetings } from "@/components/calendar/record-meetings";
import { getTicket, listSupportAgents } from "@/actions/ticket";
import { listTasks } from "@/actions/task";
import { listAssignableUsers } from "@/actions/company";
import { isModuleEnabled } from "@/actions/module";
import { actingAsSuperAdmin } from "@/lib/authz/super-admin";
import { hasEffectivePermission } from "@/actions/permission";
import { accessLevel } from "@/lib/authz/access";
import { currentUser } from "@/lib/session";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { workspaceClock } from "@/lib/time/workspace";
import { formatOrderId } from "@/lib/order-id";
import { companyPath } from "@/lib/record-links";
import {
  formatTicketId,
  getTicketSlaStatus,
  ticketPriorityTones,
  ticketStatusTones,
  ticketTypeLabels,
} from "@/lib/tickets";
import { TicketStatusControl } from "@/components/tickets/ticket-status-control";
import { TicketPriorityControl } from "@/components/tickets/ticket-priority-control";
import { AssignTicketButton } from "@/components/tickets/assign-ticket-button";
import { CommentThread } from "@/components/tickets/comment-thread";
import { TicketEmails } from "@/components/tickets/ticket-emails";
import { KabirSummary, KabirTriage, SolvedBeforeCard } from "@/components/tickets/kabir-ticket";
import { TicketGuideCard } from "@/components/tickets/ticket-guide";
import { kabirForTicket, kabirTriage, ticketSolvedBefore } from "@/actions/ticket-kabir";
import { ticketGuide, ticketGuideLike } from "@/actions/ticket-guides";
import { DeleteTicketButton } from "@/components/tickets/delete-ticket-button";
import { TicketSenderContact } from "@/components/tickets/ticket-sender-contact";
import { ContactName } from "@/components/contacts/contact-card";
import { TicketPanes, TicketPriorityChips, TicketReplyBar } from "@/components/tickets/ticket-phone";
import { PANE_CLASS } from "@/components/tickets/ticket-panes";
import { TicketPhoneThread } from "@/components/tickets/ticket-phone-thread";
import { NOT_ASSIGNED_YET, NOT_THE_AGENT } from "@/lib/tickets/who-updates";
import { ticketEmails } from "@/actions/support-mail";
import { MoreHorizontal } from "lucide-react";
import { TaskList } from "@/components/tasks/task-list";
import { CategoryChip } from "@/components/customers/category-chip";
import { companiesOutOfReach } from "@/lib/companies/out-of-reach";
import { getWording } from "@/lib/terms/server";
import { slot } from "@/lib/terms/dictionary";

/**
 * A ticket's full detail — SLA state, assignment, and the comment thread. Rendered on its own
 * page and again inside the Tickets split view.
 */
export async function TicketDetail({ id }: { id: string }) {
  const sessionUser = await currentUser();
  const userId = sessionUser!.id;
  const calendarEnabled = await isModuleEnabled("calendar");
  const canScheduleMeetings = calendarEnabled && (await hasEffectivePermission(userId, "meetings.schedule"));
  const [ticket, users, canDelete, tasksEnabled, canDeleteAnyTask, clock, w] = await Promise.all([
    getTicket(id),
    listSupportAgents(),
    // The super admin's alone (src/actions/ticket.ts deleteTicket).
    actingAsSuperAdmin(userId),
    isModuleEnabled("tasks"),
    accessLevel(userId, "tasks", "delete").then((level) => level === "ALL"),
    workspaceClock(),
    getWording(),
  ]);
  if (!ticket) notFound();

  const [tasks, assignableUsers, outOfReach] = await Promise.all([
    tasksEnabled ? listTasks({ ticketId: id }) : Promise.resolve([]),
    tasksEnabled ? listAssignableUsers() : Promise.resolve([]),
    companiesOutOfReach(userId, [ticket.company.id]),
  ]);
  const companyShut = outOfReach.length > 0;
  // Status and priority are its agent's, or the super admin's, to change (owner, 30 Nov 2026 — src/lib/tickets/who-updates.ts).
  const updateLocked = ticket.assignedTo?.id === userId || canDelete ? null : ticket.assignedTo ? NOT_THE_AGENT : NOT_ASSIGNED_YET;

  const sla = getTicketSlaStatus(ticket.priority, ticket.status, ticket.createdAt, clock);
  // The phone's one conversation needs the emails beside the comments (TicketEmails reads them again for wider screens).
  const [thread, kabir, triage, solved, guide, guideLike] = await Promise.all([
    ticketEmails(ticket.id),
    kabirForTicket(ticket.id),
    kabirTriage(ticket.id),
    ticketSolvedBefore(ticket.id),
    ticketGuide(ticket.id),
    ticketGuideLike(ticket.id),
  ]);
  const replyTo = thread && thread.mayReply && thread.canReply ? thread.replyTo : null;

  // Calling the customer about a ticket is its agent's, and anybody's given "Call the customer from any ticket"
  // (owner, 3 Dec 2026).
  const mayCall = ticket.assignedTo?.id === userId || (await hasEffectivePermission(userId, "tickets.callAny"));
  const callButton = mayCall && (
    <CallButton
      companyId={ticket.company.id}
      companyName={ticket.company.name}
      ticketId={ticket.id}
      contact={ticket.contact ? { id: ticket.contact.id, name: ticket.contact.name, phone: ticket.contact.phone } : undefined}
    />
  );

  return (
    <div className="@container space-y-6 max-md:space-y-3 max-md:pb-28">
      {/* On a phone (owner, 29 Nov 2026): the number and company, the title, and everything else under ⋯. */}
      <div className="md:hidden">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 truncate text-sm">
            <span className="font-mono font-semibold text-brand">{formatTicketId(ticket.ticketSeq)}</span>
            <span className="text-muted"> · </span>
            <CompanyLink shut={companyShut} href={companyPath(ticket.company.companySeq)} className="text-muted hover:underline">
              {ticket.company.name}
            </CompanyLink>
          </p>
          <details className="relative shrink-0">
            <summary aria-label="More" className="inline-flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg border border-line text-muted [&::-webkit-details-marker]:hidden">
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </summary>
            <div className="absolute right-0 z-20 mt-1 flex w-52 flex-col items-stretch gap-1.5 rounded-xl border border-line bg-surface p-2 shadow-lg">
              {callButton}
              <DomainIntelButton ticketId={ticket.id} />
              {canScheduleMeetings && <ScheduleMeetingButton record={{ kind: "ticket", id: ticket.id }} />}
              {canDelete && <DeleteTicketButton ticketId={ticket.id} ticketSeq={ticket.ticketSeq} redirectTo="/tickets" />}
            </div>
          </details>
        </div>
        <h1 className="mt-0.5 text-base font-semibold text-text">{ticket.title}</h1>
        <p className="text-xs text-muted">
          {[ticket.contact?.name, ticketTypeLabels[ticket.ticketType], ticket.companyProduct ? formatOrderId(ticket.companyProduct.orderSeq) : "Free Support"].filter(Boolean).join(" · ")}
        </p>
        <div className="-mx-4 mt-2 flex items-center gap-2 overflow-x-auto px-4 pb-1 [&>*]:shrink-0">
          <TicketStatusControl ticketId={ticket.id} status={ticket.status} locked={updateLocked} />
          <TicketPriorityChips ticketId={ticket.id} priority={ticket.priority} locked={updateLocked} />
          <AssignTicketButton ticketId={ticket.id} assignedTo={ticket.assignedTo} users={users} />
          <Badge tone={sla.tone}>{sla.label}</Badge>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 max-md:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-xl font-semibold text-text">{formatTicketId(ticket.ticketSeq)}</h1>
            <Badge tone={ticketStatusTones[ticket.status]}>{ticket.status.replaceAll("_", " ")}</Badge>
            <Badge tone={ticketPriorityTones[ticket.priority]}>{ticket.priority}</Badge>
            <Badge tone={sla.tone}>{sla.label}</Badge>
          </div>
          <p className="mt-1 text-base font-medium text-text">{ticket.title}</p>
          <p className="mt-1 text-sm text-muted">
            <CompanyLink shut={companyShut} href={companyPath(ticket.company.companySeq)} className="hover:underline">
              {ticket.company.name}
            </CompanyLink>
            <CategoryChip category={ticket.company.customerCategory} className="ml-1.5 align-middle" />
            {/* Whose customer it is, so support knows who to bring in (owner, 2 Dec 2026). */}
            {ticket.company.owner && ` · AM ${ticket.company.owner.name}`}
            {ticket.contact && ` · ${ticket.contact.name}`}
            {" · "}
            {ticketTypeLabels[ticket.ticketType]}
            {" · "}
            {ticket.companyProduct ? formatOrderId(ticket.companyProduct.orderSeq) : "Free Support"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {callButton}
          {/* The customer's domain looked up live — website, registrar, mail, DNS (owner, 2 Nov 2026). */}
          <DomainIntelButton ticketId={ticket.id} />
          {canScheduleMeetings && <ScheduleMeetingButton record={{ kind: "ticket", id: ticket.id }} />}
          {canDelete && <DeleteTicketButton ticketId={ticket.id} ticketSeq={ticket.ticketSeq} redirectTo="/tickets" />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 max-md:hidden">
        <div>
          <div className="mb-1 text-xs uppercase tracking-wide text-subtle">Status</div>
          <TicketStatusControl ticketId={ticket.id} status={ticket.status} locked={updateLocked} />
        </div>
        <div>
          <div className="mb-1 text-xs uppercase tracking-wide text-subtle">Priority</div>
          <TicketPriorityControl ticketId={ticket.id} priority={ticket.priority} locked={updateLocked} />
        </div>
        <div>
          <div className="mb-1 text-xs uppercase tracking-wide text-subtle">Agent</div>
          <AssignTicketButton ticketId={ticket.id} assignedTo={ticket.assignedTo} users={users} />
        </div>
        {updateLocked && <p className="basis-full text-xs text-subtle">{updateLocked}</p>}
      </div>

      <TicketPanes
        tabs={[
          { pane: "conversation", label: "Conversation" },
          ...(tasksEnabled ? [{ pane: "tasks" as const, label: "Tasks", count: tasks.length }] : []),
          ...(calendarEnabled ? [{ pane: "meetings" as const, label: "Meetings" }] : []),
          { pane: "details", label: "Details" },
        ]}
      >
      {/* The phone's conversation: description, emails and comments as one thread, and the reply box at the bottom. */}
      <div className={`md:hidden ${PANE_CLASS.conversation}`}>
        {thread?.newSenders && (
          <div className="mb-3">
            <TicketSenderContact ticketId={ticket.id} companyName={thread.newSenders.companyName} people={thread.newSenders.people} />
          </div>
        )}
        {kabir && (
          <div className="mb-3">
            <KabirSummary ticketId={ticket.id} kabir={kabir} />
          </div>
        )}
        <TicketPhoneThread description={ticket.description} openedBy={ticket.contact?.name ?? ticket.createdBy.name} openedAt={ticket.createdAt} emails={thread?.emails ?? []} comments={ticket.comments} />
        {(thread ? thread.mayReply : true) && <TicketReplyBar ticketId={ticket.id} emailTo={replyTo} />}
      </div>

      <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-3">
        <div className="space-y-6 @3xl:col-span-2 max-md:contents">
          {/* Kabir's summary of a long thread, for whoever picks it up (owner, 29 Nov 2026 — src/lib/tickets/kabir.ts). */}
          {/* Kabir's triage: priority, type and who should take it, from the words and past tickets (phase 3). */}
          {triage && (
            <div className="max-md:hidden">
              <KabirTriage ticketId={ticket.id} triage={triage} />
            </div>
          )}
          {kabir && (
            <div className="max-md:hidden">
              <KabirSummary ticketId={ticket.id} kabir={kabir} />
            </div>
          )}
          <Card className="max-md:hidden">
            <CardHeader className="text-sm font-medium text-text">Description</CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-text">
                {ticket.description || <span className="text-subtle">No description provided.</span>}
              </p>
            </CardContent>
          </Card>

          {/* A guide from a solved ticket's fix, for AI Knowledge (phase 5 — src/lib/tickets/guide.ts). */}
          {guide && (
            <div className={PANE_CLASS.details}>
              <TicketGuideCard ticketId={ticket.id} view={guide} />
            </div>
          )}

          {/* With the customer, by email (src/lib/support-mail) — before Comments, which are the team's own. */}
          <div className="max-md:hidden">
            <TicketEmails ticketId={ticket.id} kabir={kabir} />
          </div>

          <Card className="max-md:hidden">
            <CardHeader className="text-sm font-medium text-text">Comments</CardHeader>
            <CardContent>
              <CommentThread ticketId={ticket.id} comments={ticket.comments} />
            </CardContent>
          </Card>

          {tasksEnabled && (
            <Card className={PANE_CLASS.tasks}>
              <CardHeader className="text-sm font-medium text-text">Tasks</CardHeader>
              <CardContent>
                <TaskList
                  tasks={tasks}
                  users={assignableUsers}
                  currentUserId={userId}
                  canDeleteAny={canDeleteAnyTask}
                  context={{ companyId: ticket.company.id, ticketId: ticket.id }}
                />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6 max-md:contents">
          {calendarEnabled && (
            <div className={PANE_CLASS.meetings}>
              <RecordMeetings record={{ kind: "ticket", id: ticket.id }} viewerId={userId} />
            </div>
          )}

          {/* The closed tickets most like this one, and what closed them (phase 4). */}
          <div className={PANE_CLASS.details}>
            <SolvedBeforeCard rows={solved} guide={guideLike} />
          </div>

          <Card className={PANE_CLASS.details}>
            <CardHeader className="text-sm font-medium text-text">Details</CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">{slot(w, "Company", "company", "{one}")}</span>
                <CompanyLink shut={companyShut} href={companyPath(ticket.company.companySeq)} className="text-text hover:underline">
                  {ticket.company.name}
                </CompanyLink>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">Account manager</span>
                <span className="text-text">{ticket.company.owner?.name ?? "None set"}</span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">{slot(w, "Contact", "contact", "{one}")}</span>
                {/* The contact card, with its email and phone — masked ones behind their eye (owner, 30 Nov 2026). */}
                <span className="text-text">{ticket.contact ? <ContactName id={ticket.contact.id}>{ticket.contact.name}</ContactName> : "—"}</span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">Support type</span>
                <span className="text-text">{ticketTypeLabels[ticket.ticketType]}</span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">{slot(w, "Order", "order", "{one}")}</span>
                {ticket.companyProduct ? (
                  <CompanyLink shut={companyShut} href={`${companyPath(ticket.company.companySeq)}?tab=products`} className="text-text hover:underline">
                    {formatOrderId(ticket.companyProduct.orderSeq)} · {ticket.companyProduct.item.name}
                  </CompanyLink>
                ) : (
                  <span className="text-text">Free Support</span>
                )}
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">Created by</span>
                <span className="text-text">{ticket.createdBy.name}</span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-muted">Created on</span>
                <span className="text-text">{clock.date(ticket.createdAt)}</span>
              </div>
              {ticket.resolvedAt && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-muted">Resolved on</span>
                  <span className="text-text">{clock.date(ticket.resolvedAt)}</span>
                </div>
              )}
              {ticket.closedAt && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-muted">Closed on</span>
                  <span className="text-text">{clock.date(ticket.closedAt)}</span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      </TicketPanes>
    </div>
  );
}
