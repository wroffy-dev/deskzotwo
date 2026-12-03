/**
 * Email follow-ups (owner, 27 Nov 2026: "3, 5, 7 good to go" — src/lib/email-followups): the pure part, no database.
 *
 *   · `deliveryNotice` — a bounce ("Undeliverable", "Delivery Status Notification (Failure)", "Mail delivery failed") and
 *     the addresses that failed for good: never a delay, a full mailbox, or mail refused as spam or by policy. Read from the
 *     notice's own words only, cut where the original email is quoted back — whoever was copied on it got it.
 *   · `leftCompanyHint` — an auto-reply from a contact saying they've left, with any other address it gives.
 *   · `needsNoReply` — "Thanks", "Noted", "OK" and nothing asked: no reply waited for.
 *   · `threadKey` — a subject without its "Re:"s, for mail whose provider gives no thread.
 *   · The quote follow-ups' words and when each is due (`dueStep`).
 */

const DAY = 86_400_000;

// ─── Settings' limits ───────────────────────────────────────────────────────────────────────────────────────────────

export const NUDGE_HOURS_MIN = 2;
export const NUDGE_HOURS_MAX = 168;
export const ESCALATE_HOURS_MAX = 336;
export const QUOTE_DAYS_MAX = 30;
export const EXPIRY_DAYS_MAX = 14;
/** A customer's email older than this isn't looked at any more: a reminder a week late helps nobody. */
export const UNANSWERED_WINDOW_DAYS = 7;

export type FollowUpConfig = {
  unansweredOn: boolean;
  nudgeAfterHours: number;
  escalateAfterHours: number;
  bouncesOn: boolean;
  quotesOn: boolean;
  quoteFirstDays: number;
  quoteSecondDays: number;
  quoteExpiryDays: number;
};

export const DEFAULT_CONFIG: FollowUpConfig = {
  unansweredOn: false,
  nudgeAfterHours: 24,
  escalateAfterHours: 48,
  bouncesOn: false,
  quotesOn: false,
  quoteFirstDays: 3,
  quoteSecondDays: 7,
  quoteExpiryDays: 2,
};

/** Why these settings can't be saved, or null. */
export function configRefusal(c: FollowUpConfig): string | null {
  const whole = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!whole(c.nudgeAfterHours, NUDGE_HOURS_MIN, NUDGE_HOURS_MAX)) return `Remind after: a whole number of hours from ${NUDGE_HOURS_MIN} to ${NUDGE_HOURS_MAX}.`;
  if (!whole(c.escalateAfterHours, 0, ESCALATE_HOURS_MAX)) return `Tell their manager after: a whole number of hours up to ${ESCALATE_HOURS_MAX}, or 0 for never.`;
  if (c.escalateAfterHours !== 0 && c.escalateAfterHours <= c.nudgeAfterHours) return "Their manager is told after the person is reminded — make it more hours than the reminder.";
  if (!whole(c.quoteFirstDays, 0, QUOTE_DAYS_MAX) || !whole(c.quoteSecondDays, 0, QUOTE_DAYS_MAX)) return `Quote follow-ups: a whole number of days up to ${QUOTE_DAYS_MAX}, or 0 for none.`;
  if (c.quoteFirstDays && c.quoteSecondDays && c.quoteSecondDays <= c.quoteFirstDays) return "The second quote follow-up comes after the first — make it more days.";
  if (!whole(c.quoteExpiryDays, 0, EXPIRY_DAYS_MAX)) return `Before it expires: a whole number of days up to ${EXPIRY_DAYS_MAX}, or 0 for none.`;
  if (c.quotesOn && !c.quoteFirstDays && !c.quoteSecondDays && !c.quoteExpiryDays) return "Quote follow-ups are on with no follow-up set — give at least one a number of days.";
  return null;
}

// ─── Addresses ──────────────────────────────────────────────────────────────────────────────────────────────────────

const ADDRESS = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Mail servers' own addresses — never a person. */
const DAEMON_LOCAL = /^(?:mailer[-_]?daemon|mail[-_]?daemon|postmaster|microsoftexchange[0-9a-f]*|mail[-_]?delivery(?:[-_]?(?:system|subsystem))?|mdaemon|bounces?(?:[-+].*)?|no[-_]?reply|noreply|do[-_]?not[-_]?reply)$/i;

const domainOf = (a: string) => a.slice(a.lastIndexOf("@") + 1);

/** Every address in a text, lower case, once each, in order. */
export function addressesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(ADDRESS)) {
    const a = m[0].toLowerCase().replace(/\.+$/, "");
    // An image's file name in a signature ("logo@2x.png") isn't an address.
    if (/\.(png|jpe?g|gif|svg|webp|bmp)$/.test(a)) continue;
    if (!out.includes(a)) out.push(a);
  }
  return out;
}

/** Somebody's address — not ours, not the mailbox's, not a mail server's. */
function somebodyElse(a: string, ctx: { mailbox: string; ours: Set<string>; not?: string[] }): boolean {
  if (a === ctx.mailbox || ctx.not?.includes(a)) return false;
  if (ctx.ours.has(domainOf(a))) return false;
  if (DAEMON_LOCAL.test(a.slice(0, a.lastIndexOf("@")))) return false;
  // Microsoft's and Google's own relays, named in a bounce's hops.
  if (/(?:^|\.)(?:outlook\.com|protection\.outlook\.com|prod\.outlook\.com|exchangelabs\.com|google\.com|googlemail\.com)$/.test(domainOf(a)) && !/^(?:outlook\.com|googlemail\.com)$/.test(domainOf(a))) return false;
  return true;
}

// ─── Bounces ────────────────────────────────────────────────────────────────────────────────────────────────────────

const BOUNCE_SUBJECT =
  /^\s*(?:undeliverable|undelivered|delivery (?:status notification|failure|failed|has failed|notification|incomplete)|mail delivery (?:failed|failure|subsystem|system)|returned mail|failure notice|non-?delivery|message (?:not delivered|delivery failure|could not be delivered|undeliverable)|could not deliver|address not found|delivery to the following recipient)/i;
const BOUNCE_SENDER_NAME = /^(?:mail delivery (?:system|subsystem)|microsoft outlook|postmaster|mail administrator|mailer-daemon|mail delivery service)\b/i;
/** A delay or a warning: it's still being tried. */
const NOT_YET = /\b(?:delay(?:ed)?|deferred|warning|will (?:be )?retr(?:y|ied)|still trying|transient|temporar(?:y|ily))\b/i;
/** The address itself doesn't work — what makes a bounce one to act on. */
const ADDRESS_GONE =
  /(?:\b5\.1\.\d+\b|\b5\.4\.[14]\b|user unknown|unknown user|no such (?:user|recipient|mailbox|address|person)|address not found|(?:couldn'?t|could not|can'?t|cannot) be found|does ?n[o']?t exist|recipient not found|recip(?:ient)?notfound|mailbox (?:is )?(?:unavailable|not found|does not exist|disabled|inactive|deleted)|invalid (?:recipient|address|mailbox)|recipient address rejected|no mailbox|is not a valid|account (?:has been |is )?(?:disabled|deactivated|suspended|closed|inactive|deleted)|unrouteable|domain not found|host or domain name not found|no longer (?:active|valid|in use|available)|unable to receive mail)/i;
/** Where the notice quotes the original email back — the people copied on it aren't the ones it failed for. */
const ORIGINAL =
  /^\s*(?:-{2,}\s*(?:original message|forwarded message|this is a copy of the message|below this line is a copy)|original message headers|message hops|-{2,}\s*message hops|from:\s.+\n\s*(?:sent|date):)/im;
/** "The following addresses failed:" and the lines after it. */
const LIST_LEADS = /(?:delivery to the following recipients? failed(?: permanently)?|delivery has failed to these recipients or groups|the following address(?:\(es\)|es)? failed|following recipients? (?:could not|couldn'?t) be reached|could not be delivered to the following recipients?|the following recipients? (?:could not|couldn'?t) be delivered|following message to)\s*:?/gi;
// Each takes the address whole — `addressesIn` trims what follows it (a full stop, a bracket).
const NAMED = [
  /(?:wasn'?t|was not|couldn'?t be|could not be|not been|not) delivered to\s*<?([^\s<>@]+@[^\s<>,;:)]+)/gi,
  /message to\s*<?([^\s<>@]+@[^\s<>,;:)]+)>?\s*(?:couldn'?t|could not|can'?t|cannot) be delivered/gi,
  /(?:final|original)-recipient:\s*rfc822;\s*<?([^\s<>@]+@[^\s<>,;:)]+)/gi,
  /recipient address:\s*<?([^\s<>@]+@[^\s<>,;:)]+)/gi,
  /^\s*<([^\s<>@]+@[^\s<>]+)>:\s/gim,
];

export type DeliveryNotice = { failed: string[]; why: string };

/**
 * A bounce whose addresses don't work, and which — or null: not a bounce, only a delay, or a failure that isn't about
 * the address (a full mailbox, spam, a size limit, a policy). The sender has to be a mail server and the subject a
 * bounce's, both.
 */
export function deliveryNotice(mail: { fromEmail: string; fromName: string | null; subject: string; text: string }, ctx: { mailbox: string; ours: Set<string> }): DeliveryNotice | null {
  const from = mail.fromEmail.toLowerCase();
  const local = from.slice(0, from.lastIndexOf("@"));
  const fromServer = DAEMON_LOCAL.test(local) || BOUNCE_SENDER_NAME.test(mail.fromName ?? "");
  if (!fromServer || !BOUNCE_SUBJECT.test(mail.subject) || NOT_YET.test(mail.subject)) return null;
  const text = mail.text.replace(/\r\n?/g, "\n");
  const cut = ORIGINAL.exec(text);
  const own = cut ? text.slice(0, cut.index) : text;
  const gone = ADDRESS_GONE.exec(own);
  if (!gone) return null;

  const found: string[] = [];
  const take = (s: string) => {
    for (const a of addressesIn(s)) if (somebodyElse(a, { ...ctx, not: [from] }) && !found.includes(a)) found.push(a);
  };
  for (const re of NAMED) for (const m of own.matchAll(re)) take(m[1] ?? "");
  for (const m of own.matchAll(LIST_LEADS)) {
    // The lines after it, up to the first blank line once something was there.
    const after = own.slice(m.index! + m[0].length).split("\n");
    const lines: string[] = [];
    for (const line of after.slice(0, 8)) {
      if (!line.trim()) {
        if (lines.length) break;
        continue;
      }
      lines.push(line);
    }
    take(lines.join("\n"));
  }
  if (!found.length) return null;
  // Why, for the contact's record: the mail server's own answer ("550 5.1.1 …") where it's given, else the line that said so.
  const smtp = /\b5\d\d[ -]#?5\.\d{1,3}\.\d{1,3}\b[^\n]*/.exec(own);
  const lineStart = own.lastIndexOf("\n", gone.index) + 1;
  const lineEnd = own.indexOf("\n", gone.index);
  const said = smtp ? smtp[0] : own.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
  const why = said.replace(/[*'"]+/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  return { failed: found.slice(0, 10), why };
}

// ─── Somebody who has left ──────────────────────────────────────────────────────────────────────────────────────────

const AUTO_REPLY_SUBJECT = /^\s*(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response|responder|antwort)|out of (?:the )?office|ooo\b|away from (?:the )?office|autoreply|i am away|i'm away|no longer with|not with [^:]+ any ?more|left the company)/i;
const LEFT =
  /(?:\b(?:is|am|are) no longer (?:with|at|employed (?:with|by|at)|working (?:with|at|for)|part of|associated with)\b|\b(?:has|have) (?:now )?left (?:the |our )?(?:company|organi[sz]ation|firm|team|business)\b|\b(?:has|have) moved on from\b|\bleft the (?:company|organi[sz]ation|firm)\b|\b(?:this|my) (?:mail ?box|e-?mail(?: address| id| account)?|account) (?:is|has been|will be) (?:no longer|not) (?:monitored|active|in use|checked|valid)\b|\b(?:this|my) (?:mail ?box|e-?mail(?: address| id)?|account) (?:is|has been) (?:deactivated|disabled|closed|discontinued)\b|\bno longer (?:works?|working) (?:here|at|with|for)\b|\blast (?:working )?day (?:was|at|with)\b|\bnot (?:with|at|part of) [^.\n]{1,60} any ?more\b)/i;

/**
 * An auto-reply saying its sender has left: the sentence that said so, and the other addresses it gives ("please write to
 * …"). Only an auto-reply — a person writing that a colleague left is about somebody else, and isn't guessed at.
 */
export function leftCompanyHint(mail: { fromEmail: string; subject: string; text: string }, ctx: { mailbox: string; ours: Set<string> }): { said: string; others: string[] } | null {
  if (!AUTO_REPLY_SUBJECT.test(mail.subject)) return null;
  const text = mail.text.replace(/\r\n?/g, "\n").slice(0, 4000);
  const cut = ORIGINAL.exec(text);
  const own = cut ? text.slice(0, cut.index) : text;
  const hit = LEFT.exec(own);
  if (!hit) return null;
  // The sentence it's in.
  const before = own.slice(0, hit.index);
  const start = Math.max(before.lastIndexOf(". "), before.lastIndexOf("\n"), before.lastIndexOf("! ")) + 1;
  const rest = own.slice(hit.index);
  const endAt = rest.search(/[.!](?:\s|$)|\n/);
  const said = (before.slice(start) + (endAt < 0 ? rest : rest.slice(0, endAt + 1))).replace(/\s+/g, " ").trim().slice(0, 240);
  const from = mail.fromEmail.toLowerCase();
  const others = addressesIn(own).filter((a) => somebodyElse(a, { mailbox: ctx.mailbox, ours: ctx.ours, not: [from] }));
  return { said, others: others.slice(0, 5) };
}

// ─── Does it wait for a reply ───────────────────────────────────────────────────────────────────────────────────────

const THANKS = /^(?:(?:hi|hello|dear|hey)\b[^\n,.!]{0,40}[,.!]?\s*)?(?:many thanks|thanks a lot|thank you(?: so much| very much)?|thanks|thx|tnx|ty|noted|well noted|received(?: with thanks)?|well received|ok(?:ay|k)?|sure|great|done|got it|will do|perfect|fine|acknowledged|cheers|appreciated|much appreciated)\b/i;
const ASKS = /\?|\b(?:please|pls|plz|kindly|could you|can you|would you|let me know|let us know|share|send|need|require|confirm|update|advise|revert|call me|when can|what is|how much)\b/i;

/** A thank-you or an OK with nothing asked — nobody waits for an answer to it. `top`: the email without what it quotes. */
export function needsNoReply(top: string): boolean {
  const paragraphs = top.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const first = paragraphs[0] ?? "";
  if (!first) return true;
  const firstLine = first.split("\n")[0]!.trim();
  if (!THANKS.test(firstLine)) return false;
  // The opening paragraph, without the sign-off's name lines after it.
  const opening = first.split("\n").slice(0, 2).join(" ");
  if (ASKS.test(opening) || opening.split(/\s+/).length > 16) return false;
  // Anything after it that asks is a request after all ("Thanks. Can you also…" in its own paragraph).
  return !paragraphs.slice(1, 3).some((p) => p.length < 300 && /\?|\b(?:please|kindly|could you|can you)\b/i.test(p));
}

/** A subject without its "Re:"s and "Fwd:"s, lower case — the thread, when the provider gives no id. */
export function threadKey(subject: string): string {
  return subject
    .toLowerCase()
    .replace(/^\s*(?:(?:re|fw|fwd|aw|wg|sv|antw|tr)\s*(?:\[\d+\])?\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ─── Quote follow-ups ───────────────────────────────────────────────────────────────────────────────────────────────

export type QuoteStep = 1 | 2 | 3;
export const QUOTE_STEPS: QuoteStep[] = [1, 2, 3];
export const QUOTE_STEP_LABELS: Record<QuoteStep, string> = { 1: "First follow-up", 2: "Second follow-up", 3: "Before it expires" };
export const QUOTE_STATUS_LABELS: Record<string, string> = { WAITING: "Waiting for you", SENT: "Sent", SKIPPED: "Not sent" };

/**
 * Which follow-up is due now, or null. The latest one due wins — a quote switched on late gets its second follow-up, not
 * its first and then its second — and none comes after the last made, nor once it has expired.
 */
export function dueStep(q: { emailedAt: Date; validUntil: Date | null; today: Date; now: Date; made: ReadonlySet<number>; firstDays: number; secondDays: number; expiryDays: number }): QuoteStep | null {
  if (q.validUntil && q.validUntil.getTime() < q.today.getTime()) return null;
  const since = (q.now.getTime() - q.emailedAt.getTime()) / DAY;
  if (q.made.has(3)) return null;
  if (q.expiryDays > 0 && q.validUntil && since >= 1 && Math.round((q.validUntil.getTime() - q.today.getTime()) / DAY) <= q.expiryDays) return 3;
  if (q.made.has(2)) return null;
  if (q.secondDays > 0 && since >= q.secondDays) return 2;
  if (q.made.has(1)) return null;
  if (q.firstDays > 0 && since >= q.firstDays) return 1;
  return null;
}

/** The follow-up's words, the salesperson's to change before it goes. */
export function quoteFollowUpBody(step: QuoteStep, v: { names: string; label: string; number: string; sentOn: string; validUntil: string | null; senderName: string }): string {
  const hi = `Hi ${v.names || "there"},`;
  const what = `our ${v.label.toLowerCase()} ${v.number}`;
  const lines =
    step === 1
      ? [`I wanted to check that ${what} reached you, and whether you have any questions about it.`, "I'd be glad to walk you through it, or to change anything you need."]
      : step === 2
        ? [`Following up on ${what}, sent on ${v.sentOn}. Have you had a chance to look at it?`, "If it helps, we could go over it together on a short call — just let me know a time that suits you."]
        : [
            `A quick note that ${what} is valid until ${v.validUntil ?? "soon"}.`,
            "If you'd like to go ahead, or need more time or any changes, just reply to this email and I'll take care of it.",
          ];
  return [hi, ...lines, `Regards,\n${v.senderName}`].join("\n\n");
}
