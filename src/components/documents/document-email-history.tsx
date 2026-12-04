import { Mail } from "lucide-react";
import { listDocumentEmails } from "@/actions/document-mail";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * Every time this document was emailed from here, one line per send: when, who sent it, from which
 * mailbox, and to whom — including the ones that failed, with why. Nothing is shown until the first
 * send, so an unsent document carries no empty box.
 */
export async function DocumentEmailHistory({ documentId }: { documentId: string }) {
  const rows = await listDocumentEmails(documentId);
  if (rows.length === 0) return null;
  const clock = await workspaceClock();

  // One send reaches several people; they are one line here, as they were one email.
  const sends = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.createdAt}|${r.subject}|${r.status}|${r.channel}`;
    sends.set(key, [...(sends.get(key) ?? []), r]);
  }
  const whatsapp = rows.some((r) => r.channel === "WHATSAPP");
  const texted = rows.some((r) => r.channel === "SMS");
  const emailed = rows.some((r) => r.channel !== "WHATSAPP" && r.channel !== "SMS");
  // "Emailed", "Emailed and sent on WhatsApp", "Emailed, sent on WhatsApp and sent by SMS"…
  const ways = [emailed ? "emailed" : null, whatsapp ? "sent on WhatsApp" : null, texted ? "sent by SMS" : null].filter((w): w is string => !!w);
  const said = ways.length > 1 ? `${ways.slice(0, -1).join(", ")} and ${ways[ways.length - 1]}` : (ways[0] ?? "emailed");
  const heading = said[0].toUpperCase() + said.slice(1);
  // WhatsApp's own receipts move these on (src/lib/inbox/server.ts `applyCampaignStatus`): delivered, then read.
  const SEEN: Record<string, string> = { DELIVERED: "Delivered", OPENED: "Read", CLICKED: "Read" };

  return (
    <Card className="mt-4">
      <CardHeader className="flex items-center gap-2">
        <Mail className="h-4 w-4 text-brand" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-text">{heading}</h2>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y divide-line">
          {[...sends.values()].map((group) => {
            const first = group[0];
            const failed = first.status === "FAILED";
            const onWhatsApp = first.channel === "WHATSAPP";
            const byPhone = onWhatsApp || first.channel === "SMS";
            return (
              <li key={first.id} className="px-5 py-3 text-sm">
                <p className="text-text">
                  {failed ? <span className="font-medium text-danger">Not sent</span> : <span className="font-medium">{onWhatsApp ? "WhatsApp" : first.channel === "SMS" ? "SMS" : "Sent"}</span>} to{" "}
                  {byPhone
                    ? group.map((r) => `${r.contact?.name ?? "a number"}${r.toPhone ? ` (ending ${r.toPhone})` : ""}`).join(", ")
                    : group.map((r) => (r.contact?.name ? `${r.contact.name} <${r.toEmail}>` : r.toEmail)).join(", ")}
                  {onWhatsApp && SEEN[first.status] && <span className="ml-2 rounded-full bg-success-bg px-2 py-0.5 text-[11px] text-success">{SEEN[first.status]}</span>}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {clock.dateTime(first.sentAt ?? first.createdAt)}
                  {first.sentBy?.name ? ` · by ${first.sentBy.name}` : ""}
                  {first.fromEmail ? ` · from ${first.fromEmail}` : ""}
                </p>
                {failed && first.error && <p className="mt-0.5 text-xs text-danger">{first.error}</p>}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
