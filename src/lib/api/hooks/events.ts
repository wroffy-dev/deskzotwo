import type { ApiScope } from "@/lib/api/scopes";

/**
 * What a REST hook can be told about (owner, 4 Dec 2026 — Zapier's instant triggers; src/lib/api/hooks): each kind of
 * event, the scope a key needs to subscribe to it, the module it lives in, and where it comes from.
 *
 * Only what the code really records:
 *
 *   · Automate's events, recorded in the transaction that makes the change (src/lib/automate/emit-*.ts) —
 *     lead.created (every way a lead is made: a person, a form, the API, a booking, a card), lead.stage_changed
 *     (a move to another stage or pipeline), lead.won (a move into a won stage, once), ticket.created and
 *     invoice.paid (paid in full).
 *   · A new contact or company — Automate records no event for these, so the database records one when the row is
 *     inserted, however it was made (the migration 20261234800000_api_hooks).
 *
 * Plain data, client-safe: the settings list, the documentation and the Zapier app (zapier/) read the same keys.
 */

export type HookEventKey = "lead.created" | "lead.stage_changed" | "lead.won" | "contact.created" | "company.created" | "ticket.created" | "invoice.paid";

export type HookEvent = {
  key: HookEventKey;
  /** As Zapier lists it. */
  label: string;
  description: string;
  /** What `data` is: the record as GET /api/v1/<area>/{ref} gives it. */
  record: "lead" | "contact" | "company" | "ticket" | "invoice";
  /** The scope a key needs to subscribe — the same one that reads the record. */
  scope: ApiScope;
  /** The module it lives in, and its name for a refusal (src/lib/api/v1/shared.ts). */
  module: string;
  moduleName: string;
  /** Where it is recorded: Automate's event log, or the table's own insert. */
  from: "automate" | "insert";
};

export const HOOK_EVENTS: readonly HookEvent[] = [
  { key: "lead.created", label: "New lead", description: "A lead is made — by a person, a website form, the API, a booking or a card.", record: "lead", scope: "leads:read", module: "leads", moduleName: "Leads", from: "automate" },
  { key: "lead.stage_changed", label: "Lead stage changed", description: "A lead moves to another stage, or another pipeline. `from` and `to` say where from and where to.", record: "lead", scope: "leads:read", module: "leads", moduleName: "Leads", from: "automate" },
  { key: "lead.won", label: "Lead won", description: "A lead moves into a won stage.", record: "lead", scope: "leads:read", module: "leads", moduleName: "Leads", from: "automate" },
  { key: "contact.created", label: "New contact", description: "A contact is added to a company, however it was made — a person, the API, a form or an import.", record: "contact", scope: "contacts:read", module: "contacts_library", moduleName: "Contacts", from: "insert" },
  { key: "company.created", label: "New company", description: "A company is added, however it was made — a person, the API, a form or an import.", record: "company", scope: "companies:read", module: "companies", moduleName: "Companies", from: "insert" },
  { key: "ticket.created", label: "New ticket", description: "A ticket is opened.", record: "ticket", scope: "tickets:read", module: "helpdesk", moduleName: "Helpdesk", from: "automate" },
  { key: "invoice.paid", label: "Invoice paid", description: "A tax invoice is paid in full.", record: "invoice", scope: "invoices:read", module: "sales_documents", moduleName: "Sales documents", from: "automate" },
];

export const HOOK_EVENT_KEYS = HOOK_EVENTS.map((e) => e.key) as [HookEventKey, ...HookEventKey[]];

export function hookEventOf(key: unknown): HookEvent | null {
  return HOOK_EVENTS.find((e) => e.key === key) ?? null;
}

/**
 * How hooks are posted. Retries: a minute, five, half an hour, two hours, eight — six tries over about eleven hours —
 * then the post is given up. A hook whose posts have all failed for six hours by then is stopped (DISABLED).
 */
export const HOOK_LIMITS = {
  /** Live hooks a key may hold, and a workspace. */
  perKey: 50,
  perWorkspace: 200,
  urlLength: 2_000,
  retryDelaysMs: [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 8 * 3_600_000],
  /** A hook failing this long when a post is given up is stopped. */
  disableAfterMs: 6 * 3_600_000,
  /** A post not made within a day of what it tells (the switch was off, the worker down) is passed over. */
  maxAgeMs: 24 * 3_600_000,
  timeoutMs: 10_000,
  /** Bytes of the receiver's answer read — only its status matters. */
  answerBytes: 16 * 1024,
  /** How long one try holds a post, so two workers never send it twice at once. */
  lockMs: 2 * 60_000,
  /** The delivery log: kept this long, and at most this many a hook. */
  keepDays: 7,
  keepPerHook: 50,
  /** Events fanned out and posts sent in one pass. */
  fanBatch: 200,
  sendBatch: 50,
  /** GET /api/v1/events: the most it answers. */
  recentMax: 25,
} as const;

/** The signature on every post: hex HMAC-SHA256 of "<X-Deskzo-Timestamp>.<body>" with the hook's secret. */
export const HOOK_HEADERS = {
  event: "x-deskzo-event",
  delivery: "x-deskzo-delivery",
  hook: "x-deskzo-hook",
  timestamp: "x-deskzo-timestamp",
  signature: "x-deskzo-signature",
} as const;
