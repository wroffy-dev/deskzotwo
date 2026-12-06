# Deskzo Sites — where the website builder goes next (draft, 6 Dec 2026)

The owner asked for four things while the premium templates were being built (branch `claude/sites-templates`):

- Shopify-level websites, functions, templates and controls.
- An Elementor-style editor, with a Basic edition for lower plans and a Pro edition for higher ones.
- Sites that are SEO, GEO and AEO ready, follow Google's guidelines and load fast.
- Everything Elementor can do, kept secure.

This note says what exists today, what is missing, and an order to build it in. **Nothing here is decided.** The phases and the Basic/Pro split are proposals for the owner to change.

## 1. What the branch has today

Evidence: `src/lib/sites/studio/*`, `src/components/sites/studio/*`, `src/actions/site-studio.ts`, `scripts/check-sites-templates.ts`.

- **Three premium designs.**
  - Atelier, for skincare: shop, product pages, routines, demo bag and checkout.
  - Clarity, for dental clinics: treatments, dentists, clinic and hours, and a five-step appointment booking.
  - Hearth, for bakeries: visual menu, occasions, cake options, pickup slots and a demo order.
  - All their art is original SVG illustration, with no stock photos, and they claim no reviews, awards or customer counts.
- **One schema for every site.** The site document (`schema.ts`, versioned, checked by `checkSiteDoc`) holds pages, sections and styles. The business's own data (`data.ts`) is kept apart: name, contact, hours, products and prices. A site's draft and its live version are kept apart too.
- **The editor** at `/site/editor`:
  - Sections: a library to add from, drag or Alt+arrow reordering, duplicate, hide and delete, and a layers list.
  - Canvas: desktop, tablet and phone views; click to select a section or an element.
  - Inspector: content, style and advanced tabs; visibility per screen size; site-wide colours, fonts and buttons, with a contrast warning.
  - Drafts: autosave, undo and redo, revisions with restore, a private preview, and publishing only on request.
- **Deskzo AI edits.** Choose an element, a section, a page or the whole site. You see a before and after; Apply, Reject or Undo. It never publishes, and it never sees or changes prices, stock, bookings or payments.
- **Basic and Pro** (`editions.ts`). The commerce and booking sections are Pro: products, collections, routine, product detail, checkout, treatments, team, booking, menu and pickup order. The server refuses a Basic save that adds one. A premium design cannot be published until it is paid for (`publishNeeds`).
- **SEO, GEO and AEO.** See section 6.

## 2. Shopify level: the website is the shop front, the CRM is the back office

Deskzo already keeps items, orders, payments, customers, bookings and stock for its tenants. A Shopify-level site should **use those, not copy them**. A second product list or order book inside Sites would drift from the CRM and double the support work.

Candidates to reuse are listed below. Read each one before building on it; none has been looked at in detail.

| Need | Already in the CRM (to check) |
|---|---|
| Products, prices, variants, stock | `Item`, `ItemCategory`, `ProductFamily`, `ItemBatch`/`ItemSerial`, `src/lib/items`, `src/lib/inventory` |
| Orders | `src/lib/orders`, `OrderPriceChange`, `OrderRebate` |
| Payments | `PaymentGateway`, `PaymentLink`, `Payment`, `CustomerRefund` |
| Customers | `Contact`, `src/lib/customers`, `ContactConsent` |
| Appointments | `src/lib/booking`, `src/lib/calendar` |
| Enquiries | `Lead`, `src/lib/lead-capture`, `src/lib/forms` |
| GST, invoices | `src/lib/gst-engine.ts`, `src/lib/einvoice`, `src/lib/documents` |
| Messages | `src/lib/inbox` (WhatsApp), customer email settings |

### Phase 1: real orders and bookings (needed before launch)

**Built 6 Dec 2026** (`src/lib/sites/site-orders.ts`, `site-orders-admin.ts`, `item-prices.ts`, `order-form.ts`; `check:site-orders`). A published site that Website › Settings switches on takes real orders and appointment requests; the editor, the owner's preview and a site still showing its design's sample details keep the demo. What the owner should know, and may want to decide otherwise:

1. **Website orders are their own records** (`site_orders`, references `W-1`), listed in Website › Orders, not the CRM's Orders. The CRM order (`CompanyProduct`) is one item for a business customer that needs approval and a vendor to fulfil; a bag of croissants is neither.
2. **The customer is a CRM walk-in** found or made by their mobile number (`src/lib/walk-ins`, channel Website), so every order and request needs a mobile; an email alone isn't enough.
3. **Paying online** makes a CRM deposit and a pay link from the workspace's own gateway, and is offered only while that gateway is in test mode — `SITES_LIVE_PAYMENTS=on` lets a live gateway take money. No gateway was called while this was built. A paid deposit marks the order paid (`DEPOSIT_PAID`, source `site_order`). Gateway links have no return address, so the confirmation shows a Pay button rather than sending the visitor away.
4. **A product linked to a CRM item** (Business details › Products › Link to an item) takes the item's selling price plus its GST, as the Digital menu shows prices before tax; it's sold out when the item is switched off or sold out on the Digital menu. The browser never sends a price: the server prices the bag again and, if it changed, the bag takes the new prices and the visitor places it again.
5. **Messages to customers go on WhatsApp only, and only when they ticked the box**: "ready to collect" (`order.ready`) when a pickup order is marked ready, and `booking.confirmed` / `booking.cancelled` when a request is confirmed, declined or cancelled — each only where an admin has switched that message on. There is no customer email: the CRM has no order email to reuse.
6. **Off until switched on**, per site, in Website › Settings (orders, paying online, appointment requests), and nothing is taken while the site still shows its design's sample details.
7. **Cash on delivery and paying at the counter** are always offered when orders are on.
8. **Appointment requests stay in Website › Bookings** (`site_bookings`, references `A-1`). The CRM's booking module needs its hosts to be users and has no "requested" state; a dentist on the site is a profile, not a user. Confirming checks the same dentist isn't already confirmed at that time.
9. **No stock is held** for an order: that comes with stock from inventory in Phase 2. Table reservations stay with the Reservations module.

- **Products from the CRM.** A site's products come from CRM items, so a price changes in one place. Today they are a copy in the site's business data.
- **Checkout and payment.**
  - Checkout creates a CRM order and takes payment through the tenant's own gateway.
  - Build it against test keys first. No real gateway is called until the owner says so.
  - "Pay at pickup" and "pay at the clinic" become a CRM order without payment.
- **Pickup and bookings.**
  - A bakery's pickup slot becomes an order with a pickup time; the daily cut-off and notice rules are already in the design.
  - A dental booking becomes an appointment request in the booking module, which the clinic confirms.
- **Forms and messages.**
  - Contact forms create CRM leads, with spam protection and a rate limit. **Done 6 Dec 2026:** the editor's Enquiry form section posts to `/enquiry.json` on the site's host; each enquiry becomes a lead marked Website and is listed in Website › Enquiries (`src/lib/sites/enquiries.ts`, `check:site-admin`).
  - Confirmations go out by email and WhatsApp through what the CRM already sends, and only with the customer's consent.

### Phase 2: running the shop (site admin at `/site`)

**Started 6 Dec 2026** (owner: "website should be a separate menu not under marketing"): Website is its own section of the menu, under CRM, with Overview (`/site`), Enquiries (`/site/enquiries`) and Settings (`/site/settings`: the name here, the address, who enquiries go to, kept out of search engines). Enquiries and Settings need `site.publish`.

- Orders and bookings, as lists with their status: **done 6 Dec 2026** (Website › Orders and Bookings). Customers are CRM walk-ins.
- Selling rules: discount codes, delivery zones and charges, GST on each item, invoices from the CRM's documents.
- Stock shown on the site from inventory, with "sold out" and "only a few left".
- A reminder about an abandoned bag, only with consent.
- A business-data editor: hours, holidays, contact and pickup rules. These are already kept apart and saved by `saveSiteData`, but the editor has no screen for them yet.

### Phase 3: growth

- **Shop pages:** collections with filters and search; reviews only from buyers who really bought, never invented.
- **Content:** a blog (`src/lib/cms`); Hindi and other languages.
- **Marketing and numbers:** visitor analytics (`src/lib/visitors`); campaigns and remarketing through the marketing module.
- **Custom domains:** with TLS (`src/lib/dns.ts`).

### Phase 4: scale

- Subscriptions (`src/lib/recurring-billing`).
- B2B price lists.
- Pickup from more than one branch (`src/lib/branches`).
- Connections to the integrations the CRM already has.

## 3. Elementor parity: what is missing

Some Elementor features are left out on purpose:

- **Free positioning and pixel-placed elements.** They break on phones and make AI edits unsafe.
- **Unlimited custom breakpoints.** Sites keep three fixed screen sizes, so every site works on every phone.

Everything else is listed here.

| Elementor has | Deskzo Sites today | Proposal | Edition |
|---|---|---|---|
| Sections, drag, duplicate, hide, delete, navigator | Yes | | Basic |
| Responsive views, hide per device | Yes | | Basic |
| Global colours, fonts, buttons | Yes | | Basic |
| Per-section style overrides | Yes | | Basic |
| Undo/redo, revisions, preview, draft vs live | Yes | Show a visual comparison of revisions (`diffDocs` exists) | Basic |
| Widgets inside a section (add a button, icon, image anywhere) | Fixed fields per section | Blocks inside a section, in set slots, reordered like sections | Basic: a few blocks; Pro: all |
| Containers, nested columns | Each section has its own layouts | A "columns" section, 1–4 columns of blocks | Pro |
| Saved sections, global widgets | No | Save a section; linked copies that update everywhere | Pro |
| Template library, import/export | Designs only | Save a page as a template; export and import the JSON | Pro |
| Theme builder (header, footer, product template, conditions) | One header and footer per design | Header and footer variants; a product-page template | Pro |
| Popups, announcement bar triggers | Announcement bar only | Popups on delay or scroll, closable, never covering the page on phones | Pro |
| Form builder | Fixed forms in the demo journeys | Custom fields, multi-step forms, to CRM leads, with spam protection | Basic: contact form; Pro: custom |
| Motion effects, entrance animations | None (reduced motion is honoured) | A few entrance effects, switched off by "reduce motion" | Pro |
| Custom fonts, icon libraries | Curated fonts | Uploaded fonts, hosted by us | Pro |
| Media library | Art library and https addresses | Uploads with crop, focal point, alt text, WebP/AVIF in several sizes | Basic, with a size cap per plan |
| Dynamic tags | Business data is separate | Insert name, phone or hours into any text field | Basic |
| Loop grid | Product grid | A grid of any list (posts, team, services) | Pro |
| Custom CSS, custom code | None | See section 5. Scoped CSS only; known tags as plain IDs | Pro |
| Role manager | CRM roles | Who may edit and who may publish | Pro |
| Maintenance / coming soon mode | No | One switch | Basic |
| A/B tests | No | Later | Pro |

## 4. Basic and Pro

The proposal:

- **Basic, on every plan:**
  - the generic sections, global styles, three screen sizes, revisions and SEO;
  - a contact form and a capped media library;
  - AI edits, paid for in credits.
- **Pro, on higher plans:**
  - the commerce and booking sections (as now);
  - blocks inside columns, saved and linked sections, theme parts, popups, motion, custom fonts, scoped CSS, roles and the full form builder.

How it is switched: the `site_pro` module. Adding it to plans (`Plan`/`PlanPrice`) belongs to the plans and quote work, not this branch. Outside production, `SITES_EDITION` can force an edition, for trying both.

## 5. Security

**Already true:**

- Every site document is checked on the server (`checkSiteDoc`) before it is saved or published. Text is rendered as text; there is no raw HTML anywhere.
- AI edits that contain HTML are refused.
- Links can only be:
  - the site's own paths or `#anchors`;
  - http and https addresses;
  - `mailto:` and `tel:`.
  - `javascript:` and similar are dropped (`cleanHref`).
- Images can only be:
  - from the art library;
  - an https address.
- On saving:
  - Every editor action checks who is calling before anything else.
  - Saves carry a version, so two tabs cannot overwrite each other.
  - The Basic/Pro rule is enforced on the server.
- AI edits never see prices and cannot touch products, stock, bookings or payments. The demo stand-in model cannot run in production.
- The sample sites are closed to search engines. The demo checkout and bookings send nothing.

**Needed before launch:**

- **Uploads:**
  - check the file type from its contents, not its name;
  - cap the size;
  - re-encode images, stripping location data;
  - keep them in the tenant's storage.
- **Public forms:** rate limits, a honeypot, and consent text.
- **Custom CSS (Pro):**
  - scoped to its section;
  - parsed, with `url()`, `@import` and expressions removed.
  - Custom scripts: no raw script boxes. Offer known tags as plain IDs instead (Google Analytics, Tag Manager, Meta Pixel), so nobody can paste code that steals visitors' data.
- **Headers on site hosts:** a Content Security Policy. The JSON-LD blocks are data, not script, and are already escaped (`scriptJson`).
- **An audit trail** of publish, restore and AI applies, in the tenant's audit log.

## 6. SEO, GEO and AEO

**Done and checked on a site host:**

- **Per page:** title, description, canonical, Open Graph, and `index, follow` with large image previews.
- **Structured data**, describing only what the page shows:
  - JSON-LD for the business (the right LocalBusiness kind: dentist, bakery, store);
  - products with their price in rupees;
  - breadcrumbs that all lead to real pages;
  - FAQ only where questions are on the page.
- **Each site has its own files:**
  - `sitemap.xml`: pages and products; checkout is left out.
  - `robots.txt`:
    - search engines and AI search crawlers are allowed;
    - AI-training crawlers and SEO-tool crawlers are not.
  - `llms.txt`: a plain summary for AI search, giving contact, pages, products and questions.
- **Checkout pages** are `noindex`. Sample sites are `noindex`, robots disallow everything, and their sitemap is empty.
- **Fixed on the way.** A site host's `robots.txt` used to get the platform's closed rules, because the proxy does not handle `robots.txt`. `src/app/robots.ts` now answers for site hosts.
- **Local development.** `SITES_DOMAIN` must not sit under `PLATFORM_DOMAIN`, so `site.localhost` does not work. Use `SITES_DOMAIN="deskzo-sites.test"` and send a `Host:` header.

**Speed.** Sections are rendered on the server, and the art is inline SVG with no image requests. JavaScript runs only in the interactive parts (`src/components/sites/studio/demo/*`): the phone menu, product options, menu browsing, bag and checkout, booking, pickup and forms. **Web Vitals have not been measured**, because a dev server's numbers mean nothing. Before launch:

- Run Lighthouse and WebPageTest on a production build of each design, on a mid-range phone over 4G.
- Targets: LCP under 2.5 s, CLS under 0.1, INP under 200 ms.
- Once uploads exist: responsive images with sizes, and an LCP image with priority.
- Subset the fonts and preload the heading font.

## 7. Left before launch, in order

1. Real orders, payments and bookings (Phase 1), on test keys first. **Built 6 Dec 2026**; live payments wait for the owner (`SITES_LIVE_PAYMENTS`).
2. The purchase of a premium design clears `publishNeeds`. This is the configure and quote flow, owned by the plans work.
3. `site_pro` added to plans.
4. Site admin at `/site` (Overview, Enquiries, Settings, Orders and Bookings done 6 Dec 2026; the business-data editor to come), and custom domains.
5. The gallery and the admin console showing v2 designs, then synced to the admin repo (`ops.ts`, `crm-sync.json`).
6. Uploads and the media library, with the security rules in section 5.
7. Production `SITES_DOMAIN`, wildcard TLS, and custom domains.
8. Web Vitals measured on a production build.
