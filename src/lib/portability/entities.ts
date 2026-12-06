/**
 * The neutral shape this system's data takes when it leaves.
 *
 * ## What this is for
 *
 * There is no universal CRM interchange format. Salesforce, Zoho and Odoo have genuinely
 * incompatible object models, so "export to any CRM" cannot mean one button. What it can mean — and
 * what this file defines — is a complete, documented, versioned description of the data in terms
 * nobody's product owns, from which an implementer can load any target faithfully.
 *
 * ## The three rules
 *
 * **1. Every record is identified by something outside this database.** An internal cuid means
 * nothing in Salesforce. Each entity declares a `naturalKey` built from columns a human or another
 * system recognises — `USR-000001`, a GSTIN, an order number. Without that, a migration cannot be
 * re-run, cannot be verified, and cannot be reconciled against the source.
 *
 * **2. References are by natural key, never by id.** A contact points at its company by that
 * company's key, so the bundle can be loaded in any order and a failed row can be retried alone.
 *
 * **3. What distinguishes a record must travel with it.** The two that bite here:
 *
 *   - `Company` holds four different kinds of party in one table — clients, vendors, resellers and
 *     commission agents — separated only by `relationshipType`. Export them without it and a target
 *     merges your suppliers into your customer list.
 *   - `managedByResellerId` is a contractual do-not-contact flag on a reseller's end customers.
 *     Lose it and you begin marketing, on day one in the new system, to people you may not contact.
 *
 * Both are `required: true` below, which `check:portability` enforces.
 */

export type FieldKind = "string" | "number" | "boolean" | "date" | "enum" | "json";

export type EntityField = {
  name: string;
  kind: FieldKind;
  /** Omitting this loses meaning rather than detail. Enforced by the check script. */
  required?: boolean;
  /** Points at another canonical entity, carried as that entity's natural key. */
  referencesEntity?: string;
  /** Never leaves, or leaves only behind an explicit flag. See `redaction`. */
  sensitivity?: "never" | "onRequest";
  note?: string;
};

export type CanonicalEntity = {
  key: string;
  label: string;
  /** Prisma models this is built from. `check:portability` uses these for coverage. */
  sourceModels: string[];
  /**
   * How a row is identified outside this database. Columns, in order, joined by `|`.
   * A key containing a nullable column is a defect — the check script rejects it.
   */
  naturalKey: string[];
  /** Human sentence for the manifest and the docs. */
  keyNote: string;
  fields: EntityField[];
  /** Which of the export areas in areas.ts surfaces this. */
  area: string;
};

export const CANONICAL_ENTITIES: CanonicalEntity[] = [
  {
    key: "user",
    label: "Users",
    sourceModels: ["User", "Department"],
    naturalKey: ["userSeq"],
    keyNote:
      "USR-nnnnnn from userSeq. Deliberately not email: an address is unique but mutable, and every ownership link in the system resolves through this person.",
    area: "users",
    fields: [
      { name: "userSeq", kind: "number", required: true },
      { name: "name", kind: "string", required: true },
      { name: "email", kind: "string", required: true, note: "Carried as an attribute and a reconciliation fallback, never as the key." },
      { name: "role", kind: "enum", required: true },
      { name: "active", kind: "boolean", required: true },
      { name: "department", kind: "string", note: "Denormalised name — Department has no stable key of its own." },
      { name: "manager", kind: "string", referencesEntity: "user", note: "The reporting line, which drives every scoped view." },
      { name: "isSuperAdmin", kind: "boolean", required: true },
      { name: "passwordHash", kind: "string", sensitivity: "never", note: "Has no legitimate export. A target issues its own credentials." },
      { name: "twoFactorSecretCipher", kind: "string", sensitivity: "never" },
    ],
  },
  {
    key: "account",
    label: "Accounts",
    sourceModels: ["Company", "ResellerProfile", "CommissionPartyLink", "CommissionPartyAccount", "CompanyBankAccount", "DomainProfile"],
    naturalKey: ["normalizedName"],
    keyNote:
      "The normalised company name, the only unique constraint on the table. GSTIN travels as a reconciliation value but cannot be the key: it lives on a location, is nullable, and one company legitimately holds one per state.",
    area: "companies",
    fields: [
      { name: "normalizedName", kind: "string", required: true },
      { name: "name", kind: "string", required: true },
      {
        name: "relationshipType",
        kind: "enum",
        required: true,
        note: "CLIENT, VENDOR, RESELLER or commission party. One table holds four kinds of party — without this a target merges suppliers into the customer list.",
      },
      {
        name: "managedByReseller",
        kind: "string",
        referencesEntity: "account",
        required: true,
        note: "Non-null means a reseller's end customer: contractually do-not-contact. Losing it means marketing to people you may not.",
      },
      { name: "stage", kind: "enum", required: true },
      { name: "industry", kind: "string", note: "Denormalised name. The picklist is mutable, so the value travels rather than a reference." },
      { name: "source", kind: "string" },
      { name: "owner", kind: "string", referencesEntity: "user", required: true, note: "The account manager — what every scoped view resolves against." },
      { name: "assignedTo", kind: "string", referencesEntity: "user" },
      { name: "website", kind: "string" },
      { name: "createdAt", kind: "date", required: true },
    ],
  },
  {
    key: "account_location",
    label: "Account locations",
    sourceModels: ["CompanyLocation"],
    naturalKey: ["account", "label"],
    keyNote:
      "Company key plus the location label. GSTIN is carried as an attribute, not a key component — it is nullable, and a composite key with a null component silently drops out of every reconciliation query instead of failing loudly.",
    area: "companies",
    fields: [
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "label", kind: "string", required: true },
      { name: "isPrimary", kind: "boolean", required: true, note: "Now constrained to at most one per company — see migration 20260920120000." },
      { name: "gstNumber", kind: "string", note: "Reconciliation value only. Nullable, and one per state." },
      { name: "gstTreatment", kind: "enum" },
      { name: "address", kind: "string" },
      { name: "city", kind: "string" },
      { name: "state", kind: "string" },
      { name: "pincode", kind: "string" },
    ],
  },
  {
    key: "contact",
    label: "Contacts",
    sourceModels: ["Contact"],
    naturalKey: ["contactSeq"],
    keyNote:
      "CON-nnnnnn from contactSeq. Email is nullable and unconstrained here, and a contact who changes employer would be re-keyed by any composite anchored on their company.",
    area: "contacts",
    fields: [
      { name: "contactSeq", kind: "number", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "name", kind: "string", required: true },
      { name: "designation", kind: "enum" },
      { name: "email", kind: "string", note: "The value a target will actually match on. Carried, not keyed." },
      { name: "phone", kind: "string" },
      { name: "isPrimary", kind: "boolean" },
      { name: "emailStatus", kind: "enum", note: "Verification verdict — worth carrying, or the new system re-verifies everything." },
    ],
  },
  {
    key: "installed_elsewhere",
    label: "Installed elsewhere",
    sourceModels: ["InstalledElsewhere", "ElsewhereCategoryOption"],
    naturalKey: ["account", "productName", "boughtFrom"],
    keyNote:
      "The customer's key, the product and who sold it, the names compared ignoring case (src/lib/portability/importers/elsewhere.ts). A customer may run one product bought from two resellers, so the seller is part of the key.",
    area: "installed-elsewhere",
    fields: [
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "productName", kind: "string", required: true },
      { name: "brand", kind: "string", note: "Who makes it — Adobe, Sophos — as typed." },
      { name: "licenceId", kind: "string", note: "The customer's own number for it with the maker — an Adobe VIP number, a Microsoft tenant ID." },
      { name: "boughtFrom", kind: "string", required: true, note: "Empty when bought from nobody in particular — part of the key, so it travels as an empty string, never a null." },
      { name: "category", kind: "string", note: "Denormalised name. The list is the workspace's own (Settings › Lists), so the value travels rather than a reference." },
      { name: "quantity", kind: "number" },
      { name: "renewsOn", kind: "date", note: "What the account manager's reminder is raised against." },
      { name: "yearlyValue", kind: "number" },
      { name: "source", kind: "enum", note: "How we know: the customer told us, we saw their invoice or licence, or our estimate." },
      { name: "remindDays", kind: "number", note: "Days before renewsOn a task is raised; none when null." },
      { name: "notes", kind: "string" },
    ],
  },
  {
    key: "lead",
    label: "Leads",
    sourceModels: ["Lead", "LeadRequirement"],
    naturalKey: ["leadSeq"],
    keyNote:
      "LEAD-nnnnnn from leadSeq. The title is mutable free text that changes as a deal evolves, which would make any key built from it unstable — worse than non-unique, because a renamed record simply imports twice and nothing notices.",
    area: "leads",
    fields: [
      { name: "leadSeq", kind: "number", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "contact", kind: "string", referencesEntity: "contact" },
      { name: "title", kind: "string", required: true },
      { name: "status", kind: "enum", required: true },
      { name: "estimatedValue", kind: "number" },
      { name: "owner", kind: "string", referencesEntity: "user" },
      { name: "lostReason", kind: "string" },
      { name: "createdAt", kind: "date", required: true },
    ],
  },
  {
    key: "item",
    label: "Catalog items",
    // ItemCategory is the list an item's category is picked from — carried on each item by name.
    sourceModels: ["Item", "Brand", "ProductFamily", "ResellerItemPrice", "ItemCategory", "ItemPrice"],
    naturalKey: ["itemSeq"],
    keyNote: "ITM-nnnnnn from the existing itemSeq. Brand and family travel as denormalised names.",
    area: "items",
    fields: [
      { name: "itemSeq", kind: "number", required: true },
      { name: "name", kind: "string", required: true },
      { name: "sku", kind: "string" },
      { name: "type", kind: "enum", required: true, note: "GOODS, SERVICE or SUBSCRIPTION — decides what a target does with it." },
      { name: "brand", kind: "string" },
      { name: "productFamily", kind: "string" },
      { name: "unit", kind: "string" },
      { name: "sellingPrice", kind: "number" },
      { name: "taxRatePercent", kind: "number" },
    ],
  },
  {
    key: "order",
    label: "Orders & subscriptions",
    sourceModels: ["CompanyProduct", "OrderExpense"],
    naturalKey: ["orderSeq"],
    keyNote: "ORD-nnnnnn from the existing orderSeq.",
    area: "orders",
    fields: [
      { name: "orderSeq", kind: "number", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "endCustomer", kind: "string", referencesEntity: "account", note: "Set on a reseller's order — who it is ultimately for." },
      { name: "item", kind: "string", referencesEntity: "item", required: true },
      { name: "location", kind: "string", referencesEntity: "account_location" },
      { name: "quantity", kind: "number", required: true },
      { name: "unitPrice", kind: "number" },
      {
        name: "fullTermUnitPrice",
        kind: "number",
        required: true,
        note: "What a full term costs, as distinct from what a mid-term addition was charged. Losing this under-bills every renewal.",
      },
      { name: "startDate", kind: "date" },
      { name: "endDate", kind: "date", note: "Present makes this a subscription; absent makes it a one-off sale." },
      {
        name: "renewedFrom",
        kind: "string",
        referencesEntity: "order",
        required: true,
        note: "The chain that makes renewal history legible. Without it every renewal looks like new business.",
      },
      {
        name: "parentOrder",
        kind: "string",
        referencesEntity: "order",
        required: true,
        note: "Set on a mid-term addition, which co-terminates with its parent. No target CRM has this shape — see PORTABILITY.md.",
      },
      { name: "orderStatus", kind: "enum", required: true },
      { name: "businessType", kind: "enum", required: true },
      { name: "poNumber", kind: "string" },
      { name: "addedBy", kind: "string", referencesEntity: "user" },
    ],
  },
  {
    key: "payment",
    label: "Payments",
    sourceModels: ["Payment", "PaymentAllocation", "CreditNoteApplication"],
    naturalKey: ["paymentSeq"],
    keyNote:
      "PAY-nnnnnn from paymentSeq. The composite alternative included a nullable reference, and a key with a null component silently drops out of every reconciliation query instead of failing loudly.",
    area: "payments",
    fields: [
      { name: "paymentSeq", kind: "number", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "amount", kind: "number", required: true },
      { name: "paidOn", kind: "date", required: true },
      { name: "method", kind: "enum" },
      { name: "reference", kind: "string" },
      { name: "allocations", kind: "json", required: true, note: "Which orders this was applied to, and how much to each. The unallocated remainder is meaningful." },
    ],
  },
  {
    key: "ticket",
    label: "Tickets",
    sourceModels: ["Ticket", "TicketComment"],
    naturalKey: ["ticketSeq"],
    keyNote: "TKT-nnnnnn from the existing ticketSeq.",
    area: "tickets",
    fields: [
      { name: "ticketSeq", kind: "number", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "title", kind: "string", required: true },
      { name: "status", kind: "enum", required: true },
      { name: "priority", kind: "enum", required: true },
      { name: "assignedTo", kind: "string", referencesEntity: "user" },
      { name: "createdBy", kind: "string", referencesEntity: "user" },
      { name: "comments", kind: "json", note: "The thread, which is most of a ticket's value." },
      { name: "createdAt", kind: "date", required: true },
    ],
  },
  {
    key: "consent",
    label: "Marketing consent",
    sourceModels: ["ContactConsent", "Suppression"],
    naturalKey: ["contact", "channel", "topic"],
    keyNote: "Contact key plus the channel and topic it applies to.",
    area: "suppression",
    fields: [
      { name: "contact", kind: "string", referencesEntity: "contact", required: true },
      { name: "channel", kind: "enum", required: true },
      { name: "topic", kind: "enum", required: true },
      { name: "status", kind: "enum", required: true },
      { name: "source", kind: "string", required: true, note: "How consent was obtained. The DPDP Act wants the artefact, not a boolean." },
      { name: "capturedAt", kind: "date", required: true },
      { name: "withdrawnAt", kind: "date", note: "A withdrawal is a timestamp, never a deletion." },
    ],
  },
  {
    key: "document",
    label: "Sales documents",
    sourceModels: ["TradeDocument", "TradeDocumentLine", "Proposal"],
    naturalKey: ["documentNumber"],
    keyNote:
      "The statutory document number. Unique by law and by numbering series, and the one identifier a tax authority recognises — so it is the key whatever a target system would prefer.",
    area: "statements",
    fields: [
      { name: "documentNumber", kind: "string", required: true },
      { name: "kind", kind: "enum", required: true, note: "Proposal, proforma, invoice or credit note." },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "status", kind: "enum", required: true },
      { name: "issueDate", kind: "date", required: true },
      { name: "lines", kind: "json", required: true, note: "Item, quantity, rate and tax per line. A document without its lines is a total with no explanation." },
      { name: "placeOfSupply", kind: "string", note: "Decides CGST+SGST versus IGST. Meaningless outside India and essential within it." },
      { name: "irn", kind: "string", note: "The e-invoice reference number where one was generated." },
      { name: "total", kind: "number", required: true },
    ],
  },
  {
    key: "interaction",
    label: "Calls & activity",
    sourceModels: ["CallLog", "Activity"],
    naturalKey: ["account", "occurredAt", "kind"],
    keyNote:
      "Account, timestamp and kind. These are append-only events with no identifier of their own, and the timestamp is precise enough to distinguish them.",
    area: "companies",
    fields: [
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "contact", kind: "string", referencesEntity: "contact" },
      { name: "kind", kind: "enum", required: true },
      { name: "occurredAt", kind: "date", required: true },
      { name: "by", kind: "string", referencesEntity: "user", required: true },
      { name: "outcome", kind: "string" },
      { name: "notes", kind: "string" },
    ],
  },
  {
    key: "visit",
    label: "Field visits",
    sourceModels: ["Visit"],
    naturalKey: ["visitSeq"],
    keyNote: "VIS-nnnnnn from the existing visitSeq.",
    area: "visits",
    fields: [
      { name: "visitSeq", kind: "number", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "by", kind: "string", referencesEntity: "user", required: true },
      { name: "status", kind: "enum", required: true },
      { name: "plannedFor", kind: "date" },
      { name: "checkedInAt", kind: "date" },
      { name: "writeUp", kind: "string" },
    ],
  },
  {
    key: "task",
    label: "Tasks",
    sourceModels: ["Task"],
    naturalKey: ["account", "title", "createdAt"],
    keyNote:
      "No sequence exists on Task. The composite is stable enough for an append-only to-do list, and a collision here costs a duplicate task rather than a duplicate customer.",
    area: "companies",
    fields: [
      { name: "title", kind: "string", required: true },
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "assignedTo", kind: "string", referencesEntity: "user" },
      { name: "dueDate", kind: "date" },
      { name: "done", kind: "boolean", required: true },
      { name: "createdAt", kind: "date", required: true },
    ],
  },
  {
    key: "it_asset",
    label: "IT assets",
    sourceModels: ["Asset", "Consignment"],
    naturalKey: ["serialNumber"],
    keyNote:
      "The manufacturer serial. The one identifier that survives the device changing hands, changing owner and changing system.",
    area: "assets",
    fields: [
      { name: "serialNumber", kind: "string", required: true },
      { name: "assetType", kind: "enum", required: true },
      { name: "account", kind: "string", referencesEntity: "account", note: "Null for an asset we own rather than manage for a customer." },
      { name: "custodian", kind: "string", referencesEntity: "user" },
      { name: "warrantyEnd", kind: "date" },
      { name: "amcEnd", kind: "date", note: "Cover we sold. Losing it loses the renewal." },
      { name: "status", kind: "enum", required: true },
    ],
  },
  {
    key: "employee",
    label: "Employees",
    sourceModels: ["EmployeeProfile", "LeaveBalance"],
    naturalKey: ["user"],
    keyNote:
      "Keyed through the user record, since an employee profile is an extension of an account rather than a thing in its own right.",
    area: "people",
    fields: [
      { name: "user", kind: "string", referencesEntity: "user", required: true },
      { name: "employeeCode", kind: "string" },
      { name: "joinedOn", kind: "date" },
      { name: "designation", kind: "string" },
      { name: "leaveBalances", kind: "json", note: "Accrued entitlement. A real liability, so it travels." },
      { name: "salary", kind: "number", sensitivity: "onRequest", note: "Omitted unless the export is explicitly asked for it." },
      { name: "bankAccountNumber", kind: "string", sensitivity: "onRequest" },
    ],
  },
  {
    key: "candidate",
    label: "Candidates",
    sourceModels: ["Candidate"],
    naturalKey: ["email"],
    keyNote: "The candidate's email. Unlike an employee they have no account, and the address is how every ATS identifies them.",
    area: "hiring",
    fields: [
      { name: "email", kind: "string", required: true },
      { name: "name", kind: "string", required: true },
      { name: "stage", kind: "enum", required: true },
      { name: "owner", kind: "string", referencesEntity: "user" },
      { name: "appliedFor", kind: "string" },
    ],
  },
  {
    key: "feedback",
    label: "Customer feedback",
    sourceModels: ["FeedbackRequest", "FeedbackResponse"],
    naturalKey: ["account", "requestedAt"],
    keyNote: "Account and the moment it was asked for. Requests are append-only.",
    area: "companies",
    fields: [
      { name: "account", kind: "string", referencesEntity: "account", required: true },
      { name: "contact", kind: "string", referencesEntity: "contact" },
      { name: "about", kind: "string", referencesEntity: "user", note: "Who the feedback concerns." },
      { name: "requestedAt", kind: "date", required: true },
      { name: "rating", kind: "number" },
      { name: "comment", kind: "string" },
    ],
  },
  {
    key: "campaign",
    label: "Campaigns",
    sourceModels: ["Campaign", "MarketingTemplate"],
    naturalKey: ["name"],
    keyNote:
      "The campaign name. Mutable, but campaigns are few and reviewed by a human on migration rather than matched automatically.",
    area: "suppression",
    fields: [
      { name: "name", kind: "string", required: true },
      { name: "channel", kind: "enum", required: true },
      { name: "subject", kind: "string" },
      { name: "body", kind: "string", note: "With its merge fields intact. A target will use different syntax; the placeholders still have to be findable." },
      { name: "topic", kind: "enum", required: true, note: "What somebody consented to receive. Ties the campaign to the consent record." },
      { name: "status", kind: "enum", required: true },
    ],
  },
];

const BY_KEY = new Map(CANONICAL_ENTITIES.map((e) => [e.key, e]));

export function getEntity(key: string): CanonicalEntity | undefined {
  return BY_KEY.get(key);
}

export const ENTITY_KEYS = CANONICAL_ENTITIES.map((e) => e.key);

/** Every Prisma model any canonical entity draws from — the basis of the coverage check. */
export const COVERED_MODELS = new Set(CANONICAL_ENTITIES.flatMap((e) => e.sourceModels));

/**
 * What happens to every model a canonical entity does not draw from.
 *
 * Four dispositions, because "excluded" was too blunt a word for three different things:
 *
 *   - **archive**   Immutable history. It leaves in the bundle but is not loaded into a target,
 *                   which has nowhere to put it. The retention obligation does not move with the
 *                   software, so it still has to leave.
 *   - **specification** Configuration. Exported as a description of behaviour rather than rows,
 *                   because no target can load a permission model or a numbering series.
 *   - **excluded**  Genuinely worthless elsewhere. Counters, caches, UI preferences.
 *
 * Stated rather than omitted: an omission is indistinguishable from an oversight, and the value of
 * `check:portability` is that adding a model to the schema forces this decision.
 */
export type ModelDisposition = "archive" | "specification" | "excluded";

export const MODEL_DISPOSITIONS: Record<string, { disposition: ModelDisposition; reason: string }> = {
  Site: { disposition: "specification", reason: "The workspace's Deskzo Sites website (src/lib/sites): a design and its content as one document, with no counterpart in another CRM. Goes with the workspace's backups." },
  SiteRevision: { disposition: "archive", reason: "The website's published versions, frozen: history of what the public saw, exported to the archive bundle rather than migrated." },
  SitePicture: { disposition: "specification", reason: "The workspace's website pictures (src/lib/sites/pictures.ts): logos, icons and pictures its website documents point at by id. Go with the websites." },
  SiteNote: { disposition: "archive", reason: "The team's notes on a website's draft and their replies (src/lib/sites/notes.ts). Exported to the archive bundle beside the websites; no other CRM has a place for them." },
  SiteEnquiry: { disposition: "excluded", reason: "What a website's enquiry form sent, kept beside the lead it made so each website lists its own. The leads themselves travel, marked Website." },
  SiteOrder: { disposition: "archive", reason: "A website's orders (src/lib/sites/site-orders.ts): what was bought, priced and paid how. Exported to the archive bundle beside the websites; their customers and deposits travel as customers and deposits do." },
  SiteBooking: { disposition: "archive", reason: "A website's appointment requests (src/lib/sites/site-orders.ts), confirmed or declined. Exported to the archive bundle beside the websites; their patients travel as customers." },
  SiteSavedSection: { disposition: "specification", reason: "Sections kept to reuse on the workspace's websites (src/lib/sites/saved-sections.ts): part of the websites' design. Go with the websites." },
  DigitalMenuItem: { disposition: "specification", reason: "Which items are on the Digital menu (src/lib/digital-menu), marked veg, non-veg or egg and sold out or not: the menu's setup, over the catalogue's own items." },
  TallySettings: { disposition: "specification", reason: "How the Tally export is set up (src/lib/tally): where the books are kept and which Tally company." },
  TallyMaster: { disposition: "excluded", reason: "A copy of the company's own Tally masters, uploaded again whenever needed." },
  TallyMapping: { disposition: "specification", reason: "Which Tally ledger each Deskzo account, customer and item goes to — the Tally export's own setup." },
  TallyExport: { disposition: "excluded", reason: "Files already handed to Tally; the documents and payments in them go with their own entities." },
  TallyExportRecord: { disposition: "excluded", reason: "Which records went in which Tally export — the lock's own bookkeeping." },
  PastOrderEntry: { disposition: "excluded", reason: "A temporary mark that an order was entered after the fact (src/actions/past-order.ts); the order itself goes with the orders." },
  VerifiableDocument: { disposition: "specification", reason: "Deskzo's own record of what a business has issued, with its own import and export under Settings › Data. Other CRMs have nothing to map it to." },
  VerifiableSettings: { disposition: "specification", reason: "Configuration rather than records: whether the public document search is on." },
  ActivityLog: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  AssetMovement: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  AttendanceDay: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  AttendanceRegularisation: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  AttendanceLocation: { disposition: "archive", reason: "Where somebody clocked in or out from the Deskzo app — immutable history beside the attendance day, archived with it." },
  AttendanceException: { disposition: "archive", reason: "Who was allowed to clock in or out away from their office, why, who decided and what it was used for — audit history beside the attendance days it allowed, archived with them." },
  ShortLeaveRequest: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  ShortLeavePolicy: { disposition: "specification", reason: "Configuration rather than records: the company's short leave length and monthly count, two numbers to set again in whatever comes next." },
  LetterTemplate: { disposition: "specification", reason: "Configuration rather than records: HR's own letter wording with its {{fields}}, text to set up again in whatever comes next. The letters drafted from it are archived with the other letters." },
  SalaryComponent: { disposition: "specification", reason: "Configuration rather than records: the company's own salary components and what a CTC split starts each at. The amounts people are paid are on their salary structures, archived." },
  EmployeeFileVisibility: { disposition: "specification", reason: "Configuration rather than records: which of somebody's payslips and letters an admin switched off for them in the file manager. The payslips and letters themselves are archived." },
  SalarySplitRules: { disposition: "specification", reason: "Configuration rather than records: four numbers saying how a CTC is split into basic, HRA and fixed allowances." },
  EwayBill: {
    disposition: "archive",
    reason:
      "A filing made on the company’s GSTIN against a government portal, and immutable once raised. It belongs with the document it covers, which is already exported; kept in the archive bundle for the statutory retention period, because no target CRM has a place to load a bill that NIC already holds.",
  },
  Transporter: {
    disposition: "excluded",
    reason:
      "The list of couriers this business uses, with their GSTIN or TRANSIN. Reference data rather than records about a customer — the same disposition as CredentialTag, and rebuilt on the target in the few minutes it takes to type a dozen names.",
  },
  // Finance → Accounts (owner, 22 Oct 2026): stock by warehouse, batch and serial, stock vouchers, and payment,
  // receipt, contra and journal vouchers.
  Warehouse: { disposition: "specification", reason: "Configuration rather than records: where this business keeps stock. Rebuilt on the target from the specification; the stock history that names it is archived." },
  UnitOfMeasure: { disposition: "specification", reason: "Configuration rather than records: the units quantities are kept in. Rebuilt on the target." },
  ItemUnit: { disposition: "specification", reason: "Configuration for Item: how many of its own unit another unit holds (a box of 12). Rebuilt with the catalogue." },
  AccountsSettings: { disposition: "specification", reason: "Configuration rather than records: inventory accounting, costing, approvals and numbering. Described in the workflow specification." },
  AccountsCounter: { disposition: "excluded", reason: "A running serial per voucher series and financial year — bookkeeping about the bookkeeping, as JournalCounter. A target system issues its own numbers." },
  GstinCheck: { disposition: "excluded", reason: "A copy of what the GST system holds for a customer's or vendor's GSTIN, kept so its status shows without asking again. Public information, looked up afresh wherever it is wanted; not the company's own record." },
  StockBalance: { disposition: "excluded", reason: "Derived: what the stock movements add up to per item, warehouse and batch. Rebuilt from the movements, which are archived." },
  StockCostLayer: { disposition: "excluded", reason: "Derived: the FIFO layers the costing engine keeps from the receipts. Rebuilt from the archived movements; no target has a place for them." },
  StockReservation: { disposition: "excluded", reason: "A hold on stock for an open order — working state that is released when the order ships or is cancelled, not a record to carry over." },
  ItemBatch: { disposition: "archive", reason: "Immutable history: the batches received, with their manufacture and expiry dates. Archived with the stock movements that name them." },
  ItemSerial: { disposition: "archive", reason: "Immutable history: each serial number received, and where it went. Archived with the stock movements that moved it." },
  StockDocument: { disposition: "archive", reason: "Immutable history: goods receipts, transfers, adjustments, counts and purchase returns. Exported to the archive bundle rather than migrated; no target CRM has a place for them." },
  StockDocumentLine: { disposition: "archive", reason: "Meaningless without its StockDocument, and archived with it." },
  AccountVoucher: { disposition: "archive", reason: "Immutable history: payment, receipt, contra and journal vouchers and who approved and posted them. Archived with the journal entries they wrote." },
  AccountVoucherLine: { disposition: "archive", reason: "Meaningless without its AccountVoucher, and archived with it." },
  JournalCounter: {
    disposition: "excluded",
    reason:
      "A running serial, one row per financial year. It is bookkeeping about the bookkeeping — the journal entries it numbered are exported, and a target system issues its own numbers rather than continuing ours.",
  },
  Audience: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  Project: { disposition: "excluded", reason: "Delivery work, not CRM data. No target CRM has a project with milestones, billing stages and a stakeholder list to receive it, and a flattened version would be worse than an honest gap." },
  ProjectType: { disposition: "excluded", reason: "Configuration for Project — the list of work this business sells. Rebuilt on the target, not migrated." },
  ProjectTemplateMilestone: { disposition: "excluded", reason: "Configuration for ProjectType: the standard plan a kind of project starts from." },
  ProjectStakeholder: { disposition: "excluded", reason: "Meaningless without its Project, and its user half is an access grant rather than data." },
  ProjectDocument: { disposition: "excluded", reason: "Files live with their project. Same reasoning as EmployeeDocument: a migration moves records, and the files are fetched separately." },
  ProjectMilestone: { disposition: "excluded", reason: "The plan a project is measured against. Part of a Project and meaningless on its own." },
  ProjectBillingMilestone: { disposition: "excluded", reason: "Part of a Project. What was actually invoiced is already exported with the documents." },
  ProjectRisk: { disposition: "excluded", reason: "The risk and issue log for one Project, and unreadable separated from the work it describes." },
  ProjectUpdate: { disposition: "excluded", reason: "The written history of one Project. Part of it, and worthless as a standalone list of paragraphs." },
  ProjectCredential: { disposition: "excluded", reason: "Never exported, under any circumstance. An export is a file that leaves the server and loses every protection this module has — the encryption, the password prompt, the reveal log. A customer's admin passwords in a spreadsheet in somebody's downloads folder is the exact outcome the module exists to prevent." },
  CredentialReveal: { disposition: "archive", reason: "Immutable history: who opened which stored secret and when. Kept for the same reason as AuditLog, and for deciding what needs rotating after somebody leaves." },
  VaultCredential: { disposition: "excluded", reason: "Never exported, under any circumstance. An export is a file that leaves the server and loses every protection this module has — the encryption, the password prompt, the reveal log, the notification to the owner. The company's registrar and banking passwords sitting in a spreadsheet in somebody's downloads folder is the precise outcome the module exists to prevent." },
  VaultShare: { disposition: "excluded", reason: "An access grant rather than data, and meaningless away from the credential it grants access to." },
  VaultPin: {
    disposition: "excluded",
    reason:
      "Which credentials somebody keeps at the top of their own list. A preference about their screen, like TablePreference — and one person’s, so exporting it would put their shortlist in a file somebody else reads.",
  },
  VaultReveal: { disposition: "archive", reason: "Immutable history: who opened which stored secret, how they were entitled to it, and when. This is the record that answers what has to be rotated after somebody leaves." },
  CredentialTag: { disposition: "excluded", reason: "Configuration for the vault — the category and access-type lists. Rebuilt on the target rather than migrated with the data." },
  InternalFeedback: { disposition: "excluded", reason: "Never exported. An export is a file that leaves the server, and every protection here is a property of where the data sits: the missing author column, the coarsened date, the absent audit trail. A spreadsheet of anonymous grievances beside a spreadsheet of logins is a re-identification exercise waiting to happen." },
  FeedbackQuota: { disposition: "excluded", reason: "A per-person daily counter with no content. Exporting it alongside the feedback would hand somebody both halves of the ballot box, which is the one thing the design exists to prevent." },
  Survey: { disposition: "excluded", reason: "Internal forms and their questions. Configuration for a feature that does not exist in a target CRM." },
  SurveyQuestion: { disposition: "excluded", reason: "Part of a Survey, and meaningless separated from the form it belongs to." },
  SurveyTarget: { disposition: "excluded", reason: "Who a form was aimed at. An audience list rather than data about a customer." },
  SurveyParticipation: { disposition: "excluded", reason: "That somebody answered a form. Never exported beside the responses, for the same ballot-box reason as FeedbackQuota." },
  SurveyResponse: { disposition: "excluded", reason: "Answers to an internal form, anonymous by design. The anonymity is a property of the tables they sit in, and an export loses it." },
  SurveyAnswer: { disposition: "excluded", reason: "Part of a SurveyResponse, and carries the same anonymity guarantee." },
  VisitorInvite: { disposition: "excluded", reason: "A pending invitation carries a live code that lets somebody sign in at reception, so it is a credential with an expiry rather than a record. Arrived ones are already captured by the VisitorEntry they became." },
  VisitorKiosk: { disposition: "excluded", reason: "A reception tablet's configuration, and its token is a live credential that needs no login. Exporting it would put a key to the staff directory in a file that leaves the server." },
  VisitorCompany: { disposition: "excluded", reason: "The companies visitors say they are from. Deliberately not the CRM company list and not a substitute for it — half of it is names typed at a reception desk, unverified and often misspelt, which is exactly the wrong thing to migrate into a target system as customer data." },
  VisitorEntry: { disposition: "archive", reason: "The visitor book: who came to the building, when, and who they saw. Immutable history with a retention obligation of its own, and nothing a target CRM has a place for." },
  VisitorCompanion: { disposition: "archive", reason: "The people who came in alongside a visitor. Part of the same book entry and kept for the same reason." },
  Handover: { disposition: "archive", reason: "Immutable history — who moved whose work, when and why. It records decisions about this system's own users, so there is nothing in a target CRM for it to become, but it is the only account of why a book of business changed hands." },
  HandoverLine: { disposition: "archive", reason: "The per-area detail of a Handover, and meaningless without it." },
  BackupSchedule: {
    disposition: "excluded",
    reason:
      "What time this installation dumps itself, and how many dumps it keeps. Operational configuration for a machine, not data about the business — the target system backs itself up on its own terms.",
  },
  VendorStatement: {
    disposition: "archive",
    reason:
      "What a distributor billed us, month by month, and what we concluded about it. Immutable history with a commercial purpose — it is the evidence behind a credit note claim — but nothing a target CRM has a place for.",
  },
  VendorStatementLine: {
    disposition: "archive",
    reason:
      "The per-line detail of a VendorStatement, including who cleared each exception and why. Meaningless apart from the statement it belongs to, and kept for the same reason.",
  },
  VendorStatementMapping: {
    disposition: "excluded",
    reason:
      "Which column in one distributor's spreadsheet means what. Configuration for reading a file format, rebuilt on the target in the time it takes to upload one statement.",
  },
  DesktopAlertChoice: {
    disposition: "excluded",
    reason: "Which desktop pop-ups one of our own staff wants from this app. A preference about this installation's alerts, like NotificationPreference — nothing a target could use.",
  },
  NotificationPreference: {
    disposition: "excluded",
    reason:
      "Which of our own alerts one of our own staff has turned down. A preference about a bell in this app, like TablePreference — it describes a feature the target does not have, and the person it belongs to is an employee rather than a customer.",
  },
  PortalSettings: {
    disposition: "specification",
    reason:
      "Whether customers get a portal and what it shows them. Configuration for a feature of this installation — exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending a target could load it.",
  },
  PortalLogin: {
    disposition: "excluded",
    reason:
      "Never exported, under any circumstance. Each row holds a live bearer token that opens a customer's subscriptions, invoices and tickets to whoever has it. An export is a file that leaves the server and loses every protection this module has — the expiry, the revocation, the master switch — so a spreadsheet of these is a spreadsheet of working keys to other people's accounts.",
  },
  PortalRequest: {
    disposition: "archive",
    reason:
      "What customers asked for and what we did about it. Immutable history — the record of a conversation that started outside this system — and nothing a target CRM has a place for.",
  },
  Backup: {
    disposition: "excluded",
    reason:
      "The log of when this instance dumped itself, and to which folder on which machine. It describes the operation of this installation rather than the business — a target system has its own backups, and a filename plus a schema version means nothing over there. The dumps themselves are not in the database and never leave through an export.",
  },
  AssignmentChange: { disposition: "archive", reason: "History: who looked after each company, customer and lead, and when that changed. Written by the database itself; archived with the audit log it is read beside, never migrated." },
  AuditLog: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  BankAccount: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  BankReconciliation: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  BankStatementLine: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  BiometricDevice: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  BiometricDeviceAlert: { disposition: "specification", reason: "Whether HR was told a terminal is offline — passing state, remade by the next heartbeat. Specified, not loaded." },
  BiometricPunch: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  BrandingSettings: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  TerminologySettings: {
    disposition: "specification",
    reason:
      "Configuration rather than records: the workspace's own words for the app's nouns and its names for an order's statuses (Settings → Wording). Described in the workflow specification, so the target can be set up to speak the same way.",
  },
  Celebration: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  CelebrationSeen: { disposition: "excluded", reason: "Whether somebody dismissed a birthday banner." },
  SupportEmail: { disposition: "archive", reason: "Tickets by email: each ticket's conversation with the customer, either way. History, exported to the archive bundle beside the tickets." },
  SupportEmailAttachment: { disposition: "archive", reason: "The files that came with support emails, kept with the conversation they belong to." },
  SupportMailSettings: { disposition: "specification", reason: "Configuration rather than records: whether a new ticket by email is acknowledged, and who it goes to." },
  Wish: { disposition: "excluded", reason: "Who wished whom on a birthday or work anniversary: the moment itself, not a business record." },
  ContactVerification: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  DepreciationCharge: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  DocumentCounter: { disposition: "specification", reason: "The current value of a numbering series. The series definition exports; its counter is state." },
  DocumentNumberSetting: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  DocumentSeries: { disposition: "specification", reason: "Configuration rather than records: one GST registration's or one branch's numbering series. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  Branch: { disposition: "specification", reason: "Configuration rather than records: the company's places of business, their addresses and printed overrides. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  GstRegistration: { disposition: "specification", reason: "Configuration rather than records: the company's GSTINs and each one's intra-state e-way threshold. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded. Its IRP credentials never leave, encrypted or not — they are issued to this installation." },
  DocumentApprovalPolicy: {
    disposition: "specification",
    reason:
      "Who signs off each kind of document. Configuration rather than records, and it names roles and people by id — neither of which survives a move to a system with its own idea of both. Exported in the workflow specification so the rule can be rebuilt deliberately rather than loaded into a shape that would silently approve the wrong things.",
  },
  EmployeeDocument: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  EmployeeLetter: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  EmploymentHistory: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  Expense: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  FinalSettlement: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  ExchangeRate: { disposition: "specification", reason: "Reference figures rather than records: what each foreign currency was worth on a day, fetched or typed (owner, 30 Oct 2026). Described in the workflow specification; any target looks its own rates up." },
  FxRevaluation: { disposition: "archive", reason: "Immutable history: a period-end revaluation of foreign balances and the two journal entries it posted (owner, 30 Oct 2026). Exported to the archive bundle with the journal; no target CRM has a place for it." },
  FiscalYearClose: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  FixedAsset: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  IpRule: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  NetworkAddress: { disposition: "excluded", reason: "A cache of addresses and their looked-up places, rebuilt as people sign in. Nothing in it is a record of anything." },
  CustomerStats: { disposition: "excluded", reason: "A cache of each customer's history with us and its loyalty tier (owner, 31 Oct 2026), worked out daily from the orders, invoices and payments that are exported themselves." },
  LoyaltySettings: { disposition: "specification", reason: "Configuration rather than records: the numbers each loyalty tier is decided by (Settings › Customer loyalty). Described in the workflow specification." },
  // Loyalty & offers (Phase 0 C — src/lib/loyalty).
  LoyaltyProgram: { disposition: "specification", reason: "Configuration rather than records: how points are earned, what they are worth and when they expire (Loyalty › Settings). Described in the workflow specification." },
  LoyaltyOffer: { disposition: "specification", reason: "Configuration rather than records: the coupons and rewards running, with their dates and limits. Described in the workflow specification, to be set up again in the target's own loyalty tool." },
  LoyaltyMember: { disposition: "archive", reason: "Each customer's points balance, birthday and referrer. Exported to the archive bundle: no target CRM loads another system's points, and what a customer is owed has to be honoured from the record." },
  LoyaltyEntry: { disposition: "archive", reason: "Immutable history: every point earned, redeemed and expired. Exported to the archive bundle with the bills it names; no target CRM has a place for it." },
  LoyaltyCode: { disposition: "archive", reason: "Personal codes given to customers (birthdays, anniversaries, by hand) and whether they were used. Exported to the archive bundle; codes don't work anywhere else." },
  LoyaltyApplication: { disposition: "archive", reason: "What points and offers were taken off which bill. Already in the bills' own discounts, which are exported; kept in the archive bundle as their history." },
  RoleAccessPolicy: { disposition: "specification", reason: "Who may sign in on what and from where, per role. Configuration, and keyed on roles by id — rebuilt deliberately rather than loaded." },
  PasswordResetToken: { disposition: "excluded", reason: "One-hour links to set a new password — secrets, and gone within the hour anyway." },
  SignIn: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  UserDevice: { disposition: "excluded", reason: "A device is a hash of a cookie in one of this installation's browsers. It identifies nothing anywhere else, and carrying it over would only carry over approvals nobody can re-check." },
  AppDevice: { disposition: "excluded", reason: "A phone signed in to the Deskzo app: a digest of its secret and its push address. It signs in to this installation only; carried over, it would sign in to nothing." },
  AppPairing: { disposition: "excluded", reason: "One-time codes for signing a phone in, good for minutes — secrets, and gone soon after." },
  WebVisitor: { disposition: "excluded", reason: "Who visited the website, from an agreement given to this system: a browser's digest, its device and network, and which contact it turned out to be. Means nothing elsewhere, and goes after a year." },
  WebPageView: { disposition: "excluded", reason: "The pages a website visitor opened, kept a year; their IP address 90 days. Behaviour data, collected for this system, with no place in a target's records." },
  AppCallRequest: { disposition: "excluded", reason: "A \"Ring my phone\" request lives two minutes; the call it leads to is kept as a call log." },
  UserAccessPolicy: { disposition: "specification", reason: "Which kinds of device one person may use, over their role's rule. Configuration, keyed on people by id — rebuilt deliberately rather than loaded." },
  ActivityAward: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  MarketingAsset: { disposition: "archive", reason: "Pictures from uploaded email templates, kept so mail already sent still shows them. Exported to the archive bundle with the templates' history rather than migrated." },
  MarketingList: { disposition: "archive", reason: "Who was uploaded for a mass mail, and the consent statement they were uploaded under — evidence to keep, not configuration to load. The people themselves travel as contacts." },
  MarketingListMember: { disposition: "archive", reason: "Which contacts were on which uploaded list — part of the consent evidence, archived with the list." },
  CopilotSettings: { disposition: "excluded", reason: "Which AI provider this installation uses, with its keys encrypted under this installation's secret. Meaningless — and undecryptable — anywhere else." },
  CopilotConversation: { disposition: "excluded", reason: "People's private chats with Deskzo AI. Not business records, and not something to carry into another system." },
  CopilotMessage: { disposition: "excluded", reason: "The turns of a private Deskzo AI chat, including what it looked up — copies of records that travel as themselves." },
  CopilotUsage: { disposition: "excluded", reason: "How many AI tokens each person used per day, for this installation's allowance. Billing state, not a record." },
  CopilotProposal: { disposition: "excluded", reason: "What Deskzo AI drafted — tasks, notes, leads and changes to a lead; the ones confirmed are in the ordinary records, which travel as themselves." },
  CompanyLock: { disposition: "excluded", reason: "Whether this installation's CRM is locked for everybody but the super admin, and the notice shown. A switch, not a record." },
  MailReadSettings: { disposition: "specification", reason: "Whether the AI teammates may read connected mailboxes — configuration. Specified, not loaded." },
  MailReadGrant: { disposition: "excluded", reason: "Which agent may read which person's mailbox — tied to this installation's mailbox connections, which don't move." },
  MailReadCursor: { disposition: "excluded", reason: "How far a connected mailbox has been read — meaningless without the connection." },
  PrivacySettings: { disposition: "specification", reason: "Who answers privacy concerns and which notice is current — configuration rather than records. Specified, not loaded." },
  PrivacyNotice: { disposition: "specification", reason: "The privacy notice's versions — the workspace's words, configuration rather than records. Specified, not loaded." },
  PrivacyNoticeSend: { disposition: "excluded", reason: "Which contact was sent which notice, by this installation's mail — a sending log, not the company's record." },
  EmailContactSuggestion: { disposition: "excluded", reason: "Senders read from people's own mailboxes, waiting to be added as contacts — read again where each mailbox is connected." },
  TicketAiNote: { disposition: "excluded", reason: "Kabir's AI drafts and summaries for a ticket's team — written again from the ticket where Kabir is on." },
  EmailContactFill: { disposition: "excluded", reason: "What Contacts from email filled on contacts, for its Undo — the contacts themselves carry the values." },
  EmailTypeScore: { disposition: "excluded", reason: "Customer-or-vendor points summed from the emails read — worked out again as mail is read." },
  EmailContactSkip: { disposition: "excluded", reason: "The Skip List of Contacts from email — tied to this installation's mailbox reading." },
  MailMessage: { disposition: "excluded", reason: "Emails read from people's own mailboxes for the AI teammates — a copy of the mailbox, not the company's record; each mailbox is read again where it's connected." },
  MailReadLog: { disposition: "excluded", reason: "The record of what the AI teammates read — goes with the emails it names." },
  MailConnection: { disposition: "excluded", reason: "A person's connection to their own mailbox — Outlook, Gmail or Zoho Mail: a provider token encrypted under this installation's secret. Useless anywhere else — each person connects again." },
  CalendarAccount: { disposition: "excluded", reason: "Where a person's calendar sync got to — Outlook's delta link, Google's sync token, the next run due. Meaningless outside this installation; it starts again when they connect." },
  CalendarEvent: {
    disposition: "excluded",
    reason:
      "A copy of each person's own Outlook, Google or Zoho calendar, kept in step with it; the calendar itself stays the record, and the meetings scheduled from leads, customers and tickets are in it. A meeting held is on its lead's timeline as an activity, which is exported.",
  },
  DocumentRenderGrant: { disposition: "excluded", reason: "Two-minute passes for the server to print a document it is emailing. Spent or expired within minutes; nothing to carry." },
  CompanyMergeJob: { disposition: "excluded", reason: "A bulk merge in progress and how it went. The merges themselves are in the companies and the audit log; nothing to carry." },
  NurtureEnrolment: { disposition: "excluded", reason: "A lead being followed up by Deskzo AI. The emails it sent are in the mail log and on the lead; nothing to carry." },
  NurtureTouch: { disposition: "excluded", reason: "The emails of a nurture, drafted or sent. Sent ones are in the mail log." },
  NurtureReply: { disposition: "excluded", reason: "Deskzo AI's reading of a reply to a nurture email. The reply itself is on the lead." },
  AiDraftRecord: { disposition: "excluded", reason: "An AI teammate's draft beside what was sent — for its scorecard. The emails themselves are in the mail log." },
  AiFeedback: { disposition: "excluded", reason: "Thumbs up or down on an AI teammate's work, for its scorecard." },
  ReengageEmail: { disposition: "excluded", reason: "Tara's check-in emails to quiet customers. Sent ones are in the mail log." },
  ReengageSettings: { disposition: "specification", reason: "Configuration rather than records: whether Tara re-engages quiet customers, after how long, how many a day." },
  AiHouseStyle: { disposition: "specification", reason: "Configuration rather than records: how the workspace's AI teammates write." },
  CollectionChase: { disposition: "excluded", reason: "A payment chase email Deskzo AI drafted and a person sent. Sent ones are in the mail log and the customer's payment follow-ups." },
  CollectionReply: { disposition: "excluded", reason: "A customer's reply to a chase email and what Deskzo AI read in it. What was done with it is in the payment follow-ups and tasks." },
  BillReading: { disposition: "excluded", reason: "A vendor's bill as uploaded for Deskzo AI to read, and what it read. The bill made from it is carried; the file itself is the vendor's, kept with their documents." },
  BankLineGuess: { disposition: "excluded", reason: "Who Deskzo AI read a bank statement line as from — a guess for a person to confirm, never a booking. The payments confirmed from it are carried." },
  Desk: { disposition: "specification", reason: "Configuration rather than records: the internal help desk's desks." },
  DeskRequestType: { disposition: "specification", reason: "Configuration rather than records: what each help desk may be asked for." },
  DeskRequest: { disposition: "excluded", reason: "Colleagues' requests to the internal help desk, promised to nobody but whoever asked, the desk and the super admin." },
  DeskRequestMessage: { disposition: "excluded", reason: "The conversation on a help desk request — the same promise." },
  DeskApproval: { disposition: "excluded", reason: "Who approved a help desk request — the same promise." },
  DeskRequestStep: { disposition: "excluded", reason: "The desk's own steps on a help desk request — the same promise." },
  DeskRequestFile: { disposition: "excluded", reason: "Files on a help desk request — the same promise." },
  HrDeskQuestion: { disposition: "excluded", reason: "Questions people asked the HR desk and their answers — a help desk's conversation, not HR records; the records it answered from are carried." },
  HrDeskSettings: { disposition: "specification", reason: "Configuration rather than records: whether the HR desk answers, and who gets what it passes on." },
  HrDeskFile: { disposition: "specification", reason: "Configuration rather than records: which AI Knowledge files the HR desk may answer from." },
  CollectionAutoRun: { disposition: "excluded", reason: "Which customers Deskzo AI drafted a chase email for by itself, one morning. The drafts themselves are chase emails; nothing to carry." },
  CollectionAgentSettings: { disposition: "specification", reason: "Configuration rather than records: whether Deskzo AI drafts chase emails by itself, for which dues, how many a day, and who gets its Monday note." },
  NurtureSettings: { disposition: "specification", reason: "Configuration rather than records: whether Deskzo AI may nurture leads, and how many emails a day." },
  AutoPlanRun: { disposition: "excluded", reason: "Which leads Deskzo AI planned by itself. Its plans and tasks are carried as they are." },
  AutoPlanSettings: { disposition: "specification", reason: "Configuration rather than records: whether new leads are planned by Deskzo AI, and how many a day." },
  ResearchPlan: { disposition: "excluded", reason: "Deskzo AI's suggested next steps on a lead or company, made again with a click. The tasks it became are carried as tasks." },
  CustomerMailSend: { disposition: "excluded", reason: "The last two days of emails to customers, counted for the 24-hour limit. Spent within a day; nothing to carry." },
  CustomerEmailSettings: { disposition: "specification", reason: "Configuration rather than records: whether a booking emails its guest, and the most emails one customer gets in 24 hours." },
  DocumentEmailTemplate: { disposition: "specification", reason: "The wording sent with an emailed document, per type. Configuration rather than records." },
  DocumentPrintTemplate: { disposition: "specification", reason: "How each kind of document looks on paper — its layout, colour, wording and what it shows, one the default per type. Configuration rather than records." },
  HelpDesk: { disposition: "specification", reason: "The helpline number, hours and support address shown on the dashboard. Configuration rather than records — set again in a new system." },
  HelpLink: { disposition: "specification", reason: "Links to help articles and training videos listed in the rail. An index of material that lives elsewhere; configuration, not records." },
  Announcement: { disposition: "archive", reason: "What's new posts — what the company told its people, and when. History worth keeping, with no place in a target CRM." },
  MaintenanceMode: { disposition: "excluded", reason: "Whether this installation is down for maintenance right now, and until when. A switch, not a record — it means nothing anywhere else." },
  CompanyMerge: { disposition: "archive", reason: "Which duplicate companies were merged into which, with what each looked like and what moved. The record of a decision, exported to the archive bundle; the surviving company travels as itself." },
  CompanyDuplicateDismissal: { disposition: "excluded", reason: "Pairs of companies somebody said are not duplicates, so the list stops offering them. A note to this installation's duplicate finder, keyed on its own ids — meaningless anywhere else." },
  CustomerCategory: { disposition: "specification", reason: "How customers are grouped, with icons, colours and handling notes. Configuration rather than records — rebuilt deliberately in a new system rather than loaded; each company's place in it travels as a label on the company." },
  Prize: { disposition: "specification", reason: "What is up for grabs, per place and period. Configuration rather than records — rebuilt deliberately in a new system rather than loaded." },
  PrizeWinner: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  PrizeAnnouncement: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  ActivityAwardSettings: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  SalesCelebrationSettings: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  ForecastCommit: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  ForecastStageWeight: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  FormAccessGrant: {
    disposition: "specification",
    reason:
      "Who may see, change, invite to and read each form. Configuration that names people and roles by id — neither survives a move to a system with its own idea of both — so it is described in the workflow specification to be rebuilt deliberately, not loaded into a shape that would share customers' answers with the wrong people.",
  },
  FormInvite: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  FormSubmission: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  Holiday: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  InboundForm: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  IncentiveEarning: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  IncentiveScheme: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  IncentiveSlab: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  Designation: { disposition: "specification", reason: "The workspace's list of contact designations, each with its type. Configuration rather than records — rebuilt in a new system rather than loaded; each contact's designation travels as a label on the contact." },
  ComplianceFiling: { disposition: "archive", reason: "Which GST and TDS filings were marked done, and when — a record of the old system's own, not something another system loads." },
  CompanyTypeOption: { disposition: "specification", reason: "The workspace's list of company types (Settings › Lists). Configuration rather than records — rebuilt in a new system rather than loaded; each company's type travels on the company." },
  LeadSourceOption: { disposition: "specification", reason: "The workspace's list of lead sources (Settings › Lead sources, src/lib/leads/source-options.ts), each counting as one of Deskzo's channels. Configuration rather than records — rebuilt in a new system rather than loaded; each lead's channel travels on the lead." },
  Industry: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  JournalEntry: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  JournalLine: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  Journey: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  JourneyEnrolment: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  JourneyStep: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  LeaveRequest: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  LeaveType: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  LedgerAccount: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  LedgerLock: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  MarketingMessage: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  MarketingTick: { disposition: "excluded", reason: "A scheduler run log, meaningless outside this codebase." },
  MessageEvent: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  MessagingProvider: { disposition: "specification", reason: "Mail and WhatsApp provider credentials, encrypted at rest. They have no legitimate export." },
  Notification: { disposition: "archive", reason: "Transient in-app alerts. Nothing is lost by leaving them behind." },
  OrganisationBankAccount: { disposition: "specification", reason: "Configuration rather than records: the organisation's own accounts, printed on its documents. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  OrganisationSettings: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  PageLayout: {
    disposition: "excluded",
    reason: "Where somebody dragged the cards on a page. A preference about their own screen, like TablePreference.",
  },
  PayrollRun: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  Payslip: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  PermissionChange: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  Role: {
    disposition: "specification",
    reason:
      "Configuration rather than records, and the half that gives `RolePermission` its meaning — a table of permissions keyed on roles nobody can name describes nothing. Exported in the workflow specification, where a role appears with its name, its description and every permission it grants, which is what somebody rebuilding this on another system actually needs. It is not loadable: the target has its own idea of what a role is.",
  },
  RoleAccessLevel: { disposition: "specification", reason: "How far a role reaches over each record type — configuration rather than records, the other half of RolePermission. Specified, not loaded: the target has its own idea of what a role sees." },
  RoleFieldPolicy: { disposition: "specification", reason: "What a role sees of each sensitive lead field — masked, restricted, unmaskable — configuration rather than records, as RolePermission is. Specified, not loaded: the target has its own idea of field security." },
  RolePermission: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  RoleUnmaskLimit: { disposition: "specification", reason: "How many leads a day a role may unmask — configuration rather than records. Specified, not loaded." },
  SalaryStructure: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  ScreenshotAllowance: { disposition: "excluded", reason: "A per-day counter. The evidence it counts lives in ActivityLog." },
  SecurityPolicy: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  SecuritySettings: { disposition: "specification", reason: "Sign-in policy, including the SSO client secret. The policy is specified; the secret never leaves." },
  UserSsoIdentity: { disposition: "archive", reason: "Which Microsoft, Google or Zoho identity each account signs in with. Bound to this workspace's sign-in apps; a new system binds its own on first sign-in." },
  SignInRule: { disposition: "specification", reason: "How a person or everybody in a role may sign in — Microsoft only, single sign-on, password only. The rules are specified; they name people and roles by key." },
  WorkplaceSettings: { disposition: "specification", reason: "Which of Microsoft 365, Google Workspace and Zoho the company uses, for signing in and for mailboxes, with their app IDs. The choices are specified; the client secrets never leave." },
  StickyNote: {
    disposition: "archive",
    reason:
      "Somebody's own notes. They leave in the archive bundle because they are the company's content and a PRIVATE note is readable by nobody else — including by whoever runs the export — so there is no honest way to load them into a target as anybody's record. A note that belongs on an account should be written on the account.",
  },
  StockMovement: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  SystemModule: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  IndiamartConnection: { disposition: "excluded", reason: "The company's IndiaMART Lead Manager key and push address (src/lib/indiamart): a secret encrypted under this installation's keys, never exported — connect again elsewhere." },
  IndiamartEnquiry: { disposition: "excluded", reason: "Which IndiaMART enquiries were brought in, to keep each one once: bookkeeping for the reads. The leads themselves travel, marked IndiaMART." },
  NinetyNineAcresConnection: { disposition: "excluded", reason: "The company's 99acres sign-in (src/lib/99acres): a secret encrypted under this installation's keys, never exported — connect again elsewhere." },
  ApiHook: { disposition: "excluded", reason: "A webhook subscription made with an API key (src/lib/api/hooks — Zapier's instant triggers): an outside app's address and a signing secret encrypted under this installation's keys, never exported — Zapier subscribes again when its Zap is turned on." },
  ApiHookEvent: { disposition: "excluded", reason: "What happened, waiting to be posted to webhook subscriptions: bookkeeping for the posts, gone within a day." },
  ApiHookDelivery: { disposition: "excluded", reason: "The log of posts to webhook subscriptions, kept seven days: what was sent where, and whether it worked. The records themselves travel." },
  NinetyNineAcresEnquiry: { disposition: "excluded", reason: "Which 99acres enquiries were brought in, to keep each one once: bookkeeping for the reads. The leads themselves travel, marked 99acres." },
  MagicbricksConnection: { disposition: "excluded", reason: "The company's MagicBricks Pull API key and push address (src/lib/magicbricks): secrets encrypted under this installation's keys, never exported — connect again elsewhere." },
  HousingConnection: { disposition: "excluded", reason: "The company's Housing.com API key and push address (src/lib/housing): secrets encrypted under this installation's keys, never exported — connect again elsewhere." },
  HousingEnquiry: { disposition: "excluded", reason: "Which Housing.com enquiries were brought in, to keep each one once: bookkeeping for the reads and pushes. The leads themselves travel, marked Housing.com." },
  MagicbricksEnquiry: { disposition: "excluded", reason: "Which MagicBricks enquiries were brought in, to keep each one once: bookkeeping for the reads and pushes. The leads themselves travel, marked MagicBricks." },
  Msg91Connection: { disposition: "excluded", reason: "The company's MSG91 auth key (src/lib/msg91): a secret encrypted under this installation's keys, never exported — connect again elsewhere." },
  SmsUse: { disposition: "specification", reason: "What SMS is used for and with which MSG91 template (Settings › SMS messages) — configuration rather than records. Specified, not loaded." },
  SmsSend: { disposition: "excluded", reason: "Which SMS reminders already went, to send each once: bookkeeping for the heartbeat. The messages themselves are on the mail log." },
  JustdialConnection: { disposition: "excluded", reason: "The company's JustDial listing's secret address (src/lib/justdial): a secret encrypted under this installation's keys, never exported — a new system gives JustDial its own." },
  IntegrationHealth: { disposition: "excluded", reason: "How each integration has been going here and whether it's paused (src/lib/integrations/health.ts) — this server's own bookkeeping, which starts afresh anywhere else." },
  JustdialEnquiry: { disposition: "excluded", reason: "Which JustDial enquiries were brought in, to keep each one once: bookkeeping for the address. The leads themselves travel, marked JustDial." },
  SmsSettings: { disposition: "specification", reason: "Which account SMS goes through, MSG91 or Twilio (Settings › SMS messages) — configuration rather than records. Specified, not loaded." },
  TwilioConnection: { disposition: "excluded", reason: "The company's Twilio Auth Token (src/lib/twilio): a secret encrypted under this installation's keys, never exported — connect again elsewhere." },
  TwilioMessage: { disposition: "excluded", reason: "Each SMS Twilio accepted and the statuses it posted back: bookkeeping for the delivery reports. The messages themselves are on the mail log." },
  IntegrationSwitch: { disposition: "specification", reason: "Which integrations the company switched off (Settings › Integrations) — configuration rather than records, as SystemModule is. Specified, not loaded." },
  TablePreference: { disposition: "excluded", reason: "Which table columns somebody likes. A preference, not data." },
  UnmaskEvent: { disposition: "archive", reason: "Immutable history: every attempt to unmask a lead, with the fields concerned and never their values. Kept for the same reason as CredentialReveal, and read only by the super admin (src/actions/unmask-log.ts)." },
  UnmaskUsage: { disposition: "excluded", reason: "A per-day counter of the leads somebody unmasked, for the daily limit. The evidence it counts lives in UnmaskEvent." },
  UnmaskSettings: { disposition: "specification", reason: "The workspace's default daily unmask limit (owner, 5 Nov 2026 — audit M-10) — configuration rather than records. Specified, not loaded." },
  Target: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  UserAccessLevel: { disposition: "specification", reason: "One person's own reach over a record type, over their role's — configuration rather than records, as UserPermission is. Specified, not loaded." },
  UserDailyActivity: { disposition: "excluded", reason: "Heartbeat-derived time tracking, specific to this application's own measure of activity." },
  UserFieldPolicy: { disposition: "specification", reason: "One person's own field access over their role's — configuration rather than records, as UserPermission is. Specified, not loaded." },
  UserPermission: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  UserPhoto: { disposition: "archive", reason: "Binary, served from its own route and referenced by the user record rather than inlined into a bundle." },
  UserUnmaskLimit: { disposition: "specification", reason: "One person's own daily unmask limit over their role's — configuration rather than records. Specified, not loaded." },
  // Owner, 12 Nov 2026 — Phase 4 lead limits, audit H.6 (src/lib/leads/limits.ts).
  RoleLeadLimit: { disposition: "specification", reason: "How many open leads a role's people may hold, and be given a day and a month — configuration rather than records. Specified, not loaded." },
  RoleLeadReach: { disposition: "specification", reason: "Whether a role's leads, as far as the account, also reach the ones its people own and made — configuration rather than records. Specified, not loaded." },
  UserLeadReach: { disposition: "specification", reason: "One person's own answer to that, over their role's — configuration rather than records. Specified, not loaded." },
  UserLeadLimit: { disposition: "specification", reason: "One person's own lead limits over their role's — configuration rather than records. Specified, not loaded." },
  LeadLimitSettings: { disposition: "specification", reason: "Whether the database's lead-limit backstop warns or refuses, and the zone its day is counted in — configuration rather than records. Specified, not loaded." },
  LeadUsage: { disposition: "excluded", reason: "A per-month counter of the leads created, for the plan's monthly lead cap. The leads it counts export as records; a new CRM keeps its own count." },
  LeadLimitWarning: { disposition: "excluded", reason: "Diagnostics: writes the database's lead-limit backstop let through past somebody's limit, for finding a path that skips the app's check. Nothing a target CRM could load or act on." },
  Workbook: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  WorkbookAssignee: { disposition: "specification", reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded." },
  WorkbookRecord: { disposition: "archive", reason: "Immutable history. Exported to the archive bundle rather than migrated: no target CRM has a place for it, and the retention obligation does not move with the software." },
  // Smart Lists, Notion-style (owner, 20 Nov 2026 — src/lib/smart-lists).
  WorkbookProperty: { disposition: "specification", reason: "A Smart List's own columns — configuration rather than records, as the list itself is. Specified, not loaded." },
  WorkbookView: { disposition: "specification", reason: "A Smart List's saved views — configuration rather than records. Specified, not loaded." },
  WorkbookValue: { disposition: "archive", reason: "What was written in a Smart List's own columns, per company. Exported to the archive bundle: no target CRM has a place for one list's columns." },
  WorkbookRowPage: { disposition: "archive", reason: "Notes and a checklist about a company inside one Smart List. Exported to the archive bundle beside the list's values." },
  // Smart Lists with rows of their own (owner, 20 Nov 2026 — src/lib/smart-lists/own-rows.ts).
  WorkbookRow: { disposition: "archive", reason: "A row a Smart List keeps of its own — a backlink, a unit, a candidate — with its notes and checklist. Exported to the archive bundle: no target CRM has a place for one list's rows." },
  WorkbookRowValue: { disposition: "archive", reason: "What was written in a Smart List's own columns for one of its own rows. Exported to the archive bundle beside the rows." },
  WorkbookRowSettings: { disposition: "specification", reason: "What a Smart List's title column is called and the template it began from — configuration. Specified, not loaded." },
  // Smart Lists phase 2 (owner, 20 Nov 2026).
  WorkbookViewQuery: { disposition: "specification", reason: "A Smart List view's filters and sort — configuration, as the view is. Specified, not loaded." },
  WorkbookReminder: { disposition: "specification", reason: "Who a Smart List's Date column reminds, and how many days before — configuration. Specified, not loaded." },
  WorkbookReminderSent: { disposition: "excluded", reason: "Which Smart List dates were already reminded about, so each is reminded once. Bookkeeping of this install." },
  WorkbookFile: { disposition: "archive", reason: "Files attached in a Smart List's Files column — screenshots, photos, certificates. Exported to the archive bundle beside the list's values." },
  // Smart Lists phase 3 (owner, 20 Nov 2026).
  WorkbookRowChange: { disposition: "archive", reason: "What changed in a Smart List row, who changed it and when. Immutable history — exported to the archive bundle." },
  WorkbookRowComment: { disposition: "archive", reason: "Comments on a row of a Smart List of its own. Exported to the archive bundle beside the list's rows." },
  WorkbookForm: { disposition: "specification", reason: "A form that adds rows to a Smart List — configuration. Specified, not loaded." },
  // Smart Lists phase 4 (owner, 20 Nov 2026).
  WorkbookAccess: { disposition: "specification", reason: "Who may see a Smart List and fill it in — access configuration. Specified, not loaded." },
  WorkbookMember: { disposition: "specification", reason: "The people and departments a Smart List is open to — access configuration. Specified, not loaded." },
  WorkbookColumnSetup: { disposition: "specification", reason: "Which columns a Smart List's table shows and in what order — configuration. Specified, not loaded." },
  WorkbookViewOptions: { disposition: "specification", reason: "A Smart List view's settings, such as a timeline's end column — configuration. Specified, not loaded." },
  WorkbookPublicForm: { disposition: "specification", reason: "A Smart List form's public link and the consent it asks — configuration. Specified, not loaded." },
  WorkbookFormSubmission: { disposition: "archive", reason: "Answers to a Smart List's public form and what became of them. Exported to the archive bundle." },
  WorkbookRepeat: { disposition: "specification", reason: "Rows a Smart List adds on a schedule — configuration. Specified, not loaded." },
  WorkbookTemplate: { disposition: "specification", reason: "A company's own Smart List template: columns, choices and views — configuration. Specified, not loaded." },
  // Deskzo Connect (owner, 20 Nov 2026 — src/lib/connect).
  Connection: { disposition: "specification", reason: "The outside companies a workspace works alongside — configuration of who may be invited, not records. Specified, not loaded." },
  Guest: { disposition: "specification", reason: "People of another company invited to see shared lists — access configuration, as staff accounts' permissions are. Specified, not loaded." },
  GuestCode: { disposition: "excluded", reason: "Hashes of short-lived sign-in codes. Worthless outside this install, and secret." },
  GuestSession: { disposition: "excluded", reason: "Hashes of guests' browser sessions. Worthless outside this install, and secret." },
  GuestTerritory: { disposition: "specification", reason: "Which states a Deskzo Connect guest sees companies in — configuration. Specified, not loaded." },
  ListRowCommentAudience: { disposition: "excluded", reason: "Which team of guests a shared Smart List comment went to — goes with the comment, which isn't carried over." },
  ListShareColumns: { disposition: "specification", reason: "Which of a list's guest columns one share shows — configuration. Specified, not loaded." },
  ListShareScope: { disposition: "specification", reason: "Which Checkbox column narrows a list shared with a guest — configuration. Specified, not loaded." },
  WorkbookGuestSettings: { disposition: "specification", reason: "Whether a Smart List's guests are emailed when something changes — configuration. Specified, not loaded." },
  GuestNotice: { disposition: "excluded", reason: "When guests were last emailed about a list, so comments mail them at most once an hour. Nothing a target CRM loads." },
  GuestActivity: { disposition: "excluded", reason: "Counts of what guests did, for the activity report. Diagnostics of this install; nothing a target CRM loads." },
  ListSuggestion: { disposition: "archive", reason: "What guests proposed for a shared list, and what became of it. Exported to the archive bundle; no target CRM has a place for it." },
  ListRowComment: { disposition: "archive", reason: "Comments on a company inside one Smart List, shared with guests or internal. Exported to the archive bundle beside the list's values." },
  ConnectSettings: { disposition: "specification", reason: "How much of an account owner guests see — configuration. Specified, not loaded." },
  ListShare: { disposition: "specification", reason: "Which Smart List each guest may see, until when — access configuration. Specified, not loaded." },
  WorkbookPinnedRow: { disposition: "specification", reason: "Which companies were added to a Smart List by hand — part of the list's definition, beside its filters. Specified, not loaded." },
  LeadCaptureKey: {
    disposition: "excluded",
    reason: "API credentials for this install’s websites. Only a digest of each secret is kept, which no other system could use — a new CRM issues its own keys.",
  },
  LeadAssignmentRule: {
    disposition: "specification",
    reason: "Configuration rather than records. Exported in the workflow specification, which describes the behaviour faithfully enough to rebuild rather than pretending it can be loaded.",
  },
  CreditDecision: {
    disposition: "archive",
    reason:
      "Immutable history — who gave which customer more credit than their record supported, and why. The rating behind it is recomputed from the payments, which export as records; the decisions are the part a target could not rebuild, and the part an auditor asks for.",
  },
  // ─── Revenue & Close (the add-on) ──────────────────────────────────────────────────────────────
  RevenueSchedule: {
    disposition: "archive",
    reason:
      "Immutable history — which invoice's revenue was deferred, over which period, and who approved the plan. The journal entries it posted archive with the ledger; the schedule is what explains them to an auditor, and no target CRM has a place for it.",
  },
  RevenueScheduleLine: { disposition: "archive", reason: "Immutable history. Each month's share of a revenue schedule and the entry that recognised it — archived beside the ledger it posted into." },
  RevenueScheduleAdjustment: { disposition: "archive", reason: "Immutable history. What a credit note took off a revenue schedule — archived with the schedule it adjusted." },
  AccountingSchedule: { disposition: "archive", reason: "Immutable history. A prepaid or accrual schedule and the entries it posted — archived beside the ledger, as depreciation charges are." },
  AccountingScheduleLine: { disposition: "archive", reason: "Immutable history. One month of a prepaid or accrual schedule and the entries (and reversal) it posted." },
  CloseMonth: { disposition: "archive", reason: "Immutable history. When each month was closed or reopened and by whom — the evidence behind the period lock." },
  Migration: { disposition: "archive", reason: "Immutable history. A switch to Deskzo partway through a year: when, from what, who finished it — the evidence behind the year's migrated records." },
  MigrationRecord: { disposition: "archive", reason: "Immutable history. Which documents, payments and entries a migration made, by their numbers in the old system." },
  MigrationBalance: { disposition: "archive", reason: "Immutable history. The old system's month-end trial balances the migrated year was checked against." },
  ArchivedDocumentFile: { disposition: "excluded", reason: "The old system's PDFs of its earlier documents, kept beside the archive — Zoho has the originals." },
  ZohoConnection: { disposition: "excluded", reason: "The workspace's link to its Zoho Books organisation: an encrypted app secret and token, never exported." },
  ZohoPull: { disposition: "excluded", reason: "A pull's working state while it brings Zoho's data across; what it made is exported with its entities." },
  ZohoPullPage: { disposition: "excluded", reason: "Rows a pull fetched from Zoho, held until they are handed to the switch's steps." },
  OldProposal: { disposition: "excluded", reason: "The proposals made in Excel before Zoho, kept to be read — the folder they came from is the copy to keep." },
  OldProposalFile: { disposition: "excluded", reason: "The old proposals' own files — the folder they came from has them." },
  OldProposalImport: { disposition: "excluded", reason: "The working state of bringing the old proposals in; the companies and contacts it made are exported with theirs." },
  OldProposalMade: { disposition: "excluded", reason: "What an old-proposals import made, kept so it can be taken back." },
  ArchivedDocument: { disposition: "excluded", reason: "The old system's earlier years, kept to be read beside its export — the export itself is the copy to keep." },
  MigrationAccount: { disposition: "excluded", reason: "How a migration read the old system's chart — the accounts it made are exported with the chart itself." },
  MigrationFile: { disposition: "excluded", reason: "A file's rows held only until its step is imported, then deleted — the records it made are exported with their entities." },
  CloseTask: { disposition: "archive", reason: "Immutable history. The month-end checklist as it was worked: who did what, when, and what the automatic checks found." },
  CloseTaskAttachment: { disposition: "archive", reason: "Immutable history. The working papers attached to a month-end task — archived with the task." },
  FluxNote: { disposition: "archive", reason: "Immutable history. Why an account moved as it did in a month, as explained at the close." },
  CloseTaskTemplate: { disposition: "specification", reason: "Configuration rather than records. The month-end checklist's tasks are described in the workflow specification, to be rebuilt in the target." },
  RevenueCloseSettings: { disposition: "specification", reason: "Configuration rather than records: automatic posting on or off, how revenue is spread, and the thresholds for explaining a month's movements." },
  DailyJobRun: { disposition: "excluded", reason: "Which once-a-day job ran on which day, so it runs only once. Operational bookkeeping of this installation, not a record." },
  // ─── Orders: the hand-off to purchase and the distributor price ────────────────────────────────
  OrderPriceChange: {
    disposition: "archive",
    reason:
      "Immutable history — every distributor price, purchase, higher price proposed, accepted or sent back on an order, with who and why. The order's final vendor and price export with the order; this is the argument behind them, which no target CRM has a place for.",
  },
  PurchaseSaving: {
    disposition: "archive",
    reason:
      "Immutable history — what each purchaser saved (or, where an increase was accepted, gave up) against the salesperson's distributor price. A performance record rather than a trading one, kept for the reviews it was used in; a cancelled order's stays, marked cancelled.",
  },
  // ─── Collections: payment follow-ups ───────────────────────────────────────────────────────────
  PaymentFollowUp: {
    disposition: "archive",
    reason:
      "Immutable history — every follow-up on money a client owed: who chased it, how, what the client said, and any promise to pay with whether it was kept or broken. The invoices and payments it is about export on their own; this is the conversation around them, which no target CRM loads as receivables, and which is kept as the record of how each debt was pursued.",
  },
  // ─── Custom fields ─────────────────────────────────────────────────────────────────────────────
  CustomFieldDefinition: {
    disposition: "specification",
    reason:
      "Configuration rather than records: which fields of its own the workspace added to companies, contacts, leads, orders and products, their options and who sees them. Described in the workflow specification to be rebuilt in the target; each record's values travel with the record.",
  },
  LeadStage: {
    disposition: "specification",
    reason:
      "Configuration rather than records: the stages the workspace's leads move through (Settings → Pipeline), their names, order and colours, and what each counts as. Described in the workflow specification to be rebuilt in the target; each lead exports with its status, which is what its stage means.",
  },
  LeadPipeline: {
    disposition: "specification",
    reason:
      "Configuration rather than records: the workspace's team pipelines (Settings → Pipeline) — their names, whether each counts as sales, and which carries its won leads on into which. Described in the workflow specification to be rebuilt in the target; each lead exports with its status.",
  },
  PipelineAutomation: {
    disposition: "specification",
    reason:
      "Configuration rather than records: a pipeline's automations — when a lead arrives or enters a stage, the tasks, emails, assignments and notifications that follow. Described in the workflow specification to be rebuilt in the target; what they did (tasks, emails sent) travels as itself.",
  },
  BookingPage: {
    disposition: "specification",
    reason: "Configuration rather than records: the public pages customers book meetings on — their address, hours, length and hosts. Rebuilt in the target rather than loaded.",
  },
  Booking: {
    disposition: "archive",
    reason:
      "Who booked which time on which page, and with whom. The meeting is in the host's own calendar and the lead it opened exports as itself; this is the record of the booking, which no target CRM has a place for.",
  },
  // ─── Reservations (owner, 5 Dec 2026 — src/lib/reservations) ──────────────────────────────────────
  Resource: {
    disposition: "specification",
    reason: "Configuration rather than records: the tables, rooms, chairs and courts guests reserve — their names, sizes, areas and hours. Rebuilt in the target rather than loaded.",
  },
  ReservationPage: {
    disposition: "specification",
    reason: "Configuration rather than records: the public pages guests reserve on — their address, hours, slot length, party sizes and deposit. Rebuilt in the target rather than loaded.",
  },
  Reservation: {
    disposition: "archive",
    reason:
      "Who reserved which table or room, for how many, when, and whether they came. The guest exports as their customer record; this is the history of their visits, which a target CRM has no place for.",
  },
  OrderStep: {
    disposition: "specification",
    reason:
      "Configuration rather than records: the workspace's own steps within an order's statuses (Settings → Pipeline → Orders) — material ordered, installed, handed over. Described in the workflow specification to be rebuilt in the target; each order exports with its status.",
  },
  OrderStepChange: {
    disposition: "archive",
    reason:
      "Immutable history — each order moved from one step to the next, by whom, when and with what note, under the steps' names as they were. The order's status exports with the order; this is the progress behind it, which no target CRM has a place for.",
  },
  // ─── Backend rebates and vendor credits ────────────────────────────────────────────────────────
  RebateProgramme: {
    disposition: "specification",
    reason: "Configuration rather than records: which OEM or distributor pays back what share, on which brand, with or without a deal registration. Described in the workflow specification, to be rebuilt in the target.",
  },
  OrderRebate: {
    disposition: "archive",
    reason:
      "Immutable history — the backend rebate each order was sold expecting, who pays it, and any write-off with its reason. The order exports on its own; this is the margin argument behind a negative call, which no target CRM has a place for.",
  },
  VendorCredit: {
    disposition: "archive",
    reason: "Immutable history. A distributor's or an OEM's credit note or payout and the journal entry it posted — archived beside the ledger, as bills and their payments are.",
  },
  RebateAllocation: { disposition: "archive", reason: "Immutable history. Which orders' rebates a vendor credit paid, and how much of each — archived with the credit." },
  VendorCreditApplication: { disposition: "archive", reason: "Immutable history. Which bills a vendor credit note was set against, and how much of each — archived with the credit and the bill." },
  VendorTds: { disposition: "specification", reason: "Configuration on a vendor rather than a record: the TDS section its bills start from. Described in the workflow specification, to be set again in the target; each bill keeps the section it was deducted under." },
  TdsCertificate: { disposition: "archive", reason: "Immutable history. A vendor's lower or nil deduction certificate from the tax department — its number, section, rate, limit and dates — archived beside the bills deducted under it." },
  // ─── Recurring billing ─────────────────────────────────────────────────────────────────────────
  TdsChallan: { disposition: "archive", reason: "Immutable history. A TDS deposit to the government — challan ITNS 281’s BSR code, date, serial and amounts — archived with the ledger entry it posted." },
  TdsChallanLink: { disposition: "archive", reason: "Immutable history. Which bills’ TDS and which payslips’ income tax a challan paid — archived with the challan, for the quarterly statement." },
  TdsSettings: { disposition: "specification", reason: "Configuration rather than records: the TAN, deductor category and the person responsible for deducting, which every TDS statement repeats. Described in the workflow specification, to be entered again in the target." },
  TdsStatement: { disposition: "archive", reason: "Immutable history. When each quarter’s TDS statement file was made and the token number it was filed under." },
  LegacyImport: { disposition: "excluded", reason: "Not the workspace’s data: a temporary tool’s working state for bringing an old CRM across (src/lib/legacy-import) — the uploaded files, the old-id log and the error report. The records it made are exported as themselves." },
  LegacyImportFile: { disposition: "excluded", reason: "Not the workspace’s data: a temporary tool’s working state for bringing an old CRM across (src/lib/legacy-import) — the uploaded files, the old-id log and the error report. The records it made are exported as themselves." },
  LegacyImportChunk: { disposition: "excluded", reason: "Not the workspace’s data: a temporary tool’s working state for bringing an old CRM across (src/lib/legacy-import) — the uploaded files, the old-id log and the error report. The records it made are exported as themselves." },
  LegacyImportRecord: { disposition: "excluded", reason: "Not the workspace’s data: a temporary tool’s working state for bringing an old CRM across (src/lib/legacy-import) — the uploaded files, the old-id log and the error report. The records it made are exported as themselves." },
  LegacyImportError: { disposition: "excluded", reason: "Not the workspace’s data: a temporary tool’s working state for bringing an old CRM across (src/lib/legacy-import) — the uploaded files, the old-id log and the error report. The records it made are exported as themselves." },
  LegacyMatch: { disposition: "excluded", reason: "A temporary tool’s working state: Zoho’s and WroffyCRM’s records paired before they come across (src/lib/legacy-import/master.ts). Not the workspace’s data." },
  RecurringBilling: {
    disposition: "specification",
    reason:
      "Configuration on an order rather than a record: whether it renews itself at the end of its term or is invoiced in monthly or quarterly parts. Described in the workflow specification to be set up again in the target; the order and every invoice it raised travel as themselves.",
  },
  RecurringBillingPeriod: {
    disposition: "archive",
    reason: "Immutable history — each period recurring billing raised, and the draft invoice it made or the one skipped. The invoices export on their own; this is the schedule behind them, which no target system has a place for.",
  },
  // ─── Deskzo Cards ──────────────────────────────────────────────────────────────────────────────
  CardTemplate: {
    disposition: "specification",
    reason: "Configuration rather than records: the company's card designs — colours, layout, the shared fields and which details a holder may add. Rebuilt in the target rather than loaded.",
  },
  DigitalCard: {
    disposition: "specification",
    reason:
      "Configuration rather than records: who holds a card, at which address, with which of their own additions. What a card shows comes from its holder's record, which travels as itself; a card is issued again in the target.",
  },
  CardEvent: {
    disposition: "archive",
    reason: "Immutable history — counts of a card's page being opened, its contact saved, its links tapped and its details shared back, with when. Nothing about who; kept for the record, with no place in a target CRM.",
  },
  CardContact: {
    disposition: "archive",
    reason:
      "The people met through a card — shared back, filled in at an event's stand, or scanned — with what they answered. With the CRM each is also a lead, which exports as itself; the archive keeps every one, so a workspace without the CRM keeps them too.",
  },
  CardCampaign: {
    disposition: "archive",
    reason: "Immutable history — the trade shows and conferences the team worked, their days and booth questions, and so which people were met at each. No target CRM has a place for it.",
  },
  CardCampaignMember: { disposition: "archive", reason: "Immutable history. Who worked each event — archived with the event." },
  // ─── Deskzo Signatures ─────────────────────────────────────────────────────────────────────────
  SignatureTemplate: {
    disposition: "specification",
    reason: "Configuration rather than records: the company's email signature designs. Rebuilt in the target rather than loaded; each person's details come from their own record.",
  },
  SignatureBanner: {
    disposition: "specification",
    reason: "Configuration rather than records: the banners shown under signatures, which signatures carry them, and from when to when. Set up again in the target.",
  },
  SignatureMailbox: {
    disposition: "specification",
    reason: "Configuration rather than records: the shared mailboxes (sales@, support@) and the signature each carries in Outlook. Set up again in the target.",
  },
  SignatureRule: {
    disposition: "specification",
    reason: "Configuration rather than records: which people, departments, branches or roles get a design other than the default. Described in the workflow specification to be rebuilt.",
  },
  SignatureSettings: {
    disposition: "excluded",
    reason: "The connection to the company's mail suite — a Google service account or a Zoho grant, encrypted under this installation's secret. Useless anywhere else; the administrator connects again.",
  },
  SignatureSync: {
    disposition: "excluded",
    reason: "Where each person's signature got to in their mailbox and what went wrong — sync state of this installation, meaningless elsewhere. It starts again when signatures are set up in the target.",
  },
  SignatureClick: {
    disposition: "archive",
    reason: "Immutable history — clicks on signatures' banners and buttons, per thing, per person, per day. Who clicked is never known; kept for the record, with no place in a target CRM.",
  },
  SignatureOutlook: {
    disposition: "excluded",
    reason: "When the Outlook add-in last asked for each person's signature, and which it got. Working state of this installation's add-in; nothing to carry.",
  },  // Phase 0 A (5 Dec 2026): walk-in customers and deposits.
  WalkInCustomer: {
    disposition: "excluded",
    reason: "Which company a walk-in's phone number is (src/lib/walk-ins/server.ts): the company and its contact, with the number, go with accounts and contacts; this index is rebuilt from them.",
  },
  CustomerDeposit: {
    disposition: "archive",
    reason: "A deposit asked of a customer before an invoice, and the terms it was taken on (src/lib/deposits). Its money is a payment, which goes with payments; the request and its terms are history kept with the archive.",
  },
  DepositPolicy: {
    disposition: "specification",
    reason: "The business's deposit refund policy: hours of free cancellation and the shares kept. Configuration, described rather than loaded.",
  },
};
