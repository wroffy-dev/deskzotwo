import { db } from "@/lib/db";
import { deliverNow, emailRouteFor } from "@/lib/marketing/pipeline";
import { escapeHtml } from "@/lib/marketing/html";
import { sendPlatformMail } from "@/lib/platform/mailer";
import { deskzoAllowance, recordDeskzoSend } from "@/lib/documents/deskzo-mail-allowance";
import { senderDisplayName } from "@/lib/documents/mail-route-labels";
import { getOrganisation } from "@/lib/organisation";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { workspaceClock } from "@/lib/time/workspace";
import { issueLeaveLink } from "@/lib/visitors/leaving";

/**
 * The visitor's welcome email at sign-in (owner, 30 Nov 2026: "the welcome email with the sign-out link") — to the
 * address they gave at the tablet: where they are, who they're seeing, their badge number, and a one-time link to sign
 * out when they leave (src/lib/visitors/leaving.ts), good that day only.
 *
 * It goes as the invitation does (src/lib/visitors/invite-mail.ts): the company's own mail server when one carries
 * transactional mail, else Deskzo's inside the host's daily allowance — no host and no company mail server, no email.
 * Replies go to the host. Never holds up the sign-in: any failure is logged and the visitor is in all the same.
 */

let testMailer: ((mail: { to: string; subject: string; text: string; html: string; replyTo: string | null; link: string }) => Promise<void>) | null = null;
export function setWelcomeTestMailer(fn: typeof testMailer): void {
  testMailer = fn;
}

export type WelcomeResult = { sent: true; to: string } | { sent: false; reason: string };

export async function emailVisitorWelcome(entryId: string): Promise<WelcomeResult> {
  try {
    const e = await db.visitorEntry.findUnique({
      where: { id: entryId },
      select: { name: true, email: true, badgeNo: true, checkedInAt: true, kiosk: { select: { name: true } }, host: { select: { id: true, name: true, email: true } }, department: { select: { name: true } } },
    });
    const to = e?.email?.trim();
    if (!e || !to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { sent: false, reason: "no email address" };

    const route = testMailer ? true : await emailRouteFor("TRANSACTIONAL");
    if (!route && !e.host) return { sent: false, reason: "no mail server and no host's allowance" };
    if (!route && e.host && (await deskzoAllowance(e.host.id)).left < 1) return { sent: false, reason: "the host's allowance is used up" };

    const token = await issueLeaveLink(entryId);
    if (!token) return { sent: false, reason: "not migrated yet" };
    const link = `${await tenantOrigin()}/kiosk/leave/${token}`;

    const [org, clock] = await Promise.all([getOrganisation(), workspaceClock()]);
    const business = org.tradeName || org.legalName || "our office";
    const first = e.name.trim().split(/\s+/)[0] ?? e.name;
    const seeing = e.host ? e.host.name : e.department ? `the ${e.department.name} team` : null;
    const at = clock.time(e.checkedInAt);
    const subject = `You're signed in at ${business}${e.badgeNo ? ` — badge #${e.badgeNo}` : ""}`;
    const text = [
      `Hello ${first},`,
      ``,
      `You signed in at ${e.kiosk?.name ?? business} at ${at}${seeing ? ` to see ${seeing}` : ""}.${e.badgeNo ? ` Your visitor badge is #${e.badgeNo}.` : ""}`,
      ``,
      `When you leave, sign out here: ${link}`,
      `Or tap "Leaving? Sign out" on the tablet at reception. The link works today only.`,
      ``,
      `Thank you for visiting ${business}.`,
    ].join("\n");
    const html = [
      `<p>Hello ${escapeHtml(first)},</p>`,
      `<p>You signed in at ${escapeHtml(e.kiosk?.name ?? business)} at <strong>${escapeHtml(at)}</strong>${seeing ? ` to see ${escapeHtml(seeing)}` : ""}.</p>`,
      e.badgeNo ? `<p style="margin:12px 0;font:600 24px/1.2 Arial,sans-serif;color:#0f172a">Badge #${e.badgeNo}</p>` : "",
      `<p>When you leave, sign out with one tap:</p>`,
      `<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;padding:12px 20px;font:600 15px Arial,sans-serif">Sign me out</a></p>`,
      `<p style="color:#64748b;font-size:13px">Or tap "Leaving? Sign out" on the tablet at reception. The link works today only, for this visit.</p>`,
      `<p>Thank you for visiting ${escapeHtml(business)}.</p>`,
    ].join("\n");
    const replyTo = e.host?.email || null;

    if (testMailer) {
      await testMailer({ to, subject, text, html, replyTo, link });
    } else if (route) {
      const sent = await deliverNow({ to, toName: e.name, fromName: business, replyTo, subject, html, text }, "TRANSACTIONAL", { delivering: true });
      if (!sent.ok) return { sent: false, reason: sent.error };
    } else {
      await sendPlatformMail({ type: "DOCUMENTS", to, fromName: `${senderDisplayName(e.host!.name, business)} via Deskzo`, ...(replyTo ? { replyTo } : {}), subject, text, html, logSubject: "A workspace's visitor welcome" });
      await recordDeskzoSend(e.host!.id, null, 1);
    }
    await db.visitorExit.update({ where: { entryId }, data: { emailedAt: new Date() } }).catch(() => undefined);
    return { sent: true, to };
  } catch (err) {
    console.warn("[visitors] the welcome email didn't go", err instanceof Error ? err.message : err);
    return { sent: false, reason: err instanceof Error ? err.message : String(err) };
  }
}
