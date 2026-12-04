# Deskzo Sites plan: review against the codebase

Date: 4 Dec 2026
Reviewed: "Deskzo_Sites_Implementation_Plan_for_Claude_1.docx" (the brief), against `wroffy-dev/deskzotwo` and `wroffy-dev/deskzotwo-admin`.
Constraints applied: the owner's decisions in `docs/notes/admin-console-split.md` and `docs/internal-api.md`:
- India only for now.
- Staff screens live in `deskzotwo-admin`. That app reaches the CRM only through the signed internal API, `src/lib/internal-api/ops.ts`.

**The demo was not reviewed.** The host `deskzo-sites-journey.schauhan1992.chatgpt.site` does not resolve from this environment (DNS `ENOTFOUND`). Screen-level comments below come from the brief's text only.

## Verdict: build, with changes

The product direction fits Deskzo. Most of the infrastructure the brief asks for already exists, so it should be reused, not rebuilt:
- block-based content with draft, publish and versions
- signed preview links
- custom domains with TXT proof and on-demand TLS
- per-workspace isolated databases and storage
- gateway webhooks deduplicated by event id
- GST tax invoices
- leased jobs
- AI on Bedrock in India
- booking pages, forms and the chat widget

The brief as written has four problems:
1. It proposes a parallel data model: Tenant, Membership, Invoice, Subscription, AuditEvent, Domain, Certificate, PluginEntitlement. Most of these duplicate what is in `prisma/control/schema.prisma`.
2. It assumes external hosting providers (Hostinger, reseller, VPS). Deskzo can render brochure sites itself.
3. It asks for things the owner's decisions rule out, or that are not ready: a region picker, a staff UI inside the CRM, 10+ templates per category, domain registration and mailbox provisioning.
4. Its first slice is too large. A smaller one is proposed in section 6.

The one real architectural gap: **a workspace has no public website of its own.** The only CMS is Deskzo's own marketing site, which lives in the control DB and has one site (`src/lib/cms/*`, `SitePage`). Moving that block system into the workspace database, and serving it on a customer's host, is the core new work.

---

## 0. Owner's answers (4 Dec 2026) and what they change

Where this section disagrees with sections 1–7, **this section wins**. The text further down is kept as the original review.

| # | Owner's answer | What it changes |
|---|---|---|
| 1 | "Yes" to "pay first, or trial and pay at Publish?" | **Still open.** The question offered two options, so "yes" doesn't say which. See the question at the end of this section. |
| 2 | Site only. Sites is a separate product on a separate VM. | See "Sites runtime" below. |
| 3 | The marketplace lives at `deskzo.com/sites`. Previews of created sites are at `deskzo.site/preview/…`. | `/sites` is a new section of `src/app/platform-site/` on the CRM VM. `deskzo.site` is served by the Sites VM. Where *live* sites sit before a custom domain is connected is still open (`<slug>.deskzo.site`?). |
| 4 | Domains and email at launch. Staff pick the registrar and mail provider in the console. Today: Openprovider and Google Workspace. | Provider adapters (below). Domain purchase and mailboxes move into the launch scope. |
| 5 | External hosting: staff decide in settings, with support for all providers. | A hosting adapter seam. The default is the self-hosted Sites VM; external providers are optional adapters. |
| 6 | 5 dental designs (2 free, 3 premium). AI for sites from Claude, ChatGPT or Kimi, picked in the console. | Template gets a `tier` (FREE/PREMIUM) and a price. AI routing goes through the existing AI accounts (below). |
| 7 | Yearly = 10 months. Staff set plans and prices. Plugin marketplace with free and paid plugins, set by staff. | Existing `Plan`/`PlanPrice` console editing, plus the `price-book.ts` rule. A plugin is an `ADDON` plan (price 0 for free ones). |
| 8 | The live token queue is in the dental pilot. An ABHA connector as a paid plugin. | Two new subsystems, and health-data obligations (below). |
| 9 | Staff decide whether AI uses workspace credits or a Sites allowance. | A setting with two modes (below). |
| 10 | Public signup and invitations both; staff decide. | A per-product signup switch. |
| 11 | Staff approve trust numbers. | A console page whose numbers are stored and audited. |

**A common thread: "the console decides".** Every one of these is a CRM page and action, registered in `src/lib/internal-api/ops.ts` with its own role set and `consoleAudit`, then synced to `deskzotwo-admin`. Expect a `Sites` area in the console with these pages:

- Catalogue: categories, templates, versions, tier and price, publish state.
- Plugins: definitions, mapped to `ADDON` plans.
- Providers: registrar, mail, hosting and AI routing for Sites.
- Settings: signup mode, how AI is charged, preview TTL.
- Trust numbers.
- Orders and fulfilment: jobs, retries, manual hand-off.

### Sites runtime: a separate product on a separate VM

The repo already has the parts for this:
- the placement model (`Tenant.appServerId`, `src/lib/platform/app-servers.ts`);
- the planned deployment role switch (`DESKZO_SERVES`, in `admin-console-split.md`). **It is not implemented yet:** there is no `DESKZO_SERVES` in `src/`.

Recommended shape:

```
 visitors ──► Sites VM (DESKZO_SERVES=sites)          customer owner/editor ──► CRM VM (portal, editor, billing)
              deskzo.site/preview/…, <slug>.deskzo.site,                         <slug>.deskzo.com, modules: site.*
              customers' site domains                                            │
              reads PUBLISHED snapshots only ◄──── publish writes snapshot ───────┘
              (storage box / CDN, per-site key)          bookings, forms, queue ──► CRM public endpoints
```

**What this means:**
- **A "site only" customer is still a `Tenant`.** It is a workspace whose plan holds only the Sites product and its `site.*` modules. This keeps billing, entitlements, domains, backups and isolation. The customer's portal and editor run on the CRM VM. A site-only plan hides every CRM module, and seats are not per person.
- **The Sites VM never opens workspace databases.**
  - Publishing writes an immutable snapshot (spec + asset refs) to the storage box under the tenant's prefix.
  - The Sites VM renders from that snapshot.
  - The blast radius of a public-facing VM stays small, matching the reasoning in `admin-console-split.md` §4.
- **Dynamic features call the CRM's existing public endpoints:** booking (`/api/booking/public/*`), forms (`/api/forms/public/*`), chat widget (`/api/inbox/public/*`), and later the queue. Those are already built to be called from outside sites.
- **Code changes:**
  - Host classification: a `site` kind for `deskzo.site` and SITE-purpose domains in `src/lib/tenancy/host.ts` and `src/proxy.ts`.
  - The TLS ask on the Sites VM allows only those hosts (`src/lib/tenancy/certificates.ts`).
  - A `deploy/split/` compose, Caddyfile and env example for VM-3.

### Provider adapters (registrar, mail, hosting)

**One adapter interface per kind, each with declared capabilities:**
- registrar: `checkAvailability`, `register`, `renew`, `setNameservers`/`setDns`, `transfer`, `getStatus`;
- mail: `createCustomer`, `createMailbox`, `setDnsRecords`, `suspend`, `delete`;
- hosting: `allocate`, `deploy`, `attachDomain`, `suspend`, `resume`, `usage`.

**Behaviour:**
- An operation an adapter doesn't support becomes a `MANUAL` job for staff, as the brief says.
- Credentials are sealed in `PlatformSetting` (the `getSecret`/`secretIsSet` pattern in `src/lib/platform/settings.ts`). The admin app never reads secrets back. The internal API already blocks `getSecret` (`docs/internal-api.md`).
- A `sandbox` adapter of each kind is used for tests and the pilot.

**Openprovider** has a REST API for domains and DNS.
- It works against a prepaid reseller balance, so a failed or duplicate registration costs real money.
- Registration must be a keyed job (`register:<orderLineId>`) that first checks the domain's status, then calls `register` once.
- Renewals reconcile daily, like `src/lib/billing/reconcile.ts`.
- `.in` names have registrant rules (NIXI). A registered domain can't be refunded after the registry's grace period; decide the refund rule before launch.

**Google Workspace mailboxes for customers** need Google's **Reseller API**, which only Google Workspace reseller partners get.
- Being a Workspace *customer* yourself is not enough. Confirm Deskzo's partner status before promising this at launch.
- Without it, offer "connect your own Google Workspace" (the DNS records only) or another mail provider with a reseller API.

**External hosting** (Hostinger etc.) is an optional adapter. Nothing in brochure or lead sites needs it. What each provider's API supports has not been checked.

**New data:**
- `DomainOrder` (or `Order` + `OrderLine` with kinds WEBSITE/PLUGIN/DOMAIN/MAILBOX).
- `RegisteredDomain`: registrar, external id, expiry, auto-renew, linked to `TenantDomain` once attached.
- `Mailbox`.
- A generic `PlatformJob` (section 5) carrying `provider` and `operation`.

### AI for Sites (Claude, ChatGPT or Kimi, picked in the console)

- **Reuse:** AI accounts and routing exist (`AiAccount`, `AiModel`, `AiRoute`; `src/lib/ai/catalogue.ts` has families ANTHROPIC, OPENAI, GEMINI). Add a `sites.generate` feature to `AI_FEATURES` so staff route it like other features.
- **Kimi** has no provider kind today. It speaks the OpenAI chat API, so the existing `OPENAI_COMPATIBLE` kind (`catalogue.ts` ~L291) should reach it with a base URL and key. Verify JSON-output behaviour before relying on it.
- **Data residency:**
  - `docs/deskzo-ai.md` keeps AI in India (Bedrock ap-south-1/2).
  - Kimi (Moonshot) and OpenAI process data outside India.
  - Onboarding inputs are business data, which is fine with notice. Never send patient or queue data to a site-generation model.
  - Show the residency label (`suggested.residency`) on the console route.
- **Charging (answer 9):** a setting `sites.ai.charge = CREDITS | ALLOWANCE`.
  - `CREDITS` charges `aiTurn` against the workspace's AI credits (`src/lib/ai/credits.ts`).
  - `ALLOWANCE` counts generations per site per month against a plan limit (a new `Plan.siteGenerations` field, worked into entitlements like `storageMb`).
- **Designing the 5 templates with AI is fine,** but each one is still reviewed and published by staff as a `TemplateVersion`. AI output stays a draft until approved, the same rule as customer sites.

### Templates: 5 dental designs, 2 free and 3 premium

- Add `tier` (FREE/PREMIUM) to `SiteTemplate`.
- How a premium design is charged is still open: a one-off fee, a higher plan, or a monthly add-on. The simplest option reuses add-on plans: premium = an `ADDON` plan required by that template.
- Pinning works as already planned: a site keeps its `TemplateVersion`.

### Live token queue and ABHA connector (dental pilot)

**Queue: new.**
- Workspace DB models: `QueueCounter` (per location and day), `QueueToken` (number, status WAITING/CALLED/SERVED/SKIPPED, optional link to a contact or booking).
- A staff screen in the portal to call the next token.
- A public display on the Sites VM that reads a **number-only** feed (no names, no phone numbers) through a CRM public endpoint, by short polling or SSE.
- Starting points: `src/app/(tv)/tv`, `src/app/(public)/kiosk`.
- Patient names stay in the workspace DB. Under India's DPDP Act, the booking/queue form needs a consent notice and a retention rule.

**ABHA connector: new and heavy. Schedule it after the pilot's queue.**
- The ABHA connector is an ABDM integration. Deskzo must register as an integrator in the ABDM sandbox and complete ABDM's certification and security audit before production access. *The exact current milestones (M1 ABHA creation/verification, M2 HIP linking, M3 HIU) and audit requirements need confirming with NHA.*
- Each clinic needs its own Health Facility Registry ID.
- Health records move as FHIR bundles under consent-manager flows.
- That is a separate project: certification lead time is outside our control.
- It can be sold as a paid plugin only once certified. List it as "coming soon" in the marketplace until then.

### Purchase flow: register, choose a plan, pay, then edit (owner, 4 Dec 2026, second round)

*Since the third round, this is one of the flows staff can choose ("Pay first"). The default is now the middle path; see the next section. The payment, one-off item and clean-up mechanics below apply to every flow.*

The owner's flow: the visitor sees a template, clicks Edit (or similar), registers, chooses a plan, pays, and only then edits. There is **no trial** for Sites.

**Recommended way to build it with what exists: create the workspace at registration, but give it nothing until payment.**

1. **Clicking "Edit" on a template** goes to signup with the product and the pinned template version:
   - `PendingSignup.productKey = "sites"`;
   - `PendingSignup.siteTemplateVersionId` (new);
   - the configuration saved so far, as a server-priced `Quote` (new; see below).
2. **Registration (`verifySignup`)** provisions the site-only workspace as today, but with **no trial plan**. For Sites, `startOnPlan` is skipped or given no plan.
   - A workspace with no live subscription gets no `site.*` modules. `LIVE_STATUSES` in `src/lib/platform/entitlements.ts:58` leaves out `INCOMPLETE`.
   - So the editor (`requireModuleAccess("site")`) stays shut, and the portal shows only "Choose a plan and pay".
3. **Choose a plan and pay** uses the existing checkout (`src/lib/billing/checkout.ts` `startCheckout`, Razorpay subscription, `INCOMPLETE` until first charge). The webhook (`BillingEvent` dedup → `applyRazorpaySubscription`) makes it `ACTIVE`, entitlements refresh, and the editor opens with the pinned template copied into the first `SiteRevision`.
4. **One-off items** go through a one-off Razorpay payment in the same checkout. These are the premium template fee (answer 4) and a domain registration. The pattern to copy is `src/lib/billing/extra-seats.ts` (`applyRazorpayExtraSeatsPaid`, payment link). Each paid line raises a GST tax invoice (`issueTaxInvoice`) and starts a keyed job:
   - `template:<orderLineId>` grants the premium template;
   - `register:<orderLineId>` registers the domain.
5. **Unpaid registrations** are closed automatically after N days (a console setting), reusing the lifecycle hold and auto-close in `src/lib/billing/lifecycle.ts`. This keeps warm databases from being used up by abandoned signups.

**Why this way:**
- No payment ever exists without a workspace to attach it to.
- A repeated webhook can't create two workspaces.
- Billing, invoices, refunds (none for domains) and the console's billing page all work unchanged.

**What is still new:**
- `Quote`/`QuoteLine`: the itemised estimate shown before payment, priced on the server, with an expiry.
- `Order`/`OrderLine` for one-off items: kinds `TEMPLATE`, `DOMAIN`, `MAILBOX_SETUP`.
- The no-trial signup path.

**Why not create the workspace only after payment:** that needs a payment with no tenant, and moving it onto the tenant afterwards. It gains nothing for the customer, who has to register first anyway.

### Purchase flow staff can change from the console: the "middle path" and its alternatives (owner, 4 Dec 2026, third round)

The owner asked for the middle path, with maximum control in the console, so the flow can change without a code change.

**The middle path** (the recommended default):

```
see template ─► Edit ─► register ─► answer business questions ─► AI draft
     ─► private preview (deskzo.site/preview/…, watermarked, noindex) ─► choose plan + extras ─► pay
     ─► full editor ─► publish on <slug>.deskzo.site ─► connect / buy domain, email, plugins
```

The other flows are the same steps with the payment gate moved:

| Flow | Payment is asked for before… | Like |
|---|---|---|
| Pay first | the AI draft (right after registering) | Hostinger |
| **Middle path (default)** | the full editor; the customer sees an AI draft of their own site first | Hostinger + Wix |
| Build first | publishing; the customer can edit freely and only pays to go live | Wix |
| Trial | the end of a trial of N days; the site can be live during it | Shopify |

#### The design: the flow is set by plans and settings staff already edit

The rule is a set of **site modules**, and the **plan a Sites workspace starts on before it pays**:

| Module | Lets the workspace… |
|---|---|
| `site.draft` | generate the AI draft and see it on the private preview link |
| `site.edit` | use the full editor (sections, images, pages, brand) |
| `site.publish` | publish on `<slug>.deskzo.site` and connect domains |
| `site.plugins` | turn on plugins (each plugin is also its own module) |

- New Sites workspaces start on a **pre-payment plan** chosen in the console. It is a normal `Plan` with price 0 and a module list.
- **Which modules that plan holds decides the flow:**
  - nothing → pay first;
  - `site.draft` → middle path;
  - `site.draft` + `site.edit` → build first;
  - a paid plan with a trial period → trial.
- Paid plans hold the rest.
- Nothing new is needed for this:
  - plans and modules are edited in Console › Plans today (`src/lib/platform/plans.ts` `savePlan`, `PlanModule`);
  - entitlements are worked out from them (`computeEntitlements`);
  - every server action checks them (`requireModuleAccess`);
  - signup already starts a workspace on a chosen plan (`startOnPlan`, `signupPlanKey`).
- Changing the flow is a plan edit in the console, not a deploy. The same mechanism works per product, per partner (invitations carry a `planKey`), and for pilots (`TenantModuleOverride` for one workspace).

**Limits for unpaid workspaces** are plan limits, set per plan in the console, like `storageMb` today. New fields on `Plan`:

| Limit | Example for the pre-payment plan | Example for a paid plan |
|---|---|---|
| `siteGenerations` (whole-site AI drafts a month) | 1 | 10 |
| `siteRegenerations` (section regenerations a month) | 3 | 100 |
| `sitePages` | 5 | 30 |
| `storageMb` (exists) | 50 | 2,000 |
| `customDomains` (exists) | 0 | 1 |

#### Sites › Flow settings in the console

Stored as one typed, validated setting, `PlatformSetting` key `sites.flow`. Staff with OWNER or ADMIN edit it; every change goes to `PlatformAuditLog`.

| Setting | Values | Default |
|---|---|---|
| Signup mode (answer 10) | public / invitation only / both | both |
| Pre-payment plan | any active plan | "Sites – Draft" (holds `site.draft`) |
| Must register before the AI draft | yes / no | yes (no anonymous AI use) |
| Onboarding questions | which fields are asked (company, services, hours, locations, logo, tone, contacts), required or optional, order | all asked; company and services required |
| Preview link lifetime | hours | 72 |
| Preview watermark / "Preview" banner | on / off, text | on |
| Premium templates before purchase | hidden / preview with watermark / preview free | preview with watermark |
| Checkout steps shown | plan, plugins, domain, email, each on or off and in what order | all on |
| Recommended plugins pre-ticked | never (paid needs a clear opt-in) / free ones only | free ones only |
| Billing intervals offered | monthly / yearly / both; default | both; monthly |
| Unpaid workspace kept for | days, then closed | 14 |
| Reminder mail to unpaid registrations | days after registering, up to 3 | 1, 3, 10 |
| Free publishing (Wix-style, if ever wanted) | off / on with a "Made with Deskzo" badge | off |
| Domain non-refundable notice | text the customer must accept | set |
| AI charging (answer 9) | workspace AI credits / Sites allowance (`siteGenerations`) | allowance |
| AI route for Sites | an AI route from Settings › AI (Claude, OpenAI, Kimi via OpenAI-compatible) | the platform default |

**Overrides:**
- Per template: premium preview, recommended plugins.
- Per partner or invitation: its own pre-payment plan.

Anything not overridden uses these defaults.

#### Rules that keep a configurable flow safe

- **One server check, everywhere.**
  - Every Sites action (AI draft, editor save, publish, plugin on, domain attach) asks the entitlements, never the setting.
  - The setting only changes what the UI shows and which plan a signup starts on.
  - Misconfigured settings can then show a wrong button, but never give away something unpaid.
- **Snapshot at signup.**
  - A signup records which flow settings and pre-payment plan it started under (on `PendingSignup` and the workspace).
  - A customer halfway through isn't stranded when staff change the flow.
  - Staff can move existing unpaid workspaces to the new flow in bulk, as an explicit, audited action.
- **Limits are counted on the server, per workspace, per month.** A customer can't get more free AI drafts by registering again with the same email; the existing rule of one trial per mailbox in `startSignup` applies to Sites too.
- **Settings are validated on save.**
  - The pre-payment plan must be active and price 0.
  - The pre-payment plan must not hold `site.publish` unless free publishing is on.
  - At least one billing interval must be offered.
  - The preview lifetime must be between 1 and 720 hours.
- **Preview links stay private:** a signed token, noindex, no-store, expiry from the setting. This reuses `src/lib/cms/preview.ts`.

#### What staff can't change without code

- A new kind of step (e.g. a phone call before payment).
- A new gate module or a new plan limit.
- New onboarding question types.

All of these are small additions on top of the same design. Everything else in the journey (order, gates, limits, texts, plans, prices, intervals, signup mode, AI route and charging) is console-controlled.

#### Where it lands in the code

| Piece | Files |
|---|---|
| Site modules | `src/lib/modules.ts`, `src/lib/products.ts` |
| New plan limits | `prisma/control/schema.prisma` (`Plan`), `src/lib/platform/entitlements.ts` (`computeEntitlements`), `src/lib/entitlements.ts` |
| Flow setting (zod schema, read and save, defaults) | new `src/lib/sites/flow.ts`, using `PlatformSetting` (`src/lib/platform/settings.ts`) |
| Signup starts on the pre-payment plan, with the snapshot | `src/actions/platform/signup.ts`, `src/lib/platform/product-plans.ts` (`signupPlanKey`), `PendingSignup` |
| Gate checks | `requireModuleAccess` in every `src/actions/site*.ts` action |
| Unpaid clean-up and reminders | `src/lib/billing/lifecycle.ts`, `src/lib/platform/mail/queue.ts` |
| Console page "Sites › Flow" | `src/app/platform-console/(console)/sites/flow/page.tsx`, `src/actions/platform/console-sites.ts`, registered in `src/lib/internal-api/ops.ts` with `pages("sites")`, then synced to `deskzotwo-admin` (`crm-sync.json`) |
| Checks | `check:sites-flow`. Each flow is set in turn, and the test checks what an unpaid workspace can and can't do; changing the setting mid-signup must leave that signup on its snapshot. |

### Resellers for Sites (owner, 4 Dec 2026, fourth round)

The owner wants resellers to be able to:
- sign up for Sites;
- create websites on behalf of their customers;
- manage them;
- earn commission.

**Most of this exists.** The partner programme (control schema ~L1950–2500, `src/lib/partners/*`, portal at `partners.<domain>` → `src/app/platform-partners/`) already has these parts:

| Need | Exists today |
|---|---|
| Reseller signup | Public enrol page `src/app/platform-partners/enrol` → `PartnerApplication` (`kindWanted` DISTRIBUTOR/RESELLER) → staff accept → `Partner` + `PartnerUser` (own sign-in and team). |
| Reseller under a distributor | `Partner.parentId` / `resellers` |
| Customers belong to a reseller | `Tenant.partnerId` + `TenantAttribution`, set by the reseller's invitation code (`SignupInvite.partnerId`) or referral link (`PartnerReferralLink`, `referral-cookie.ts`). The customer sees "Sold and supported by …" (`src/lib/partners/customer-facing.ts`). |
| Commission | `PartnerTerms`: default, new and renewal rates in basis points, per-plan rates (`planRates`), per country, for N months. `CommissionEntry` per paid invoice (`src/lib/partners/commission.ts`), `PartnerStatement`, payout details sealed (`payout.ts`). |
| Reseller pays for the customer | `Invoice.billToPartnerId` (L1049), `OfflinePayment.partnerId` |
| Reseller sees its customers | Portal pages `customers`, `customers/[slug]`, `invitations`, `commissions`, `statements`, `resellers`, `team` |
| Deal protection | `DealRegistration` |
| Audit | `PartnerAuditLog` |

**What is new for Sites:**

**1. Products a partner may sell.**
- Add `Partner.products String[]` (e.g. `["sites"]`, `["crm","books"]`).
- Add a "Sites only" choice on the enrol page.
- Accepting a partner (auto or by staff review) is a console setting, like the rest of the Sites flow.

**2. Creating a site for a customer from the portal.**
- A new portal page, **Sites › New site**, with: customer's business name, owner's email and mobile, template, plan, extras. It provisions a site-only workspace attributed to the reseller.
- This reuses `createWorkspaceFromConsole` (`src/lib/platform/new-workspace.ts`), with `actor = partner`, the partner attribution set in the same transaction, and `PartnerAuditLog`.
- The customer's owner gets a set-password mail, or the reseller holds the site until hand-over (open question 1).

**3. Managing the customer's site on their behalf (the important part).**
- Today a partner can see its customers' facts but **cannot enter a customer's workspace**. The only way in is the time-limited `SupportAccessGrant` (control L719, at most 72 h, for Deskzo staff).
- Add a **`PartnerAccessGrant`**:
  - Fields: `tenantId`, `partnerId`, `scope` (e.g. `SITE_MANAGE` = site.edit, site.publish, domains, plugins, bookings settings; never CRM data, never billing ownership), `grantedBy` (customer owner, or "created by reseller" at provisioning), `createdAt`, `revokedAt`.
  - No fixed expiry, because the reseller runs the site, but the customer can revoke it at any time.
- **Sign-in:** the partner user clicks **Manage site** in the portal. That mints a one-time pass (`PlatformHandoffTicket`, as signup does) into the customer's workspace as a **delegated user**: a workspace `User` with a `Partner` role holding only the granted permissions, marked as the partner's, not counted as a seat.
- Every action is recorded in the workspace `AuditLog` with the partner's name, and in `PartnerAuditLog`.
- The customer's owner sees "Managed by <reseller>" on their site settings, with **Revoke access**.
- **Do not** share passwords, and do not give the reseller the customer's owner account. That would break the "one super admin" rule (`assertSuperAdminRemains`) and leave no trail of who did what.

**4. Portal list of sites.** One row per customer site: status, live address, plan and renewal date, unpaid or overdue, domain and SSL state, and actions (Manage site, Copy preview link, Send payment link).

**5. Who pays.** Both work today, and staff pick per partner in the console:
- **Customer pays** (default): the customer gets the checkout or payment link, and the reseller earns commission from `PartnerTerms` on each paid invoice.
- **Reseller pays** (wholesale): invoices are billed to the partner (`billToPartnerId`) at the partner's price, and the reseller charges its customer whatever it likes, outside Deskzo. Commission is either off, or the partner price already holds the margin.

**6. Commission on Sites items** (all set in the console, per partner or per plan):
- Sites plans and plugins: `planRates` (plugins are `ADDON` plans, so they already fit).
- One-off fees (premium template) and domains or mailboxes: today commission is worked out from invoice plan lines.
  - Add a rate per one-off kind: `TEMPLATE`, `DOMAIN`, `MAILBOX`.
  - Default is **0% on domains**: the registrar cost leaves little margin, and domains are non-refundable.

**7. Which purchase flow resellers get.** Per partner, using the flow settings above.
- A reseller usually needs to **build first** (draft and edit before the customer pays), so its pre-payment plan holds `site.draft` + `site.edit`.
- Unpaid limits are set per partner too, so one reseller can't run up AI cost with dozens of unpaid drafts. Example: at most 10 unpaid sites, then each must be paid before another is started.

**8. Branding.**
- By default, Deskzo is shown with "Sold and supported by <reseller>".
- White-label (the reseller's own brand on the editor and preview domain) is a much bigger change. Leave it out unless the owner wants it (open question 3).

**Where this lands in the code**

| Piece | Files |
|---|---|
| Partner products + Sites enrol | `prisma/control/schema.prisma` (`Partner.products`, `PartnerApplication.products`), `src/app/platform-partners/enrol/page.tsx`, `src/lib/partners/registry.ts` |
| New site from the portal | new `src/app/platform-partners/(portal)/sites/*`, `src/actions/partners/sites.ts`, `src/lib/platform/new-workspace.ts` |
| Delegated access | control `PartnerAccessGrant`; `src/lib/platform/handoff.ts` + `handoff-sign-in.ts` (partner pass); workspace `User` partner role in `src/lib/roles.ts` and `src/lib/permissions.ts`; seats exclusion in `src/lib/seats.ts`; customer revoke page in `src/app/(dashboard)/settings/*` |
| Commission for one-off kinds | `PartnerTerms` (rates per kind), `src/lib/partners/commission.ts`, `rates.ts` |
| Per-partner flow and limits | the `sites.flow` setting (per-partner overrides), the partner's invitation `planKey` |
| Console | Partners › a partner › Sites (products, who pays, rates, flow, limits); pages in `src/app/platform-console/(console)/partners/*`, actions in `console-partners*.ts`, registered in `ops.ts`, synced to `deskzotwo-admin` |
| Checks | `check:partner-sites`: a partner can only open its own customers' sites; revoke ends access at once; partner actions are audited; a partner user is not a seat; commission entries for a Sites invoice match the terms |

**Security notes**
- A partner pass must name one tenant and one partner user. It is short-lived and single-use, and it is refused if the grant is revoked, the partner is SUSPENDED or TERMINATED, or the attribution has moved to another partner.
- When a customer moves to another partner (a staff act, `TenantAttribution`), the old partner's grants are revoked in the same transaction.
- Partner users have mandatory two-factor in the portal (as `PartnerUser` already does for sign-in). Step-up is needed for publishing to a custom domain and for removing a domain.

#### Owner's answers on resellers (4 Dec 2026, fifth round)

> "Customer owns the account, reseller can choose to share the account to customer. Reseller can sell at the price he wants; the platform will have pricing same for all."

**1. The customer owns the account; the reseller decides when the customer gets in.**

*Who owns what:*
- The workspace's owner (super admin) is always **the customer's** person and email. The reseller never is.
- Legally and for India's DPDP Act, the business data is the customer's.

*At creation from the portal:*
- The owner `User` is created with **no password and no mail sent**: status "Not yet shared".
- The reseller works through its `PartnerAccessGrant` (section 3 above).

*Sharing with the customer:*
- **Share with customer** in the portal sends the existing set-password mail (`staff.setup`-style, through the mail queue) to the owner's email.
- From then on the customer signs in as owner, sees "Managed by <reseller>", and can revoke the reseller's access.
- The reseller can share at any time, but can't un-share.

*Safeguards, because the customer owns it:*
- **Deskzo staff can always share it.** If the customer contacts Deskzo and proves who they are, staff send the owner link from the console (Workspaces › Sites › Send owner access, step-up, audited). A reseller going quiet, being terminated or refusing must never lock a business out of its own site and domain.
- **Domains registered through Deskzo are registered in the customer's name** (registrant = the customer's business). The reseller is only the account that ordered them. Moving to another reseller or to Deskzo direct then needs no domain transfer.
- **The reseller can't change the owner's email.** That stays an owner action, or a staff act with a reason.

*Data model:* a `ownerSharedAt` timestamp on the workspace (control `Tenant`, or the site record), plus `PartnerAuditLog` entries for "shared" and "access revoked".

**2. One platform price for everyone; the reseller sets its own selling price.**

*The platform price list (`Plan`/`PlanPrice`, console-managed) is the same for every customer and every reseller.*

*For sites a reseller manages, Deskzo bills the reseller, not the customer:*
- Each site's invoices are `billToPartnerId = reseller`, at platform price.
- The tax invoice goes to the reseller's GSTIN. `src/lib/billing/tax-invoice.ts:253` already makes a partner the buyer.
- The reseller charges its customer whatever it wants, outside Deskzo. Deskzo never sees or stores the reseller's selling price.

*Commission still applies on these invoices,* per `PartnerTerms`, set by staff. A reseller's earnings are its own margin plus Deskzo's commission. Set commission to 0% for any partner whose margin should be the only earning.

*The customer never sees Deskzo prices* for a reseller-billed site:
- Their portal shows "Billed by <reseller>" instead of plans, prices and invoices.
- Plan changes and plugins are requested through the reseller, or done by the reseller with Manage site.

*Customer pays Deskzo directly* remains possible per site (staff switch, or the reseller hands billing over). The customer then pays platform price through normal checkout and the reseller earns commission only.

**What this needs beyond what exists**

Bill-to-partner exists today only for **offline** payments (`src/lib/billing/offline.ts:194`, `:276`). Gateway payment by a partner for many sites is new. Recommended:

- **One consolidated monthly invoice per reseller.** It covers every site it manages (each site is a line, with plan and plugins), plus one-off items (premium templates, domains) as they are bought.
  - Paid by Razorpay (UPI, card, NEFT payment link) or offline.
  - It reuses `PlatformProforma` / `OfflinePayment` / `issueTaxInvoice` for numbering and GST.
  - This avoids one Razorpay mandate per site.
- **Domains and one-off items are paid at once,** because the registrar charges Deskzo immediately. Use a payment link per order, or a **prepaid reseller balance** (a new `PartnerWallet` ledger: top-ups by payment, debits per order, never negative). Recommended: the wallet, so a reseller can register a domain without a payment step every time.
- **When a reseller doesn't pay**, the existing lifecycle (`src/lib/billing/lifecycle.ts`) applies per site after the grace period: past due, then billing hold.
  - The customer is warned first, when they have access: "Your site is managed by <reseller>, whose payment is overdue."
  - The customer is offered **Take over billing**: pay Deskzo directly at platform price and keep the site online.
  - This is the customer-protection counterpart of ownership.
- **Console settings (per partner):** billing mode (reseller-billed / customer-billed), invoice cycle (monthly consolidated), credit terms (prepaid / N days), wallet on or off, commission rates (existing `PartnerTerms`).

**Code touched (in addition to the reseller table above)**

| Piece | Files |
|---|---|
| Owner "not yet shared" and Share | `src/lib/platform/new-workspace.ts` (no mail at creation for partner-made sites), `src/lib/platform/bootstrap-owner.ts`, the portal's `sites` actions, mail queue |
| Staff "Send owner access" | `src/actions/platform/console-*.ts` (step-up, `consoleAudit`), registered in `ops.ts` |
| Reseller-billed sites | `Invoice.billToPartnerId` for gateway invoices; a consolidated partner invoice (new, built on `PlatformProforma` + `issueTaxInvoice`); `src/lib/billing/lifecycle.ts` (warn the customer, offer take-over) |
| Partner wallet | new control `PartnerWalletEntry` (append-only ledger, unique per order line, so a retried payment or order can't double-charge) |
| Customer portal when reseller-billed | the site portal's billing page shows "Billed by <reseller>", hiding prices and invoices |
| Checks | `check:partner-billing`: a reseller-billed site never shows prices to the customer; a duplicate wallet debit for one order line is refused; an overdue reseller puts the site on hold only after grace and the customer can take over billing; staff "Send owner access" works when the partner is terminated |

**Still open (resellers):**
1. White-label (reseller's own brand and preview domain): needed, and when?
2. Commission on reseller-billed sites: keep it on top of the reseller's margin, or default it to 0% and let the margin be the earning?
3. Credit for resellers: prepaid wallet only, or monthly invoice with N days to pay for trusted partners?

### Other second-round answers

- **Live address:** `<slug>.deskzo.site`. `deskzo.site` is served only by the Sites VM. `deskzo.site/preview/<token>` is used for drafts.
- **Mail:** Deskzo is a Google Workspace reseller partner, so the mail adapter can use Google's Reseller API (customer and subscription) plus the Admin SDK Directory API (mailboxes).
  - Mailboxes are created only after the customer's domain is verified with Google. The adapter writes the MX, SPF, DKIM and verification records through the registrar adapter when the domain is ours, or shows them to the customer when it isn't.
  - Keep Google's reseller service-account key sealed in `PlatformSetting`.
- **Premium template:** a one-off fee, paid at checkout as an `OrderLine` of kind `TEMPLATE`. It stays with that site; switching to another premium design is another purchase.
- **Domain refunds: none.** Say so on the estimate and at checkout, with a tick-box the customer must accept before paying. Record the acceptance on the order. Staff can still refund the website subscription under the existing policy (`src/lib/billing/refunds.ts`), but never a registered domain.
- **AI outside India is accepted** for site generation (OpenAI, Kimi). Keep the rule that patient and queue data never go to a site-generation model, and show each route's residency in the console.
- **ABHA:** who leads certification is to be decided later. The connector stays "coming soon" in the marketplace until certified.

### Revised first slice (replaces the slice in section 6)

1. Workspace-DB `Site`/`SiteRevision`; control-DB catalogue with `tier`; one free dental template seeded. Section 6 steps 1–3 and 5.
2. `sites` product with a site-only plan and `site.*` modules (seats not per person). Section 6 step 4.
3. Minimal editor and publish on the CRM VM. Publishing writes the snapshot to the storage box.
4. `DESKZO_SERVES=sites` role and `site` host kind. The Sites VM renders `deskzo.site/preview/<token>` and `<slug>.deskzo.site` from snapshots. TLS ask is limited to site hosts.
5. Booking block calling the CRM's public booking endpoint.
6. Checks:
   - `check:sites`;
   - isolation (site A's snapshot unreachable through site B's host);
   - the Sites VM has no workspace-DB credentials (env check);
   - pentest cases on `deskzo.site`.

**Next slices:**
- Queue (portal screen + number-only display).
- AI draft (`sites.generate` route + charge setting).
- Console Sites catalogue and settings pages. **Catalogue built (4 Dec 2026):** Sites catalogue in the console (`src/app/platform-console/(console)/sites`, `src/actions/platform/console-sites.ts`, loaders in `src/lib/sites/console-data.ts`, all registered in `ops.ts`; `npm run check:sites-console`). Categories and designs (add, edit, tier, place, on and off sale), versions (a draft pasted as JSON or copied, replaced, deleted, published), and any version drawn as a website. Every staff member reads it; OWNER and ADMIN change it. Not built: a price per design (how premium is charged is still open), and the settings (signup mode, AI charge, preview TTL), which wait for the features they set. The admin app still needs the pages listed in its `crm-sync.json` and a sync.
- `/sites` marketplace on `deskzo.com`. **Built** (PR #17).
- Purchase flow staff can change from the console (site modules, pre-payment plan, `sites.flow` setting; middle path by default), with `Quote` and `Order` for one-off lines. The pilot needs this before the first real customer. **Estimate built (4 Dec 2026):** the configurator on `deskzo.com/sites/configure/<design>` and locked quotes (`SiteQuote`, `SiteQuoteLine`), carried into signup and bound to the workspace; a premium design's one-off price set in the console (`SiteTemplatePrice`). See `docs/notes/sites-flow-map.md`. Not built: `Order`, checkout charging the quote, and the flow setting.
- Openprovider adapter.
- Google Workspace mail adapter (Reseller API + Directory API).
- Hosting adapters.
- ABHA after certification.

### Still open

All seven questions from the first round were answered on 4 Dec 2026 (see above). Left for later:

1. ABHA: who leads ABDM registration and certification (owner: "will see later").
2. How many days an unpaid registration is kept before it is closed (a console setting; a default is needed).
3. Whether a site can change to a different free template after purchase, and whether that resets its content.

---

## 1. Starting point (brief §1): what exists to reuse

| Area | Reuse | Notes |
|---|---|---|
| Tenancy | `Tenant` (control schema L54); `src/lib/tenancy/{registry,resolve,host,clients}.ts`; `runAsTenant` | One Postgres database per workspace. Isolation is physical, not row-level. |
| Customer auth and roles | `src/lib/auth.ts`; workspace `User` (`prisma/schema.prisma` L615); `src/lib/authz/resolve.ts` `can()`; `src/lib/permissions.ts` | **There is no Membership model.** A workspace's people are `User` rows in its own database. Add permissions such as `site.edit` and `site.publish` to `PERMISSION_REGISTRY`. |
| Signup and provisioning | `src/actions/platform/signup.ts` (`startSignup` L265, `verifySignup` L392); `src/lib/platform/provisioning.ts`; `ProvisioningJob`; `WarmDatabase`; `src/lib/industry-templates/*` | `PendingSignup` already carries `productKey` and `industryTemplate`. Add `siteTemplateVersionId` the same way. |
| Plans and entitlements | `Plan` / `PlanModule` / `PlanPrice` / `GatewayPrice`; `src/lib/platform/entitlements.ts`; `src/lib/modules-access.ts` (`requireModuleAccess`); `src/lib/products.ts`; `src/lib/platform/price-book.ts` | Prices are never edited, only replaced, and old prices stay on existing subscriptions. That already gives the "price version" the brief wants. |
| Payments and webhooks | `src/lib/billing/{checkout,razorpay,stripe,webhooks,sync,reconcile,refunds,lifecycle}.ts`; `BillingEvent` unique `[gateway, eventId]`; `Invoice` unique `[gateway, externalId]` | Duplicate webhook deliveries are already no-ops (`recordEvent`, `webhooks.ts` L46), and a daily reconcile repairs missed ones. |
| GST | `src/lib/billing/{platform-gst,tax-invoice,buyer-gstin}.ts`; `PlatformProforma`; `PlatformCreditNote`; `DocumentSeries` | 18% under SAC 9983, CGST and SGST or IGST by state, numbered tax invoices and credit notes. |
| CMS and content | `src/components/site/blocks/{types,render}.tsx`; `src/lib/cms/{validate,content,preview,media,redirects}.ts`; `src/lib/platform/site-content.ts` | Typed blocks with no raw HTML. `safeHref`/`safeSrc` check links. Validation has draft and publish modes. Versions, restore and optimistic save already work. |
| Preview links | `src/lib/cms/preview.ts` (HMAC, 15-min TTL); `src/app/platform-site/preview/[token]` (noindex, no-store) | This is the brief's "tenant draft link with expiry and noindex". |
| Domains and TLS | `TenantDomain` (L208); `src/lib/platform/{domains,domain-rules,cloudflare-hostnames}.ts`; `src/app/api/platform/tls-ask/route.ts`; `src/lib/tenancy/certificates.ts`; `deploy/*/Caddyfile` | Ownership proof is a TXT record at `_domain-verify.<host>`. A daily sweep re-checks domains. Certificate state lives in `TenantDomain.edge`. The plan limit is `Plan.customDomains`. |
| Storage | `src/lib/storage/{box,files,quota,allowance}.ts` | Files are sealed per workspace, paths are per tenant, and the quota comes from `storageMb`. Image sniffing exists only in `src/lib/cms/media.ts` `sniffImage`. |
| Backups | `src/lib/backup/*`; `Backup`, `BackupSchedule`, `PlatformBackup`, `RestoreRun` | Site content in the workspace DB is covered by these with no extra work. |
| Jobs | `scripts/platform-worker.ts`; `ProvisioningJob` (SKIP LOCKED, 3 attempts); `TenantJobLease` / `src/lib/platform/fanout.ts`; `PlatformMailJob` (unique `key`, DEAD state, `retryMailJob`); `deploy/scheduler.mjs` | The mail queue is the model to copy for a generic job: unique key, retry schedule, DEAD state and a staff retry. |
| Audit | `PlatformAuditLog` (`consoleAudit`, `src/lib/platform/console-guard.ts:55`); workspace `AuditLog` (`src/lib/audit.ts`) | **There is no `AuditEvent` model** and none is needed. |
| AI | `src/lib/ai/gateway.ts` `aiTurn` (credits, caps, pause); `src/lib/automate/ai/draft.ts` `draftWithAI` (parse, validate, re-prompt, max 3 turns); `src/lib/marketing/ai-design.ts` | Bedrock in India (`docs/deskzo-ai.md`). The validate-and-retry loop is the pattern to follow for WebsiteSpec. |
| Website features (the "plugins") | Booking: `BookingPage`/`Booking`, `src/lib/booking/*`, `/book/[slug]`, `book.js` embed. Forms: `InboundForm`, `FormWebsite`, `popup.js`. Chat: `src/lib/inbox/widget-script.ts`, `bot.ts`. Leads: `src/lib/lead-capture/*`. Visitors: `WebVisitor`. | Dental booking, enquiry forms and the chatbot already exist as embeddable workspace features. Leads land in the CRM, which is Deskzo's real advantage over a plain site builder. |
| Staff console | CRM: `src/app/platform-console/(console)/*` with `src/actions/platform/console-*.ts`, registered in `src/lib/internal-api/ops.ts`. Admin repo: `scripts/sync-from-crm.mjs`, `crm-sync.json`, `src/crm/client.ts`. | New staff pages are written in the CRM, exposed as ops, and synced into `deskzotwo-admin`. |
| Support queue | `SupportRequest` (SR-number, assignee, status, `context` Json), `SupportEntry` | Basis for "Request a plugin". |

## 2. Customer journey (brief §2)

**Reuse**
- Discovery and preview pages fit `src/app/platform-site/` (the bare domain), as a new `/sites` section.
- The same block renderer can render a template's demo content as its live preview.
- "Chat with Deskzo Sales" already exists for the marketing site: `src/lib/platform/site-chat.ts`.

**Gaps**
- The catalogue: categories, templates and versions.
- A configurator that saves its state (a draft quote) across returns from the preview.
- An estimate PDF or export.
- Onboarding inputs feeding AI generation.
- A section-level regenerate.
- A publish progress page.

**Conflicts and risks**
- **The region picker conflicts with "India only".** Hide it, and write `Tenant.region = "in"` as today. Keep the field in the data model only.
- **"Buy a domain" and "business email by mailbox count":** nothing exists (no registrar, no mailbox provisioning). Each needs a reseller contract, KYC and its own renewal and refund rules. Launch with "Deskzo subdomain" and "connect your domain". Make email an opt-in "notify me" or a partner hand-off.
- **"Free managed SSL and a premium option":** certificates are already automatic through Caddy on-demand TLS or Cloudflare for SaaS. A "premium SSL" (OV/EV) adds nothing to browsers today. Drop it.
- **Pay before the workspace exists:** today a workspace is made first and paid later (trial, then checkout in `src/lib/billing/checkout.ts`). Two choices:
  - (a) Keep that order: sign up for a trial with the template pinned, generate the draft, and pay at Publish. This is recommended; it needs no new Order model and no pre-tenant payment.
  - (b) Build pre-tenant checkout. That is new, and it must tie a payment to a `PendingSignup`.
- **Signup is invitation-only until staff open it** (`startSignup`). The public "Buy" flow depends on that switch, or on Sites invitations.
- **The itemised estimate.** The fields:
  - Website and plugins: monthly, recurring.
  - Domain: yearly, recurring.
  - Discounts: no coupon system exists, so drop them at launch.
  - GST: Razorpay plan amounts include GST (`platform-gst.ts`), so the estimate must show list price + 18% to match.

## 3. Templates, plugins and requests (brief §3)

**Templates**
- New. Model each template as **data**: an immutable `TemplateVersion` holding a WebsiteSpec of existing blocks plus demo content. Do not make it code. Then a site pins a version, a new version never changes live sites, and previews render through `src/components/site/blocks/render.tsx`.
- New block types belong in `src/components/site/blocks/types.ts` and `src/lib/cms/validate.ts`, shared by the marketing site and customer sites.
- **"10+ genuinely distinct designs per category"** is 50+ designs across the five launch categories, each needing review. That is unrealistic for a pilot. Launch dental with 3 designs that differ in layout and primary action, then add more against real demand. The 10+ target belongs to Phase 5, not the launch gate.

**Plugins**
- Map plugins onto what exists. Each plugin is a **module key** in `src/lib/modules.ts`, sold as a `Plan` of kind `ADDON` with `PlanModule` rows. Entitlement comes from `Tenant.entitlements`, which `computeEntitlements` works out; staff grants go through `TenantModuleOverride`; server checks use `requireModuleAccess`.
- So **`PluginEntitlement` and `PluginVersion` are not needed.** Store compatibility, dependencies and price display as catalogue metadata (`PluginDefinition`), keyed by module key.
- Prerequisite rules already exist in `src/lib/billing/plan-choice.ts`.
- Existing features become plugins: booking (`BookingPage`), enquiry forms, chatbot (inbox widget), and reminders (automate and mail).

**Plugins with no implementation**
- Live token queue: no implementation. `src/app/(public)/kiosk` and `src/app/(tv)/tv` are starting points.
- Deposits: not built.
- Cake customisation, preorder slots, pickup: not built.

**The dental queue and patient data**
- The queue holds health-adjacent personal data. India's DPDP Act applies.
- Show token numbers only, as the brief says.
- Keep patient names in the workspace database, never on the public display.

**Request a plugin**
- Reuse `SupportRequest` and `SupportEntry`, with a `kind = PLUGIN_REQUEST` or a category plus structured `context` (template, category, configuration). Reference numbers (SR-xxxx), assignment, entries and the staff inbox already exist.
- Add statuses for Existing solution suggested and Quote required, or map them onto entries.
- A separate `PluginRequest` table is only worth having if requests must be possible before a workspace exists. `SupportRequest.tenantId` is required today.

**Sales assistant**
- Ground it on catalogue and price data through `aiTurn`.
- Hand-off to staff: send the conversation as a `SupportRequest` with consent.

## 4. Editor and admin (brief §4)

**Customer editor**
- New UI, but the engine exists: block list, `savePageDraft`/`publishPage`/`restorePageVersion` (`src/lib/cms/content.ts`), validation, and media sniffing.
- These functions need porting from the control DB to workspace-DB models.
- The marketing CMS editor UI under `src/app/platform-cms/(cms)/pages` is the closest starting point for the canvas and properties panel.

**Revisions and rollback**
- `SitePageVersion` stores snapshots.
- For "publish a specific approved revision", add `liveRevisionId` and `previousLiveRevisionId` on the site. Rollback then just repoints to the previous revision.

**Customer roles**
- "Owners manage billing; editors manage content" maps to `billing.manage` (existing) and new `site.edit` and `site.publish` permissions.

**Staff console: placement conflict**
- The brief describes an "Operations dashboard", "Catalogue controls", "Fulfilment controls" and "Commercial controls".
- Per the owner's decision these screens go in **`deskzotwo-admin`**. They are written as:
  - CRM pages under `src/app/platform-console/(console)/sites/*`;
  - actions in `src/actions/platform/console-sites.ts` using `requireStaff` and `consoleAudit`;
  - loaders registered with `pages("sites")` in `src/lib/internal-api/ops.ts`;
  - then synced through `crm-sync.json`.
- Never write them directly into the admin repo with database access. The admin app holds no CRM database credentials.

**What already exists for the staff side**
- Domains: `console-domains.ts`.
- Billing and refunds: `console-billing.ts`, `refunds.ts`.
- Backups and restore: `backups` page and `RestoreRun`, with step-up.
- Audit: `audit` page, `PlatformAuditLog`.
- Provisioning: `provisioning` page.
- Moving a workspace: `workspace-move.ts`.
- Container placement: `Tenant.appServerId`.

**What is new for staff**
- A catalogue editor for categories, templates, versions and publish state.
- A Sites order and fulfilment board.

**"Hosting provider names, credentials, control panels and internal costs"**
- These exist only if external providers are used. With Deskzo rendering sites itself, there are none to hide.

## 5. Data model (brief §5)

| Proposed | Verdict | Use instead / where |
|---|---|---|
| Tenant | **Duplicate** | `Tenant` (control) |
| Membership | **Duplicate** | Workspace `User` with roles and permissions |
| SiteProject | New | Workspace DB: `Site` (one per workspace at first). Fields: `templateVersionId`, `liveRevisionId`, `previousLiveRevisionId`, `status`. |
| SiteRevision | New, mostly a port | Workspace DB, modelled on `SitePage`/`SitePageVersion`. Holds the WebsiteSpec Json, `templateVersionId`, `approvedAt`/`By` and `publishedAt`. Deployment status is not needed: publishing is a pointer swap plus cache invalidation. |
| Category, Template, TemplateVersion | New | Control DB. Catalogue data shared by everyone; read-only for tenants. |
| PluginVersion | **Drop** | A module key plus `PluginDefinition` metadata |
| PlanPriceVersion | **Duplicate** | `PlanPrice` (immutable, replaced) with `GatewayPrice` |
| PluginEntitlement | **Duplicate** | `Tenant.entitlements`, `PlanModule`, `TenantModuleOverride` |
| PluginRequest | **Mostly duplicate** | `SupportRequest` with a kind and `context` |
| Quote, QuoteLine | New, optional | Needed only for pre-tenant checkout or staff quotes. Otherwise use `offerFor` (`checkout.ts` L47) plus a saved configuration. `PlatformProforma` already snapshots items and totals for bank payments. |
| Order | New, optional | With trial-first (option (a)) a Subscription plus Invoice is the order. Add `Order` only for one-off items such as a domain purchase. |
| PaymentEvent | **Duplicate** | `BillingEvent` |
| Invoice, Subscription | **Duplicate** | `Invoice`, `Subscription`, `SubscriptionItem` |
| Domain, DNSChallenge, Certificate | **Duplicate** | `TenantDomain` (`verifyToken`, `verifiedAt`, `edge`) |
| HostingAllocation | **Drop for now** | `Tenant.appServerId`/`dbServerId` already place a workspace |
| Mailbox | New, deferred | Only once a mailbox provider is chosen |
| ProvisioningJob | **Extend, don't duplicate** | Keep `ProvisioningJob` for creating workspaces. Add one generic `PlatformJob` (`kind`, `key` unique, `tenantId`, `status` QUEUED/RUNNING/DONE/FAILED/MANUAL, `attempts`, `nextAttemptAt`, `correlationId`, `lastError`), modelled on `PlatformMailJob`, for site jobs such as AI generation and domain attach. |
| AuditEvent | **Duplicate** | `PlatformAuditLog` (staff and system) and workspace `AuditLog` (customer actions) |

**Where a customer site's content lives: the workspace database, not the control DB.**
- Isolation, backups, restore and moves then cover it with no extra work.
- Booking, forms and leads are already there.
- The brief's Phase 3 test ("a second tenant cannot read the site, assets, jobs or invoices") is then structural.
- Copying the marketing CMS's pattern (control-DB tables) would put every customer's site in one shared database. Do not do that.

**Rendering and hosting**
- No provider adapter is needed for brochure sites. The Next app renders the site from the workspace DB.
- **A routing change is needed.** Today every non-platform host is a workspace's CRM app (`src/proxy.ts` ~L316–345, `classifyHost`).
- A site needs a host kind that rewrites to a public site route (e.g. `src/app/(site)/[[...slug]]`), not the CRM sign-in:
  - Add a `TenantDomain` purpose, `SITE` vs `APP`.
  - Add a site subdomain scheme, e.g. `<slug>.deskzo.site`, or `www`-style on a separate platform domain.
- The CSP (`contentSecurityPolicyFor`, proxy L240) and caching need a site variant.
- `certificateAllowed` (`src/lib/tenancy/certificates.ts`) must allow SITE domains.
- With `DESKZO_SERVES` (planned in `admin-console-split.md`), sites run on the CRM VM (`app`), never the console VM.

**Provider adapters (Hostinger, reseller, VPS)**
- Unrealistic as a launch dependency. What Hostinger's or a reseller's API actually covers (site allocation, DNS, SSL, suspend) has not been checked and would need verifying with real credentials.
- An adapter layer for "allocate, deploy, suspend" duplicates what self-hosting already gives.
- Keep a `sandbox` adapter only behind the domain-registration and mailbox seams, if those are pursued.

**AI and untrusted content**
- Generate a WebsiteSpec through `aiTurn` and validate it with `checkPageDocument`-style publish-mode validation, re-prompting as in `draftWithAI`.
- Links pass `isAllowedHref`. Images may only reference the workspace's own uploaded assets.
- Prompt-injection defences today are prompt wording only (`src/lib/copilot/prompt.ts`). For imported web pages:
  - Fetching arbitrary URLs is a new SSRF surface. Defer it, or fetch through a locked-down fetcher (no private IPs, size and time caps).
  - Treat fetched text as data only.
  - Never let it pick block types outside the allow-list.
- Refuse generated testimonials, ratings, credentials and "years of experience" unless the customer supplied them. Enforce this in validation (no testimonial block filled from AI), not only in the prompt.
- Charge AI credits for generation and regeneration, or cap them per site.

**Payments**
- Duplicate events are already safe at the event layer.
- The new risk is **side effects**: provisioning or plugin activation started from a payment must key on something unique, such as `PlatformJob.key = "activate:" + invoiceId`, so a reprocessed event (`reprocessBillingEvent`, `webhooks.ts` L204) cannot repeat them.

## 6. Build sequence and exit tests (brief §6–7)

**Problems with the proposed phases**
- Phase 1 is a full public catalogue and configurator before any site can exist.
- Phase 2 builds checkout and entitlements.
- Rendering a customer's site, the actual product, only arrives in Phase 3.
- Phases 2 and 4 rebuild payments, idempotency and domains that already exist.
- The exit tests are good and should be kept, rewritten against existing models. For example, "duplicate signed payment events produce one order and one set of jobs" becomes a `check:` suite replaying a Razorpay event through `processRecorded` and asserting one `Invoice` and one `PlatformJob`.

**Smaller first vertical slice: "one dental site, live on a Deskzo subdomain"** *(replaced by "Revised first slice" in section 0 after the owner's answers; the file list below still applies)*

| Step | Touches |
|---|---|
| 1. Site content in the workspace DB: `Site`, `SiteRevision` (WebsiteSpec Json), `SiteAsset`, plus a migration | `prisma/schema.prisma`; migration under `prisma/migrations/`; `npm run tenants:migrate` |
| 2. Shared blocks and validation for customer sites: reuse block types, add `WebsiteSpec` = `{ pages: [{ slug, title, seo, blocks }], theme }` | `src/components/site/blocks/types.ts`, `src/lib/cms/validate.ts` (or a sibling `src/lib/sites/spec.ts`) |
| 3. Catalogue in the control DB: `SiteCategory`, `SiteTemplate`, `SiteTemplateVersion` (immutable spec + demo content, `active`), seeded with **one** template, "Nova Dental Studio" | `prisma/control/schema.prisma`; `prisma/control/migrations`; a `scripts/sites-seed.ts` like `price-book.ts` |
| 4. Product, plan and module: `sites` product; modules `site`, `site.booking`; a `deskzo-sites` plan with a test `PlanPrice` | `src/lib/products.ts`, `src/lib/modules.ts`, `src/lib/platform/product-plans.ts`, `price-book.ts` |
| 5. Signup with a pinned template: `PendingSignup.siteTemplateVersionId`; the worker copies the version's spec into the first `SiteRevision`; a disabled version is refused at `startSignup` | `src/actions/platform/signup.ts`, `src/lib/platform/provisioning.ts` (`runJob`), control schema |
| 6. Editor (minimal): edit text and images of existing sections, reorder sections, save draft, mobile preview, publish, roll back | New `src/app/(dashboard)/site/*`, `src/actions/site.ts`, `src/lib/sites/content.ts` (port of `src/lib/cms/content.ts`) |
| 7. Public rendering on `<slug>.<SITES_DOMAIN>` | `src/lib/tenancy/host.ts` (new `site` kind), `src/proxy.ts`, new `src/app/(site)/[[...slug]]/page.tsx`, `src/lib/tenancy/certificates.ts` |
| 8. Booking block, embedding the existing `BookingPage` | A new block type using `src/lib/booking/embed.ts` |
| 9. Checks | `scripts/check-sites.ts` (pinning, disabled template, publish and rollback, spec validation refusals); `check:tenancy-isolation` extended to sites; pentest cases for the site host |

**Left out of the slice**
- Public catalogue browsing: one direct "Start with this design" link is enough.
- AI generation (next slice), custom domains (existing; enable in slice 2), plugin requests, the console catalogue editor, the queue, domain purchase and email.
- Payment uses the existing trial and checkout flow unchanged.

**Slice 2 candidates, in order**
1. AI onboarding draft (`aiTurn` + validate + regenerate section).
2. Custom domain for the site (`TenantDomain` with purpose SITE).
3. Public `/sites` catalogue on `platform-site`.
4. Console catalogue pages via ops, synced to admin.
5. Plugin requests on `SupportRequest`.

**New environment variables** (names only)
- `SITES_DOMAIN`, e.g. `deskzo.site`.
- `SITES_PREVIEW_TTL_MIN`.
- Everything else (gateway keys, AI, storage) already lives in `PlatformSetting` or existing env.

## 7. Open questions for the owner

*Answered on 4 Dec 2026, except where section 0 says otherwise. Section 0 lists what is still open. The original questions are kept below.*

1. **Pay first or trial first?** Trial with the template pinned and pay at Publish reuses everything. Pay-before-workspace needs a new Order/Quote flow tied to `PendingSignup`.
2. **Is a Sites customer a normal Deskzo workspace,** with CRM access to its leads and bookings, or a cut-down "site only" workspace? This decides seat pricing (today per person), which modules it sees, and the signup copy.
3. **Site domain:** a separate public domain (e.g. `deskzo.site`) or `<slug>.deskzo.com`? The latter collides with the CRM's workspace hosts.
4. **Domain registration and business email at launch, or later?** If at launch, which registrar and which mail provider (reseller agreements, KYC, renewal and refund policy)?
5. **External hosting providers:** confirm they are not needed for brochure and lead sites (self-hosted rendering). If they are wanted, say for which customer case.
6. **Template count for launch:** accept 3 dental designs for the pilot instead of "10+ per category"? Who designs and reviews them?
7. **Pricing:** Sites plan price and interval (monthly default?), plugin prices, and whether the yearly "ten months" rule from `docs/pricing-india.md` applies.
8. **Live queue:** is it in the dental pilot? It is fully new (display, staff controls, token numbering), and it carries DPDP obligations for patient data.
9. **AI:** do generation and regeneration spend the workspace's AI credits, or have a separate Sites allowance?
10. **Public signup:** does Sites open public signup (today invitation-only), or start through invitations and partners?
11. **Verified trust metrics:** who signs off on published customer counts, and where are they stored (a `PlatformSetting`)?

## Appendix: corrections to the brief's assumptions

- "Tenant-aware API, durable job queue, managed secrets, CDN": all exist (`runAsTenant`; worker with leases and the mail queue; secrets sealed with `PLATFORM_MASTER_KEY` in `PlatformSetting`; Cloudflare for SaaS).
- "Server region" collection: India only (owner, 27 Nov 2026).
- The console split is done through the internal API (`docs/internal-api.md`, phases 1–2 done). New staff features must follow that path.
