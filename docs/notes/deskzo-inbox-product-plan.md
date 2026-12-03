# Deskzo Inbox as its own product — comparison and plan (draft, 27 Nov 2026)

Owner's question (27 Nov 2026): can the WhatsApp chat and website chatbot be a separate product, like WATI, Interakt or Gupshup?

**Short answer: yes.** Sell it as a smaller Deskzo product ("Deskzo Inbox"), the way Deskzo Pipeline is sold. Don't make it a separate company or code base. Launch it only once Meta approves Deskzo as a Tech Provider. Until then nobody can connect their own number without hand setup.

Nothing here is decided. Prices and order are proposals for the owner to change.

## 1. What we have today

Evidence: `src/lib/inbox/*`, `src/actions/inbox*.ts`, `src/components/inbox/*`, `src/lib/products.ts`.

- **Packaging.** "Customer inbox" is an **add-on** (`AddOnKey "inbox"`) that Deskzo One includes. There is no inbox-only product and no price line in `docs/pricing-india.md`.
- **Built:**
  - Shared inbox for website chat and WhatsApp: views, queue or round-robin assignment, private notes with @mentions, tags, saved replies, blocking, agent status.
  - Website widget: snippet, colours, pre-chat form, proactive messages, files, rating, visitor tracking.
  - Office hours and away messages.
  - AI answers: website pages, set answers, AI Knowledge; billed in credits.
  - WhatsApp Cloud API in both directions: media, ticks, several numbers, reps' own numbers.
  - Links to CRM leads and contacts; tickets from chats; response-time and CSAT reports.
- **Partial:**
  - The bot is keyword rules (up to 30), not a flow builder.
  - Broadcasts exist only in Marketing campaigns, with a hand-typed template name and no delivered or read reports.
  - Contacts and segments live in the CRM, not the inbox.
  - Status is open or closed only; there is no pending or snoozed.
- **Coded but switched off:** Embedded Signup with coexistence (keep the WhatsApp Business app on the same number). It waits on Meta Tech Provider approval.
- **Not built:**
  - template manager (create, submit to Meta, sync status)
  - click-to-WhatsApp ad tracking
  - a WhatsApp button, QR code or links for websites
  - catalogue, payments, Shopify or WooCommerce, abandoned cart
  - inbox API and webhooks
  - inbox screens in the phone app
  - Instagram or Messenger

## 2. The competition in India

Prices were seen 27 Nov 2026, per month, before GST.

| | WATI | Interakt | AiSensy | Gallabox | DoubleTick |
|---|---|---|---|---|---|
| Entry plan | ₹2,699 (quarterly) | ₹2,799 | ~₹1,500 (third-party, unverified) | ₹2,999 (₹2,399 annual) | ₹3,000 |
| Next plan | ₹5,799 | ₹3,799 | ~₹3,200 (unverified) | ₹6,999 | ₹7,700 |
| Agents on entry | 3, no extras | unlimited | unlimited | 3, hard cap | 5 |
| Meta charges | marked up (rate not published) | about +11% on marketing | about +26% on marketing | "with our markup" | not stated |
| Free plan | 7-day trial | trial | "Free Forever" (unclear) | trial | 7-day trial |

**Every one of them has:**
- shared inbox
- broadcasts
- template manager
- API
- Android and iOS apps
- coexistence, or coexistence in beta

**Most also have:**
- flow builder (often on the second plan or as a paid add-on)
- AI agent (usually a paid add-on)
- catalogue and payments
- Shopify
- Instagram

Sources are the vendors' pricing pages: wati.io, interakt.shop, aisensy.com, gallabox.com and doubletick.io.

**Meta, India:**
- Billing has been per message since 1 Jul 2025. Marketing is about ₹0.86 and utility about ₹0.115. These come from a third party and haven't been checked against Meta's own rate card.
- Since 1 Oct 2026, service messages are charged after 1,000 free per number per month.
- Accounts must be on INR billing by 31 Dec 2026, or Meta stops their messages from 1 Jan 2027.

**Tech Provider vs Solution Partner:**
- A **Tech Provider** onboards customers with Embedded Signup, and each customer pays Meta with their own card.
- Only a **Solution Partner** can re-bill Meta's charges, which is how the tools above add a markup. Becoming one is a long process.

## 3. Where Deskzo can win

1. **No markup on Meta.** As a Tech Provider, our customers pay Meta directly, at Meta's price. Interakt adds about 11% and AiSensy about 26%. Gallabox and WATI also mark up. "Meta's price, nothing on top" is a simple, true pitch.
2. **A real CRM underneath.** Chats already become leads, tickets and contacts. The others are inboxes with a thin contact list, and Interakt sells its CRM as a ₹2,499 add-on. Our upgrade path is Inbox → Pipeline → One, with nothing to migrate.
3. **Website chat and WhatsApp in one place, with AI answers built in.** This includes office hours, visitor journeys and the "what brings wins" report.
4. **Reps' own numbers.** These come together with a shared number, and suit Indian sales teams that sell from their phones.

**Where we are behind, and must catch up before charging:** template manager, broadcasts with reports, the phone app and a flow builder. Every competitor has the first three.

## 4. Proposed pricing (to test, not decided)

These are flat plans per workspace, not per person. Our ₹1,499 per person would look expensive beside ₹2,699 for three agents. Meta's charges are paid by the customer to Meta directly.

| Plan | Price (before GST) | What's in it |
|---|---|---|
| **Free** | ₹0 | Website chat and keyword bot, 2 agents, "Powered by Deskzo" on the widget. This is the hook for sign-ups. |
| **Inbox** | ₹1,999/month (₹1,699 annual) | One WhatsApp number plus website chat, 5 agents (+₹399 each), templates, broadcasts, office hours, reports, CRM contacts and leads |
| **Inbox Pro** | ₹4,499/month (₹3,799 annual) | 3 numbers, 15 agents (+₹299), AI answers with 1,000 credits a month, flow builder, ad tracking, Shopify, API and webhooks |

- Deskzo One keeps the inbox included.
- Pipeline customers can add Inbox at the same price.
- Moving from Inbox to Pipeline or One keeps every chat and contact.

**Why these prices:**
- Below WATI, Interakt and Gallabox at the first paid plan, and more agents than WATI or Gallabox.
- The ~11–26% markup we don't take also saves a heavy sender more than the plan costs.

## 5. Phases

**Phase 0: unblock (owner + Meta, no code).**
- Finish the Meta App Review for Tech Provider: legal and data-handling answers, the two screencasts, test API calls.
- Nothing below can be sold without it.

**Phase 1: a product people can sign up for.** This is the minimum to charge for.
- Add `inbox` as a **product** in `src/lib/products.ts`, not only an add-on:
  - its own sign-up path on deskzo.com
  - a slim menu: Inbox, Contacts, Reports, Settings
  - a pricing page and the Free plan
- **Template manager.** Create a template, submit it to Meta's `message_templates` API, sync its status, and pick it from a list instead of typing the name. Marketing, Automate and start-chat then use the same list.
- **Broadcasts from the inbox:**
  - pick a list or segment and an approved template, schedule it
  - delivered, read, replied and failed reports, by feeding WhatsApp status webhooks into the campaign
  - opt-outs through the existing suppression
- **Website WhatsApp button, links and QR code**, with the source recorded on the conversation.
- Pending or snoozed status for chats.
- Onboarding note: the customer's WhatsApp account must be on INR billing.

**Phase 2: match the field.**
- **Inbox in the Android app:** list, reply, assign, notifications. All competitors have this, and DoubleTick sells on it.
- **No-code flow builder.** Buttons and lists, branching, collect details, hand over. It should reuse Automate's engine where it can.
- **Click-to-WhatsApp ad tracking:** read Meta's referral on the first message and show which ad brought the chat and the lead.
- **Inbox API and webhooks** (message received, conversation assigned or closed).

**Phase 3: commerce and more channels.**
- Catalogue messages and payment links (Razorpay and Cashfree are already used for pay links).
- Shopify and WooCommerce: order updates, abandoned cart, cash-on-delivery to prepaid.
- Instagram DMs in the same inbox.

**Not now:**
- **Becoming a Solution Partner.** It's long, and its main use is re-billing Meta with a markup, which is the thing we'd pitch against. Revisit only if customers ask us to pay Meta for them.
- **AI voice agents.**

## 6. Risks

- **It's a crowded, price-led market.** Low revenue per account means support cost decides the margin. Self-serve onboarding and help guides matter more here than in Deskzo One.
- **Meta changes pricing and rules often.** There were three changes in 2026 alone. Keep Meta's rates out of our own bills, which the Tech Provider route does.
- **Meta Tech Provider approval is outside our control.** Its timing is the launch date.
- **Free-plan abuse of website chat** (spam, storage). Use the existing storage budgets and word filter, and cap free conversations per month.

## 7. Questions for the owner

1. Name: "Deskzo Inbox", or something else?
2. A Free website-chat plan: yes or no?
3. Are the price points in section 4 roughly right?
4. Which comes first in phase 2: the phone app or the flow builder?
