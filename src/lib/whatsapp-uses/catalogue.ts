/**
 * What a workspace can use WhatsApp for besides the Customer inbox (owner, 28 Nov 2026: "lets do these but admin should
 * have option to choose these to start or not") — each off until an admin switches it on in Settings › WhatsApp messages,
 * and each going as a template Meta approved, since a business may only write first with one.
 *
 * Every use fills its template's blanks {{1}}, {{2}}… with its own values, in the order listed here. A template may use
 * fewer than all of them (the first ones), never more. A document goes in the template's Document header, so a template
 * for a document must have been approved with one.
 *
 * Customer messages (owner, 5 Dec 2026 — Phase 0 D): what a consumer business sends its own customers — a booking
 * confirmed, reminded or cancelled, a deposit received, an order ready, points earned, a membership ending, a fee due.
 * Each belongs to the module that sends it (`modules`), and shows in the settings only once one of those is installed:
 * a software reseller's settings look as they did. The modules send them; nothing here sends anything.
 *
 * Pure: the settings screen shows this list and the server checks against it.
 */

export const USE_KEYS = [
  "doc.quote",
  "doc.proforma",
  "doc.invoice",
  "pay.link",
  "remind.renewal",
  "remind.payment",
  "chase.payment",
  "remind.appointment",
  // Customer messages (Phase 0 D).
  "booking.confirmed",
  "booking.reminder",
  "booking.cancelled",
  "deposit.received",
  "order.ready",
  "points.earned",
  "membership.expiring",
  "fee.due",
] as const;
export type UseKey = (typeof USE_KEYS)[number];
export const isUseKey = (v: unknown): v is UseKey => typeof v === "string" && (USE_KEYS as readonly string[]).includes(v);

export type UseDefinition = {
  key: UseKey;
  group: "documents" | "reminders" | "customers";
  label: string;
  /** Where it happens, in a line. */
  description: string;
  /** What fills {{1}}, {{2}}…, in order. */
  values: readonly string[];
  /** The PDF goes in the template's Document header. */
  document: boolean;
  /** Goes by itself on the heartbeat, rather than when somebody presses a button. */
  automatic: boolean;
  /** A sample of the words, for an admin writing the template. */
  sample: string;
  /**
   * Shown, and switched on, only where one of these modules is installed — a customer message of an industry module.
   * A key this build's registry doesn't know yet (a module still being built) counts as not installed.
   */
  modules?: readonly string[];
  /** The category the template is submitted to Meta under. Every customer message is a utility one: about something the customer did. */
  metaCategory?: "UTILITY" | "MARKETING";
};

export const USES: readonly UseDefinition[] = [
  {
    key: "doc.quote",
    group: "documents",
    label: "Quotes",
    description: "A WhatsApp button on an issued quote: the PDF to the contact chosen.",
    values: ["Their first name", "The customer's name", "The quote's number", "Its total", "Valid until (or \"–\")"],
    document: true,
    automatic: false,
    sample: "Hi {{1}}, here is our quote {{3}} for {{2}}, for {{4}}. It's valid until {{5}}. Reply here with any questions.",
  },
  {
    key: "doc.proforma",
    group: "documents",
    label: "Proforma invoices",
    description: "A WhatsApp button on an issued proforma invoice: the PDF, with the pay-now link where a gateway is connected.",
    values: ["Their first name", "The customer's name", "The proforma's number", "Its total", "The pay-now link (or \"–\")"],
    document: true,
    automatic: false,
    sample: "Hi {{1}}, please find proforma invoice {{3}} for {{2}}, for {{4}}. Pay online: {{5}}",
  },
  {
    key: "doc.invoice",
    group: "documents",
    label: "Invoices",
    description: "A WhatsApp button on an issued invoice: the PDF, with its due date and the pay-now link.",
    values: ["Their first name", "The customer's name", "The invoice's number", "Its total", "Its due date (or \"–\")", "The pay-now link (or \"–\")"],
    document: true,
    automatic: false,
    sample: "Hi {{1}}, invoice {{3}} for {{2}} is attached: {{4}}, due on {{5}}. Pay online: {{6}}",
  },
  {
    key: "pay.link",
    group: "documents",
    label: "Pay-now link",
    description: "A button on an invoice with something left to pay: the link alone, without the PDF.",
    values: ["Their first name", "The invoice's number", "What's left to pay", "The pay-now link"],
    document: false,
    automatic: false,
    sample: "Hi {{1}}, {{3}} is left to pay on invoice {{2}}. You can pay it online here: {{4}}",
  },
  {
    key: "remind.renewal",
    group: "reminders",
    label: "Renewal reminders",
    description: "With each renewal reminder email the customer gets by itself (Settings › Renewals' customer days), to the first of its contacts with a phone number.",
    values: ["Their first name", "What renews", "Its renewal date", "Days left", "Their account manager"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, {{2}} renews on {{3}} — {{4}} days from now. Reply here, or {{5}} will call you to arrange it.",
  },
  {
    key: "remind.payment",
    group: "reminders",
    label: "Payment reminders",
    description: "With each email of the payment reminder schedule (Settings › Payment collection), to the customer's first contact with a phone number.",
    values: ["Their first names", "The invoice's number", "What's left to pay", "Its due date", "The pay-now link (or \"–\")"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, a reminder that {{3}} is due on invoice {{2}} (due {{4}}). Pay online: {{5}}",
  },
  {
    key: "chase.payment",
    group: "reminders",
    label: "Arjun's chasers",
    description: "A WhatsApp button beside each customer in Arjun's \"Who to chase today\", sent by the person who presses it.",
    values: ["Their first name", "What's overdue", "How many invoices", "The oldest invoice's number", "Days late"],
    document: false,
    automatic: false,
    sample: "Hi {{1}}, {{2}} is overdue across {{3}} invoices, the oldest ({{4}}) {{5}} days late. Could you tell us when it will be paid?",
  },
  {
    key: "remind.appointment",
    group: "reminders",
    label: "Appointment reminders",
    description: "Before a meeting booked from a booking page, to the phone number the guest gave.",
    // No link to change it: the booking email's link is kept only as a hash, and a new one would end that one.
    values: ["Their first name", "The meeting", "When (their day and time)", "Who they're meeting"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, a reminder of your {{2}} with {{4}} on {{3}}. To change it, use the link in your booking email.",
  },
  // ─── Customer messages (Phase 0 D). Sent by their modules, each only to a customer who gave WhatsApp consent. ───
  {
    key: "booking.confirmed",
    group: "customers",
    label: "Booking confirmations",
    description: "When a table, room or court is booked — online, or by staff — or a website's appointment request is confirmed, to the phone number the guest gave.",
    values: ["Their first name", "What is booked (\"a table for 4\")", "When (their day and time)", "The business's name", "The link to change or cancel it (or \"–\")"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, your booking at {{4}} is confirmed: {{2}} on {{3}}. To change or cancel it: {{5}}",
    // "site": a website's appointment requests, confirmed in Website › Bookings (src/lib/sites/site-orders-admin.ts).
    modules: ["reservations", "service_bookings", "rooms", "site"],
    metaCategory: "UTILITY",
  },
  {
    key: "booking.reminder",
    group: "customers",
    label: "Booking reminders",
    description: "Before a booking, to the phone number the guest gave.",
    values: ["Their first name", "What is booked", "When (their day and time)", "The business's name", "The link to change or cancel it (or \"–\")"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, a reminder of your booking at {{4}}: {{2}}, {{3}}. To change or cancel it: {{5}}",
    modules: ["reservations", "service_bookings", "rooms"],
    metaCategory: "UTILITY",
  },
  {
    key: "booking.cancelled",
    group: "customers",
    label: "Booking cancellations",
    description: "When a booking is cancelled, by the guest or the business, with what is refunded of a deposit.",
    values: ["Their first name", "What was booked", "When it was for", "The business's name", "What is refunded (or \"–\")"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, your booking at {{4}} for {{2}} on {{3}} is cancelled. Refund: {{5}}",
    modules: ["reservations", "service_bookings", "rooms", "site"],
    metaCategory: "UTILITY",
  },
  {
    key: "deposit.received",
    group: "customers",
    label: "Deposit received",
    description: "When a deposit or advance is paid — online, or recorded at the counter — as its receipt.",
    values: ["Their first name", "The amount", "What it is for", "The receipt's number", "The business's name"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, {{5}} has received your deposit of {{2}} for {{3}}. Receipt {{4}}. Thank you!",
    modules: ["reservations", "service_bookings", "rooms"],
    metaCategory: "UTILITY",
  },
  {
    key: "order.ready",
    group: "customers",
    label: "Order ready",
    description: "When an order for pickup is ready, to the customer who placed it.",
    values: ["Their first name", "The order's number", "Where to collect it (or \"–\")", "The business's name"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, your order {{2}} at {{4}} is ready. Collect it from {{3}}.",
    // "site": a website's pickup orders, marked ready in Website › Orders (src/lib/sites/site-orders-admin.ts).
    modules: ["menu_ordering", "counter_sale", "site"],
    metaCategory: "UTILITY",
  },
  {
    key: "points.earned",
    group: "customers",
    label: "Points earned",
    description: "When a paid bill earns loyalty points, with the new balance.",
    values: ["Their first name", "The points earned", "The bill's number", "Their points balance", "The business's name"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, you earned {{2}} points on bill {{3}} at {{5}}. Your balance is {{4}} points.",
    modules: ["loyalty"],
    metaCategory: "UTILITY",
  },
  {
    key: "membership.expiring",
    group: "customers",
    label: "Membership ending",
    description: "Before a membership or package ends, with the link to renew it.",
    values: ["Their first name", "The membership or package", "When it ends", "Days left", "The link to renew it (or \"–\")"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, your {{2}} ends on {{3}}, {{4}} days from now. Renew it here: {{5}}",
    modules: ["packages"],
    metaCategory: "UTILITY",
  },
  {
    key: "fee.due",
    group: "customers",
    label: "Fee reminders",
    description: "Before a fee or an instalment is due, to whoever pays it.",
    values: ["The payer's first name", "The student's name", "What the fee is for", "The amount due", "When it is due", "The pay-now link (or \"–\")"],
    document: false,
    automatic: true,
    sample: "Hi {{1}}, {{4}} for {{2}}'s {{3}} is due on {{5}}. Pay online: {{6}}",
    modules: ["courses"],
    metaCategory: "UTILITY",
  },
];

/** The customer messages, for the settings and the checks. */
export const CUSTOMER_USE_KEYS = USES.filter((u) => u.group === "customers").map((u) => u.key);

/** Whether a use shows in this workspace's settings, given the modules installed there. A use of no module always does. */
export function isUseShown(use: Pick<UseDefinition, "modules">, installed: ReadonlySet<string>): boolean {
  return !use.modules?.length || use.modules.some((m) => installed.has(m));
}

export const whatsappUseDefinition = (key: UseKey): UseDefinition => USES.find((u) => u.key === key)!;

/** The hours before an appointment a reminder can go. */
export const APPOINTMENT_HOURS = [48, 24, 4, 2, 1] as const;
export const DEFAULT_APPOINTMENT_HOURS = [24];

export type UseOptions = { hours?: number[] };

/** An appointment's hours, as saved: from the offered ones, most first; the default where none. */
export function appointmentHours(options: UseOptions | null | undefined): number[] {
  const hours = (options?.hours ?? []).filter((h) => (APPOINTMENT_HOURS as readonly number[]).includes(h));
  return hours.length ? [...new Set(hours)].sort((a, b) => b - a) : DEFAULT_APPOINTMENT_HOURS;
}

export type TemplateFacts = { name: string; headerFormat: string | null; blanks: number };

/** Why this approved template can't carry this use, in words for an admin; null when it can. */
export function templateProblem(use: UseDefinition, template: TemplateFacts | null): string | null {
  if (!template) return "That template isn't approved by Meta — choose an approved one, or sync the list in Settings › Customer inbox.";
  if (use.document && template.headerFormat !== "DOCUMENT") return `"${template.name}" has no Document header, so the PDF has nowhere to go. Choose a template approved with a Document header.`;
  if (!use.document && template.headerFormat && template.headerFormat !== "TEXT") return `"${template.name}" has a ${template.headerFormat.toLowerCase()} header this can't fill. Choose one with no header, or a text header.`;
  if (template.blanks > use.values.length) return `"${template.name}" has ${template.blanks} blanks, and ${inSentence(use)} fill ${use.values.length} at most.`;
  return null;
}

/**
 * The values for a template with `blanks` blanks: the first ones, each on one line — WhatsApp refuses a value with a new
 * line, a tab or more than four spaces in a row — and never empty, which it refuses too.
 */
export function fitValues(values: readonly (string | null | undefined)[], blanks: number): string[] {
  return values.slice(0, blanks).map((v) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, 1000) || "–");
}

/** A first name from a whole one, for "Hi {{1}}". */
export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] || "there";
}

/** The use's name inside a sentence: lower case, but for a name ("Arjun's chasers"). */
export function inSentence(use: UseDefinition): string {
  return use.key === "chase.payment" ? use.label : use.label.toLowerCase();
}
