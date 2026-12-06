import { workspacePack } from "@/lib/country-pack";
import type { NotificationType } from "@prisma/client";

/**
 * Every notification type, in words somebody can make a decision about.
 *
 * The enum has thirty-nine values with names like `REGULARISATION_DECIDED`. A preferences screen
 * that lists those is a screen nobody uses: the names are ours, the grouping is alphabetical by
 * accident, and there is no way to tell which ones matter. So each is given a label, a sentence
 * saying when it fires, and a group — and `check:notifications` asserts the registry covers the
 * enum exactly, so a type added next year cannot quietly go missing from the screen.
 *
 * ## `alwaysOn`
 *
 * A few cannot be switched off, and the list is deliberately short. They are the ones whose whole
 * purpose is that somebody is told whether or not they want to be: a security alert, and the two
 * that say somebody opened a credential you are responsible for. Access nobody is told about is
 * access nobody reviews, and an opt-out would make that true by choice rather than by accident.
 */

export type NotificationGroupKey =
  | "work"
  | "sales"
  | "support"
  | "money"
  | "people"
  | "security"
  | "customers";

export const NOTIFICATION_GROUPS: { key: NotificationGroupKey; label: string; blurb: string }[] = [
  { key: "work", label: "My work", blurb: "Tasks, callbacks and reminders addressed to you." },
  { key: "sales", label: "Sales", blurb: "Leads, orders and renewals." },
  { key: "support", label: "Support", blurb: "Tickets and the customers behind them." },
  { key: "money", label: "Money", blurb: "Expenses, and the payments clients promised." },
  { key: "people", label: "People", blurb: "Leave, attendance, letters and the office calendar." },
  { key: "customers", label: "Customers", blurb: "Feedback, forms and the customer portal." },
  { key: "security", label: "Security", blurb: "Who opened what. Mostly not optional." },
];

export type NotificationDefinition = {
  type: NotificationType;
  label: string;
  /** When it fires, in one sentence. */
  when: string;
  group: NotificationGroupKey;
  /** Cannot be switched off. Keep this list short — see the note above. */
  alwaysOn?: boolean;
  /** Only in workspaces in these countries — a GST or TDS filing is India's (owner, 14 Nov 2026). */
  countries?: readonly string[];
};

/** Whether a kind of notice is offered in this workspace's country. */
export function offeredHere(d: NotificationDefinition): boolean {
  return !d.countries || d.countries.includes(workspacePack().country);
}

export const NOTIFICATION_CATALOGUE: NotificationDefinition[] = [
  // ─── My work ────────────────────────────────────────────────────────────────────────────────
  { type: "TASK_ASSIGNED", label: "A task is assigned to me", when: "Somebody puts a task in your name.", group: "work" },
  { type: "TASK_DUE", label: "A task is due", when: "One of your tasks reaches its due date.", group: "work" },
  { type: "TASK_OVERDUE", label: "A task is overdue", when: "A due date passes with the task still open.", group: "work" },
  { type: "TASK_COMMENT", label: "A comment on my task", when: "Somebody comments on a task you made or that is yours.", group: "work" },
  { type: "TASK_REMINDER", label: "A task reminder", when: "A reminder you set on a task comes round — once, or every hour, day or week until it's done.", group: "work" },
  { type: "CALLBACK_DUE", label: "A callback is due", when: "A time you promised to ring somebody back arrives.", group: "work" },
  { type: "NOTE_REMINDER", label: "A note reminder", when: "A sticky note you set a reminder on comes round.", group: "work" },
  { type: "MEETING_SOON", label: "A meeting is about to start", when: "A meeting in your connected calendar starts within ten minutes.", group: "work" },
  { type: "SURVEY_ASSIGNED", label: "A form to fill in", when: "HR aims a form or poll at you.", group: "work" },
  { type: "VISITOR_ARRIVED", label: "A visitor is at reception", when: "Somebody signs in at the front desk asking for you, and when they sign themselves out.", group: "work" },
  { type: "WORKFLOW_MESSAGE", label: "A workflow tells me something", when: "A step in one of the workspace's workflows sends you a message.", group: "work" },
  { type: "WORKFLOW_PAUSED", label: "My workflow paused itself", when: "A workflow you own stops on its own: it failed twenty times in a row, or its owner left.", group: "work" },
  { type: "AUTOMATE_STEPS", label: "Automate steps run low", when: "Four fifths of this month's workflow steps are used, or all of them — for whoever manages the workspace's settings.", group: "work" },
  { type: "VISITOR_EXPECTED", label: "A visitor is expected", when: "A visitor you invited is due shortly, or somebody adds one in your name.", group: "work" },
  { type: "REPORT_SHARED", label: "A report is shared with me", when: "Somebody shares a report from Reporting & Analytics with you or your department, or lets you edit it.", group: "work" },
  { type: "REPORT_ACCESS_REQUESTED", label: "Somebody asks to open my report", when: "Somebody a report of yours was shared with can't open what it reads, and asks you for access.", group: "work" },

  // ─── Sales ──────────────────────────────────────────────────────────────────────────────────
  { type: "LEAD_ASSIGNED", label: "A lead is assigned to me", when: "A lead is put in your name.", group: "sales" },
  { type: "LEAD_STATUS_CHANGED", label: "A lead moves stage", when: "One of your leads is won, lost or moved along.", group: "sales" },
  { type: "LEAD_ACTIVITY", label: "Activity on my lead", when: "Somebody logs a call, note or meeting against your lead.", group: "sales" },
  { type: "CARD_SHARED_BACK", label: "Somebody shares their details from my card", when: "A person you gave your digital card to sends you their name and number. With the CRM on, you get the lead instead.", group: "sales" },
  { type: "CARD_CHANGED", label: "My digital card is changed", when: "Whoever manages cards changes the design yours is drawn from — its look, what it shows, or its links.", group: "sales" },
  { type: "ACCOUNT_MANAGER_ASSIGNED", label: "I am made account manager", when: "A company is assigned to you.", group: "sales" },
  { type: "CALLER_ASSIGNED", label: "A calling list is assigned", when: "Companies are allocated to you to ring.", group: "sales" },
  { type: "ORDER_STATUS_CHANGED", label: "An order changes status", when: "An order you raised or watch is approved, processed or fulfilled.", group: "sales" },
  { type: "ORDER_WATCHER_ADDED", label: "I am added to an order", when: "Somebody adds you as a watcher.", group: "sales" },
  { type: "DOCUMENT_APPROVAL_REQUESTED", label: "A document needs my approval", when: "Somebody submits a quotation or invoice you are an approver for. Never for your own — nobody approves what they submitted.", group: "sales" },
  { type: "PROFORMA_ISSUED", label: "A proforma on my deal is issued", when: "Somebody else — usually accounts — issues a proforma invoice you're the salesperson on, ready to send to the client.", group: "sales" },
  { type: "DOCUMENT_APPROVAL_DECIDED", label: "My document was approved or sent back", when: "An approver signs off something you submitted, or sends it back with a reason.", group: "sales" },
  { type: "NOTIFICATION_DIGEST", label: "My morning summary", when: "Each morning, what came in yesterday of the kinds you chose to have in it rather than as they happen.", group: "work" },
  {
    // Owner, 29 Nov 2026 — src/lib/email-contacts/morning.ts.
    type: "CONTACTS_FROM_EMAIL",
    label: "Contacts filled from email",
    when: "Each working morning: the contacts whose phone, designation or LinkedIn were filled from email signatures yesterday, and the new senders waiting to be added.",
    group: "customers",
  },
  { type: "QUOTE_FOLLOW_UP", label: "A follow-up to my quote is ready", when: "A quote you emailed is still open a few days on, or about to expire, and a follow-up is drafted for you to check and send.", group: "sales" },
  { type: "RENEWAL_EXPIRING", label: "A renewal is coming up", when: "A subscription on your accounts enters its expiry window.", group: "sales" },
  { type: "WEBSITE_VISIT", label: "Somebody I look after is on the website", when: "A known contact of yours opens a key page of your website — pricing, say. At most twice a day for one person.", group: "sales" },
  { type: "VISIT_SCHEDULED", label: "A visit is scheduled", when: "A field visit is booked in your name.", group: "sales" },

  // ─── Support ────────────────────────────────────────────────────────────────────────────────
  { type: "TICKET_ASSIGNED", label: "A ticket is assigned to me", when: "A ticket is put in your name.", group: "support" },
  { type: "TICKET_STATUS_CHANGED", label: "A ticket changes status", when: "A ticket you raised or hold is resolved, reopened or closed.", group: "support" },
  { type: "TICKET_COMMENT", label: "Somebody comments on a ticket", when: "A comment is added to a ticket you are on.", group: "support" },
  { type: "TICKET_EMAIL", label: "A customer emails support", when: "An email opens a ticket, answers one you are on, or waits in the Support inbox.", group: "support" },
  { type: "TICKET_SLA_OVERDUE", label: "A ticket breaches its SLA", when: "One of your tickets passes its response or resolution window.", group: "support" },
  { type: "PROJECT_STATUS_CHANGED", label: "A project changes status", when: "A project you are on moves stage.", group: "support" },
  { type: "PROJECT_STAKEHOLDER_ADDED", label: "I am added to a project", when: "Somebody adds you to a project, which is also how you got sight of it.", group: "support" },

  // ─── Money ──────────────────────────────────────────────────────────────────────────────────
  { type: "EXPENSE_SUBMITTED", label: "An expense needs my approval", when: "Somebody who reports to you submits a claim.", group: "money" },
  { type: "EXPENSE_DECIDED", label: "My expense is decided", when: "A claim of yours is approved or rejected.", group: "money" },
  { type: "EXPENSE_REIMBURSED", label: "My expense is paid", when: "A claim of yours is reimbursed.", group: "money" },
  { type: "PAYMENT_PROMISE_BROKEN", label: "A client broke a promise to pay", when: "The date a client promised to pay by passes without the money — on a follow-up you, or somebody who reports to you, logged.", group: "money" },
  { type: "PAYMENT_PROMISES_SUMMARY", label: "Broken promises to pay, once a day", when: "Clients' promised dates passed without the money — one summary a day, for whoever records payments.", group: "money" },
  { type: "RECURRING_DRAFTS_RAISED", label: "Recurring billing raised drafts, once a day", when: "Subscriptions renewed or instalments fell due, and their invoices are waiting as drafts — one notice a day, for whoever issues documents; and on Mondays, the drafts still not issued after three days.", group: "money" },
  { type: "COLLECTIONS_WEEKLY", label: "Arjun's Monday note on collections", when: "On Mondays: last week's payments in, promises kept and broken, chase emails and replies, and who to chase first — for the people chosen in Settings › Deskzo AI.", group: "money" },
  { type: "PAYMENT_FOLLOW_UP_DUE", label: "A payment follow-up is due", when: "The day you planned to chase a client's payment again arrives, when no task reminds you.", group: "money" },
  { type: "PAYMENT_RECEIVED_ONLINE", label: "A client paid online", when: "A client pays an invoice through its pay-now link — for the invoice's salesperson and whoever looks after the account.", group: "money" },
  { type: "AI_CREDITS", label: "Deskzo AI credits run low", when: "Four fifths of this month's AI credits are used, or none are left — for whoever manages the plan and billing.", group: "money" },
  { type: "FILING_DUE", label: "A GST or TDS filing is due", when: "GSTR-1, GSTR-3B, a TDS deposit or a TDS return is due in three days, or was missed yesterday, and nobody has marked it filed — for whoever keeps the books.", group: "money", countries: ["IN"] },
  {
    // Owner, 4 Dec 2026 — src/lib/integrations/health.ts.
    type: "INTEGRATION_PAUSED",
    label: "An integration pauses itself",
    when: "An integration — IndiaMART, JustDial, MSG91, Zapier and the like — failed five times in a row and is resting before it tries again. For whoever manages settings.",
    group: "work",
  },
  { type: "CLOUD_CALLING_ALERT", label: "CallerDesk balance runs low", when: "The business's CallerDesk account is running out of call credits, or its plan is about to end — once a day, for whoever manages settings.", group: "money" },

  // ─── People ─────────────────────────────────────────────────────────────────────────────────
  {
    // Owner, 30 Nov 2026 — src/lib/hr/terminal-watch.ts.
    type: "BIOMETRIC_TERMINAL",
    label: "A biometric terminal is offline",
    when: "A terminal has not checked in for six hours during office hours — its punches aren't reaching Deskzo — and again when it is back. For HR and admins.",
    group: "people",
  },
  { type: "LEAVE_REQUESTED", label: "Leave needs my approval", when: "Somebody who reports to you asks for leave.", group: "people" },
  { type: "LEAVE_DECIDED", label: "My leave is decided", when: "Your leave request is approved or rejected.", group: "people" },
  { type: "HR_DESK_QUESTION", label: "A question for HR from the HR desk", when: "Priya, the HR desk, couldn't answer somebody — or they asked for a person — and passed it to you.", group: "people" },
  { type: "HR_DESK_ANSWERED", label: "HR answered my question", when: "HR answered a question you asked the HR desk.", group: "people" },
  { type: "DESK_REQUEST_NEW", label: "A request comes to my help desk", when: "A colleague asks the desk you work at — or a request is given to you.", group: "work" },
  { type: "DESK_REQUEST_UPDATE", label: "A help desk request is answered or changes", when: "A reply or a change on something you asked a desk for, or on a request you have.", group: "work" },
  { type: "DESK_REQUEST_APPROVAL", label: "A help desk request needs my approval", when: "Somebody who reports to you asks a desk for something you approve first — or a desk asks you to approve one.", group: "work" },
  { type: "DESK_REQUEST_OVERDUE", label: "A help desk request is past its time", when: "A request you have — or one your desk hasn't picked up — passes its reply or fix time.", group: "work" },
  { type: "SMART_LIST_SUBMISSION", label: "An answer to a Smart List's public form", when: "Somebody outside the company answered a public form of a Smart List you built, and it waits for you to accept it.", group: "work" },
  { type: "SMART_LIST_MENTION", label: "I'm mentioned in a Smart List", when: "Somebody wrote @your name in a comment on a row of a Smart List you can open.", group: "work" },
  { type: "SMART_LIST_NEW_MATCHES", label: "Companies join a Smart List", when: "Each morning, for a Smart List you built and asked to be told about: the companies that newly match its filters — a new tag, a lead for its brand.", group: "work" },
  { type: "SMART_LIST_REMINDER", label: "A date coming up in a Smart List", when: "A Smart List's Date column was set to remind you a number of days before a row's date — a renewal, an expiry, a service due.", group: "work" },
  { type: "RESIGNATION_SUBMITTED", label: "Somebody resigns", when: "Somebody who reports to you hands in their resignation — and, for HR, anybody does.", group: "people" },
  { type: "RESIGNATION_DECIDED", label: "My resignation is decided", when: "Your resignation is accepted, with your last working day, or not accepted.", group: "people" },
  { type: "REVIEW_STARTED", label: "A review cycle starts", when: "HR starts a review cycle with you in it — time to set your goals.", group: "people" },
  { type: "REVIEW_SELF_SUBMITTED", label: "Somebody sends their self-assessment", when: "Somebody you review sends their self-assessment — your turn to rate them.", group: "people" },
  { type: "REVIEW_COMPLETED", label: "My review is ready", when: "Your reviewer has rated you and your review is ready to read.", group: "people" },
  { type: "COURSE_ASSIGNED", label: "A course is given to me", when: "HR or your manager gives you a course to take.", group: "people" },
  { type: "REFERRAL_SUBMITTED", label: "Somebody refers a candidate", when: "An employee refers somebody — for whoever runs hiring.", group: "people" },
  { type: "REFERRAL_UPDATED", label: "My referral moves on", when: "Somebody you referred is offered a role, accepts, joins, or is closed.", group: "people" },
  { type: "LOAN_REQUESTED", label: "Somebody asks for a loan or advance", when: "An employee asks for a loan or a salary advance — for whoever runs payroll.", group: "people" },
  { type: "LOAN_DECIDED", label: "My loan or advance is decided", when: "Your loan or salary advance is approved, with how it is recovered from your pay, or turned down.", group: "people" },
  { type: "REGULARISATION_REQUESTED", label: "Attendance needs my approval", when: "Somebody asks to correct their attendance.", group: "people" },
  { type: "REGULARISATION_DECIDED", label: "My attendance fix is decided", when: "Your correction is approved or rejected.", group: "people" },
  { type: "ATTENDANCE_EXCEPTION_REQUESTED", label: "A clock-in away from the office needs my approval", when: "Somebody asks to clock in or out away from their office's GPS area — for whoever approves attendance exceptions.", group: "people" },
  { type: "ATTENDANCE_EXCEPTION_DECIDED", label: "My clock-in away from the office is decided", when: "Your attendance exception is approved, refused, granted to you, or revoked.", group: "people" },
  { type: "LETTER_ISSUED", label: "A letter or document is issued to me", when: "HR issues you an offer, confirmation or any other letter, or adds a document to your file you can see.", group: "people" },
  { type: "BIRTHDAY_TODAY", label: "Somebody's birthday", when: "A colleague has a birthday today.", group: "people" },
  { type: "WORK_ANNIVERSARY", label: "A work anniversary", when: "A colleague reaches a year with the company.", group: "people" },
  { type: "CHAT_MENTION", label: "Somebody @mentions me in chat", when: "A colleague mentions you in a group chat — even one you have muted. Says who and where, never what.", group: "work" },
  { type: "WISHES", label: "Colleagues wish me", when: "Somebody wishes you on your birthday or work anniversary. One notice for the day, however many wish you.", group: "people" },
  { type: "ACTIVITY_AWARD", label: "Awards and prizes", when: "The fortnight's most active, the month's top sellers, the prizes up for grabs — and a note to you when you win.", group: "people" },
  { type: "HOLIDAY_UPCOMING", label: "A holiday is coming", when: "A company holiday is a few days away.", group: "people" },

  // ─── Customers ──────────────────────────────────────────────────────────────────────────────
  { type: "FEEDBACK_RECEIVED", label: "A customer leaves feedback", when: "A customer answers a feedback request on your account.", group: "customers" },
  { type: "FEEDBACK_SUBMITTED", label: "Feedback about me", when: "Somebody leaves feedback naming you.", group: "customers" },
  { type: "INBOX_MESSAGE", label: "A customer writes in the Customer inbox", when: "A customer writes on your own WhatsApp number or in a conversation you have, or somebody gives you one. Says who, never what.", group: "customers" },
  {
    type: "EMAIL_UNANSWERED",
    label: "A customer's email waits for a reply",
    when: "A customer's email in your mailbox has had no reply for a day — or, for someone who reports to you, for two. Only mailboxes an admin lets Deskzo read for follow-ups.",
    group: "customers",
  },
  {
    type: "CONTACT_EMAIL_PROBLEM",
    label: "A contact's email bounced, or they've left",
    when: "An email to a contact on your account came back undelivered, or their auto-reply says they've left the company.",
    group: "customers",
  },
  { type: "FORM_RESPONSE", label: "Somebody answers a form", when: "A customer answers a form of yours, or replies to an invitation you sent.", group: "customers" },
  { type: "PORTAL_REQUEST", label: "A customer asks for something", when: "A customer raises a renewal, licence or question from their portal.", group: "customers" },

  // ─── Security ───────────────────────────────────────────────────────────────────────────────
  {
    type: "SECURITY_ALERT",
    label: "A security alert",
    when: "The DLP layer sees a screenshot, a refused download or reading that looks like collection.",
    group: "security",
    alwaysOn: true,
  },
  {
    type: "VAULT_CREDENTIAL_OPENED",
    label: "Somebody opens a password I own",
    when: "Any reveal that is not your own, including an admin override.",
    group: "security",
    alwaysOn: true,
  },
  {
    type: "PROJECT_CREDENTIAL_VIEWED",
    label: "Somebody opens a project credential",
    when: "Anyone other than the project manager opens a stored credential.",
    group: "security",
    alwaysOn: true,
  },
  { type: "VAULT_SHARED", label: "A password is shared with me", when: "Somebody gives you access to a stored credential.", group: "security" },
];

const BY_TYPE = new Map(NOTIFICATION_CATALOGUE.map((d) => [d.type, d]));

export function describeNotification(type: NotificationType): NotificationDefinition | null {
  return BY_TYPE.get(type) ?? null;
}

/**
 * The label to show for a type, falling back to something readable.
 *
 * A type added to the schema and not to the catalogue would otherwise render as
 * `REGULARISATION_DECIDED` on the list. `check:notifications` makes that a build-time failure
 * rather than a thing somebody notices in production, but the fallback is here anyway — a missing
 * label should degrade, not crash.
 */
export function notificationLabel(type: NotificationType): string {
  return BY_TYPE.get(type)?.label ?? type.toLowerCase().replace(/_/g, " ");
}

export function isAlwaysOn(type: NotificationType): boolean {
  return BY_TYPE.get(type)?.alwaysOn === true;
}

export type Channel = "inApp" | "email";

/**
 * Whether one notification should be delivered down one channel.
 *
 * Only the bell asks now: email is the workspace's choice, not the person's
 * (src/lib/notifications/email-settings.ts), so the stored `email` is no longer read.
 *
 * The rules, in order:
 *
 *   1. **Always-on types ignore preferences entirely.** Not "default to on" — ignored, so a row
 *      written by hand or left over from before a type became always-on cannot switch it off.
 *   2. Otherwise the stored preference, if there is one.
 *   3. Otherwise on. Absent means "never expressed an opinion", and the default for a new type has
 *      to be on or nobody would ever find out it existed.
 */
export function wants(
  type: NotificationType,
  channel: Channel,
  preference: { inApp: boolean; email: boolean } | null | undefined,
): boolean {
  if (isAlwaysOn(type)) return true;
  if (!preference) return true;
  return channel === "inApp" ? preference.inApp : preference.email;
}
