import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { isModuleEnabled } from "@/actions/module";
import { canViewContacts } from "@/lib/authz/contact-access";
import { listEmailSkips, listEmailSuggestions } from "@/actions/email-contacts";
import { listEmailFills } from "@/actions/email-contact-fills";
import { mailReadingEnabled } from "@/lib/mail-reading/server";
import { ListHeader } from "@/components/ui/list-header";
import { TabNav } from "@/components/ui/tab-nav";
import { SuggestedFromEmail } from "@/components/contacts/suggested-from-email";
import { UpdatedFromEmail } from "@/components/contacts/updated-from-email";

export const metadata = { title: "Contacts from email" };

/**
 * Contacts › Suggested from email (owner, 27 Nov 2026 — src/lib/email-contacts): who wrote to the mailboxes "Contacts from
 * email" reads and isn't a contact yet, with what their signature says — one click to add them. And, beside it, Updated
 * from email (owner, 29 Nov 2026): the contacts it filled, a day at a time, with Undo. For whoever works with contacts;
 * each sees what was read in their own mailbox, an admin everybody's.
 */
export default async function SuggestedFromEmailPage({ searchParams }: { searchParams: Promise<{ view?: string; day?: string }> }) {
  const user = await requireUser();
  if (!(await isModuleEnabled("companies")) || !(await canViewContacts(user.id))) notFound();
  const params = await searchParams;
  const view = params.view === "updated" ? "updated" : "suggested";
  const [list, skips, reading, fills] = await Promise.all([
    listEmailSuggestions(),
    view === "suggested" ? listEmailSkips() : Promise.resolve(null),
    mailReadingEnabled(),
    view === "updated" ? listEmailFills(params.day) : Promise.resolve(null),
  ]);
  if (!list) notFound();
  return (
    <div className="space-y-4">
      <ListHeader
        title="Contacts from email"
        subtitle={
          view === "updated"
            ? "Contacts whose blank phone, designation or LinkedIn an email signature filled — undo any it misread"
            : `${list.total.toLocaleString("en-IN")} waiting — people who wrote to ${list.admin ? "your team" : "you"} and aren't contacts yet, as their email signatures name them`
        }
        actions={
          <Link href="/contacts" className="text-sm text-muted hover:text-text">
            ← Contacts
          </Link>
        }
      />
      <TabNav
        basePath="/contacts/suggested"
        paramName="view"
        activeKey={view}
        tabs={[
          { key: "suggested", label: "Suggested", count: list.total },
          { key: "updated", label: "Updated from email" },
        ]}
      />
      {!reading && (
        <p className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted">
          Reading mailboxes is off. {list.admin ? "Turn it on, and tick “Contacts from email” for each mailbox, in Settings › Deskzo AI › Reading mailboxes." : "An admin turns it on in Settings › Deskzo AI."}
        </p>
      )}
      {view === "updated" && fills ? <UpdatedFromEmail day={fills.day} today={fills.today} rows={fills.rows} admin={fills.admin} /> : <SuggestedFromEmail rows={list.rows} skips={skips} admin={list.admin} />}
    </div>
  );
}
