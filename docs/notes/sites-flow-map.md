# Deskzo Sites: the complete-flow brief, mapped to the code

Date: 4 Dec 2026
Mapped: "Deskzo_Sites_Complete_Flow_for_Claude.md" (the flow brief), against `wroffy-dev/deskzotwo` as of `8b6ac49` plus the console catalogue (branch `claude/sites-console`).

This is the first step the flow brief asks for (its §7.7): each screen ID with what already serves it. The earlier review, `docs/notes/sites-plan-review.md`, still holds the owner's decisions. **Where the two disagree, the owner's answers in that review win** until the owner says otherwise. The disagreements are listed first.

Status words:
- **Built**: works end to end today.
- **Part**: some of it exists; what is missing is listed.
- **Not built**: nothing serves it yet.

## 1. Where the flow brief differs from the owner's decisions

| # | The flow brief | The owner's decision (sites-plan-review.md) | Needs |
|---|---|---|---|
| 1 | Configurator and itemised estimate **before** sign-in (B05–B08), then sign-in, pay, and only then an editable draft. | The "middle path" by default: register, answer business questions, AI draft, private preview, then plan and pay, then the full editor. Staff choose the flow in the console. | Owner: whether an estimate before registering joins every flow. The flow brief's order is close to the "Pay first" flow with an estimate in front. |
| 2 | Dental **and bakery** seeded, with online orders (C03, O12) and the merchant's own payments. | Dental first: 5 designs (2 free, 3 premium). Nothing yet on selling goods. | Owner: bakery and commerce now, or after the dental pilot. Commerce is all new work (catalogue, stock, pickup slots, the merchant's gateway). |
| 3 | Every paid item priced from versioned price data in the configurator. | Premium design: a one-off fee, as an order line. How it is charged is still open, and signup refuses premium designs today. | Owner: where a premium design's price is set (a price on the design, or an add-on plan). |
| 4 | Template demos at `deskzo.site/preview/<slug>`. | Designs are previewed at `deskzo.com/sites/<design>`. `deskzo.site/preview/<token>` is for a customer's own draft. | Nothing: keep the owner's addresses. |
| 5 | "Managed Azure as the default if it matches the repo"; show the hosting region. | India only. Sites are served by Deskzo's own Sites VM. | Nothing: show "India" from configuration, with no region picker. |
| 6 | 2 distinct designs in each of the first two verticals for the alpha; 10+ per category before a category is advertised as complete. | 5 dental designs. | Nothing: the 10+ target is a content gate, not an engineering one. |

## 2. Buyer (B01–B12)

| ID | Status | What serves it today | Missing against the flow brief |
|---|---|---|---|
| B01 Home | Part | `deskzo.com/sites`, `src/app/platform-site/sites/page.tsx`: designs on sale by industry, read live from the catalogue. | Guided start (B03), example workflows, plans on the page. |
| B02 Discovery | Part | Industry filter (`?category=`). | Search, feature filters, a result count, a starting price on each card. |
| B03 Guided creation | Not built | — | Planned as the "AI draft" slice (`sites.generate`). |
| B04 Live preview | Part | `deskzo.com/sites/<design>/<page>`: the newest published version, drawn by the customer-site renderer (`src/components/sites/render.tsx`), links kept inside. "Use this design" starts signup; a premium design shows "Ask about this design". | Device switch, "what's included", a demo form or booking (sites have no form or booking blocks yet), Deskzo sales chat. |
| B05–B08 Configurator and estimate | Not built | Prices that are replaced, never edited: `Plan`, `PlanPrice`, `src/lib/platform/price-book.ts`. | A server-priced quote with an expiry (`Quote`/`QuoteLine` in the review; the workspace's `QuoteRequest` models are the CRM's own sales quotes, not this). |
| B09 Identify | Part | Signup carries `product=sites&design=` and pins the design's version (`PendingSignup.siteTemplateVersionId`, `src/actions/platform/signup.ts`). | Buying for a workspace that already exists; resuming a quote after sign-in. |
| B10 Checkout review | Part | The CRM's checkout (`src/lib/billing/checkout.ts`), Razorpay, Cashfree and Stripe, GST tax invoices with the buyer's GSTIN. | A Sites path with no trial; one-off lines (premium design, domain); the domain no-refund tick-box. |
| B11 Payment result | Part | Webhooks deduplicated by event id (`BillingEvent`), a daily reconcile. | A Sites order page with pending, paid and failed states. |
| B12 Site preparation | Part | Provisioning jobs copy the pinned design into the new workspace's site (`src/lib/platform/provisioning.ts`). | A status screen ("Payment received", "Preparing your site", "Draft ready"). |

## 3. Owner (O01–O16)

| ID | Status | What serves it today | Missing against the flow brief |
|---|---|---|---|
| O01 Launch home | Not built | — | A checklist page. Today the Website page opens straight into the editor. |
| O02 Business profile | Part | The business's name, in the site itself. | Hours, contacts and location as data; warnings about sample content left in. |
| O03–O04 Editor, pages, theme | Part | Website page (`src/app/(dashboard)/site/page.tsx`, `src/components/sites/site-editor.tsx`): a field editor for each section, sections moved up and down, theme colour and font, a save that refuses an older copy. `site.edit` permission. | A canvas, undo and redo, adding and renaming pages, per-page SEO in the editor (not checked in detail). |
| O05 Module setup | Not built | Booking pages, forms and the chat widget exist as CRM features. | Form and booking blocks on a site, wired to them. |
| O06 Owner preview | Not built | Signed preview links exist for deskzo.com's own CMS (`src/lib/cms/preview.ts`). | `deskzo.site/preview/<token>` for a customer's draft. |
| O07 Publish | Built | `publishSite` (`src/actions/site.ts`): the draft checked, frozen as a numbered revision, the live site pointed at it. `site.publish` permission. | Pre-publish warnings and a smoke test before switching. |
| O08 Public success | Part | `<workspace>.deskzo.site` serves only what was published (`src/app/site-public`, `src/lib/sites/host.ts`). | A success screen with the live link. |
| O09 Domain and TLS | Part | Custom domains with TXT proof and on-demand TLS exist for the CRM (`TenantDomain`, `src/lib/platform/domains.ts`). | Pointing a domain at a workspace's *site*. |
| O10 Lead inbox | Part | CRM leads (`src/lib/lead-capture/*`). | A site form that creates them (C01). |
| O11 Bookings desk | Part | CRM bookings (`src/lib/booking/*`). | A site booking block (C02). |
| O12 Commerce desk | Not built | — | See difference 2. |
| O13 Apps and requests | Not built | Add-on plans; support requests (`SupportRequest`) for "Request a plugin". | The plugin catalogue. |
| O14 History and restore | Built | Rollback to the previous revision and restore of any revision into the draft (`rollbackSite`, `restoreSiteRevision`). | A timeline of draft saves (only published revisions are kept). |
| O15 Billing and exits | Part | The CRM's billing pages, lifecycle hold and auto-close (`src/lib/billing/lifecycle.ts`). | Sites wording; module impact of a plan change. |
| O16 Analytics and permissions | Part | Workspace users and permissions (`site.edit`, `site.publish`). | Visit counts for a site. |

## 4. The merchant's visitors (C01–C04)

| ID | Status | Notes |
|---|---|---|
| C01 Lead | Not built | Needs a form block. The CRM's form and lead capture are the destination. |
| C02 Appointment | Not built | The revised first slice planned a booking block calling the CRM's public booking endpoint. |
| C03 Product order | Not built | See difference 2. |
| C04 Public recovery | Part | A plain 404 for a missing page or a workspace that isn't running. A branded 404 is not built. |

## 5. Platform admin (A01–A07)

| ID | Status | What serves it today |
|---|---|---|
| A01 Release a template | Built (this branch) | Console **Sites catalogue**: categories and designs (add, edit, tier, place, on and off sale), versions (a draft pasted as JSON or copied, replaced, deleted, published), any version drawn as a website. Audited; registered in `ops.ts`. A published version never changes, and sites keep the version they were made from. Missing: a peer-review step before publishing. |
| A02 Release a price or module | Part | Console plans and prices (`Plan`, `PlanPrice`). No price per design yet (difference 3). |
| A03 Payment exception | Part | Console billing pages and the daily reconcile. No Sites order view. |
| A04 Hosting and domain exception | Part | A workspace's domains on its console page, for the CRM's domains. |
| A05 Merchant incident | Not built | Scoped, time-limited access to a workspace's content. |
| A06 Plugin demand | Part | Console support requests. |
| A07 Data and account closure | Part | Console Privacy requests (a copy of one's data, erasure), and closing a workspace. |

## 6. What to build next

The flow brief's first connected slice is B01–B12, O01–O08, C01 and A03. Today the editor, publishing, rollback, the live address and template releases exist. Most of what is missing sits between the preview and the draft:
1. The configurator and server-priced quote (B05–B08).
2. Checkout and the order page (B10–B12).

That is also the slice the review says the pilot needs before its first customer. It waits on differences 1 and 3.

Two pieces need no decision and can be built first:
- **C01:** a form block on a site, creating a CRM lead.
- **B04:** a device switch and "what's included" on the design preview.
