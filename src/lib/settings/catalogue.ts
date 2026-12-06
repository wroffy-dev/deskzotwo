import type { LucideIcon } from "lucide-react";
import {
  Gauge,
  Wallet,
  DatabaseZap,
  CopyMinus,
  PhoneOff,
  Trash2,
  IndianRupee,
  LayoutTemplate,
  Inbox,
  Archive,
  SquareKanban,
  CreditCard,
  Banknote,
  Coins,
  BellRing,
  BadgePercent,
  BookLock,
  Boxes,
  Building2,
  CalendarDays,
  FileSignature,
  FileSpreadsheet,
  Fingerprint,
  Hash,
  KeyRound,
  Landmark,
  LayoutGrid,
  Link2,
  Blocks,
  Store,
  MessageSquareHeart,
  Globe,
  LifeBuoy,
  MailPlus,
  MailCheck,
  MailX,
  Megaphone,
  Palette,
  Languages,
  ReceiptText,
  ScrollText,
  Shapes,
  Send,
  ShieldCheck,
  Star,
  Tags,
  Trophy,
  Medal,
  Tv,
  MapPin,
  LocateFixed,
  MessageCircle,
  MessageSquareOff,
  Shuffle,
  Truck,
  UserCog,
  UserRound,
  Users,
  Wrench,
  Sparkles,
  Lock,
  CalendarCheck,
  ListChecks,
  ListPlus,
  Network,
  Smartphone,
  PhoneCall,
  CalendarClock,
  MessageSquareMore,
  BookOpen,
  Gift,
} from "lucide-react";
import { deskzoAppReady } from "@/lib/app/ready";
import { workspaceCountry, workspacePack } from "@/lib/country-pack";
import { featureAvailable } from "@/lib/entitlements";
import type { CountryFeature } from "@/lib/modules";

/**
 * Every setting in the app, in one list.
 *
 * ## Why a registry rather than two menus
 *
 * There are two ways to get at a setting — the index of grouped cards, and the sidebar that stands
 * beside every settings page — and they must agree. Written as two lists they would not: the last
 * four features each added a settings screen, and each one reached the horizontal tab strip and
 * nothing else, so the only way to find e-way bills was to already know the URL. One list rendered
 * twice cannot drift.
 *
 * ## Why settings that live elsewhere are in here too
 *
 * The chart of accounts, the holiday calendar, the reception tablets and the marketing templates
 * are all things an admin configures once and then forgets, which is the definition of a setting —
 * but they live inside their own modules because that is where the data is, and moving them would
 * be churn for its own sake. So they are listed here with `external: true`: findable from Settings,
 * still living where they belong. A setting nobody can find is not configurable.
 *
 * ## Gating
 *
 * Each entry names the permission its own page requires — not a blanket "is an admin" flag. The two
 * must agree, because a link whose page then refuses you is the invitation-to-a-locked-door problem
 * that `src/components/layout/sidebar.tsx` already avoids, and the tab strip this replaces did not:
 * it showed all eight tabs to everybody, including the auditor who could open exactly one of them.
 */

export type SettingsItem = {
  key: string;
  label: string;
  /** One line, shown under the label on the index. Says what it decides, not what it is called. */
  description: string;
  href: string;
  icon: LucideIcon;
  /**
   * The permission the destination page itself checks, verbatim.
   *
   * An array means any one of them opens it. `null` means anybody signed in may — used only for a
   * person's own preferences. `check:settings` asserts every key here exists and that it matches
   * what the destination page actually tests, because a link that names the wrong key is invisible
   * to the one person who holds the right one.
   */
  permission: string | string[] | null;
  /** True when the key is a prefix — `data.` opens on any one of ten export and import keys. */
  permissionPrefix?: boolean;
  /** The module that has to be switched on for this to exist at all — or, given several, any of them. */
  module?: string | readonly string[];
  /** Lives outside /settings, inside the module it configures. */
  external?: boolean;
  /**
   * Shown to the workspace's super admin alone — the account flag, not a permission, which is why it
   * can't be said with `permission`: the super admin holds every key, and every admin holds every one but the
   * super-admin-only keys, which a super admin may grant them (audit M-1, 2 Nov 2026).
   */
  superAdminOnly?: boolean;
  /**
   * Shown once what it is for is out — the Deskzo app's page before the app is (src/lib/app/ready.ts).
   * Asked on the server, where the menu is worked out.
   */
  released?: () => boolean;
  /**
   * A country-bound part of a module (`COUNTRY_FEATURES`, src/lib/modules.ts): shown only to a
   * workspace in one of its countries — e-invoices and e-way bills are India's (owner, 30 Oct 2026).
   * Asked of the workspace's country pack, on the server where the menu is worked out.
   */
  countryFeature?: CountryFeature;
};

export type SettingsGroup = {
  key: string;
  label: string;
  items: SettingsItem[];
};

export type SettingsSection = {
  key: string;
  label: string;
  description: string;
  groups: SettingsGroup[];
};

export const SETTINGS: SettingsSection[] = [
  {
    key: "organisation",
    label: "Organisation settings",
    description: "Who this company is, who works here, and what the government sees.",
    groups: [
      {
        key: "company",
        label: "Company",
        items: [
          {
            key: "organisation",
            label: "Profile",
            get description() {
              return workspacePack().india
                ? "Legal name, PAN, registered office, head-office GSTIN and bank accounts — what prints unless a branch says otherwise."
                : "Legal name, tax number, registered office and bank accounts — what prints unless a branch says otherwise.";
            },
            href: "/settings/organisation",
            icon: Building2,
            permission: "settings.manage",
          },
          {
            key: "branding",
            label: "Branding",
            description: "The app's own name, logo, colour and default theme.",
            href: "/settings/branding",
            icon: Palette,
            permission: "settings.manage",
          },
          {
            key: "wording",
            label: "Wording",
            description: "Your own words for leads, customers, orders and more — an Enquiry, a Booking, a Student — and for an order's statuses.",
            href: "/settings/wording",
            icon: Languages,
            permission: "settings.manage",
          },
          {
            key: "industry-templates",
            label: "Industry templates",
            description: "Start from how your kind of business works — a pipeline, order steps, words and fields for system integrators, IT services, software resellers, manufacturing, distribution, logistics, certification bodies, CA and consulting firms, staffing, training, agencies, solar, medical equipment, real estate developers or real estate brokers.",
            href: "/settings/industry-templates",
            icon: LayoutTemplate,
            permission: "settings.manage",
          },
          {
            key: "letterhead",
            label: "Letterhead",
            description: "The logo and signature block at the top and bottom of a printed document.",
            href: "/settings/letterhead",
            icon: FileSignature,
            permission: "settings.manage",
          },
          {
            key: "billing",
            label: "Plan & billing",
            description: "Your plan, paying for it, invoices, and how much of it is in use. The workspace owner's, and whoever they let manage billing.",
            href: "/settings/billing",
            icon: CreditCard,
            permission: "billing.manage",
          },
          {
            key: "domain",
            label: "Custom domain",
            description: "Reach the workspace at an address of your own, like erp.yourcompany.com — its DNS records and which address links use. The workspace owner's alone.",
            href: "/settings/domain",
            icon: Link2,
            permission: "settings.manage",
          },
          {
            key: "modules",
            label: "Modules",
            description: "Which parts of the app exist. Switching one off hides it everywhere.",
            href: "/settings/modules",
            icon: LayoutGrid,
            permission: "settings.manage",
          },
          {
            // Owner, 5 Dec 2026: modules by the kind of business they serve, installed or taken away here (src/lib/marketplace).
            key: "marketplace",
            label: "Marketplace",
            description: "Modules for your kind of business — healthcare, salons, food, retail, services and more — installed in a click, and what's on the way.",
            href: "/settings/marketplace",
            icon: Store,
            permission: "settings.manage",
          },
          {
            // Owner, 4 Dec 2026: every outside service in one marketplace, each switched on or off here (src/lib/integrations).
            key: "integrations",
            label: "Integrations",
            description: "Every app Deskzo connects to — calling, SMS and WhatsApp, lead portals, payments, accounting — with a switch for each.",
            href: "/settings/integrations",
            icon: Blocks,
            permission: "settings.manage",
          },
          {
            key: "copilot",
            label: "Deskzo AI",
            description: "Deskzo AI and drafting with AI — switch them on, cap each person's credits a day, and see who used how many.",
            href: "/settings/copilot",
            icon: Sparkles,
            permission: "settings.manage",
          },
          {
            // Owner, 23 Nov 2026: everybody's Deskzo AI chats and usage, for whoever may review them (src/lib/copilot/review.ts).
            key: "ai-activity",
            label: "AI activity",
            description: "Every person's Deskzo AI chats, deleted ones too, how much each uses it, and who has read whose chats.",
            href: "/settings/ai-activity",
            icon: Sparkles,
            permission: "copilot.review",
          },
          {
            // Owner, 19 Nov 2026: the AI as named teammates. Their names and photos are Deskzo's since 23 Nov 2026 (console, by country).
            key: "ai-teammates",
            label: "AI teammates",
            // Since 23 Nov 2026 everybody sees who's who and whether each is working; the switches are an admin's.
            description: "Who your AI teammates are, whether each is working here, and what they did this month — an admin switches each on or off.",
            href: "/settings/ai-teammates",
            icon: Sparkles,
            permission: null,
          },
          {
            // Owner, 3 Nov 2026: the company's own .md files that Deskzo AI answers from (src/lib/ai-knowledge).
            key: "ai-knowledge",
            label: "AI Knowledge",
            description: "Your own guides, product notes and processes as .md or .txt files — what Deskzo AI, and the inbox's bot where you let it, answers from.",
            href: "/settings/ai-knowledge",
            icon: BookOpen,
            permission: "settings.manage",
          },
          {
            key: "help",
            label: "Your company's guides",
            description: "Your own how-tos, SOPs and training videos in the rail — listed apart from Deskzo's help and videos, which come from Deskzo.",
            href: "/settings/help",
            icon: LifeBuoy,
            permission: "help.manage",
          },
          {
            key: "updates",
            label: "Company news",
            description: "News for everybody in the company, under Recent Updates and in the rail — now, or at a time you choose. Deskzo's What's new is separate.",
            href: "/settings/updates",
            icon: Megaphone,
            permission: "help.manage",
          },
          {
            key: "document-emails",
            label: "Document emails",
            description: "The subject and message sent with an emailed proposal, proforma, tax invoice or credit note.",
            href: "/settings/document-emails",
            icon: MailPlus,
            permission: "settings.manage",
            module: ["sales_documents", "purchase_documents"],
          },
        ],
      },
      {
        key: "people",
        label: "Staff",
        items: [
          {
            key: "permissions",
            label: "Access Control",
            description: "Who can do what: roles and the module matrix, field and document permissions, each person's exceptions, record scope, masking and its daily unmasking limit, and the log of every change.",
            href: "/settings/access",
            icon: ShieldCheck,
            permission: "permissions.view",
          },
          {
            key: "users",
            label: "Users",
            description: "Who can sign in, and the exceptions made for one person alone — permissions, record scope, masked fields and their daily limit.",
            href: "/settings/users",
            icon: UserCog,
            permission: "permissions.view",
          },
          {
            key: "departments",
            label: "Departments",
            description: "How people are grouped. Grouping only — a department carries no permissions.",
            href: "/settings/departments",
            icon: Network,
            permission: "permissions.view",
          },
          {
            key: "branches",
            label: "Branches",
            // The GSTIN is India's (owner, 30 Oct 2026) — see the transporters' below.
            get description() {
              return workspacePack().india
                ? "Your offices, shops and warehouses, where each person works, the GSTIN each one bills under, and which is the head office."
                : "Your offices, shops and warehouses, where each person works, and which is the head office.";
            },
            href: "/settings/branches",
            icon: MapPin,
            permission: "settings.manage",
          },
          {
            key: "activity",
            label: "Audit logs",
            description: "What has been done in the app, and by whom.",
            href: "/activity",
            icon: ScrollText,
            permission: null,
            external: true,
          },
          {
            // Owner, 30 Oct 2026: every approval, rejection and send-back in one place (src/actions/approval-history.ts).
            key: "approvals-history",
            label: "Approvals history",
            description: "Who approved, rejected or sent back what — orders, prices, quotations, expenses, leave, vouchers and the rest.",
            href: "/approvals/history",
            icon: ScrollText,
            permission: null,
            external: true,
          },
        ],
      },
      {
        key: "security",
        label: "Security",
        items: [
          {
            key: "security",
            label: "Security & data protection",
            description: "Sign-in rules, two-factor, and the copy and screenshot deterrents.",
            href: "/settings/security",
            icon: ShieldCheck,
            permission: "security.manage",
          },
          {
            key: "access-control",
            label: "Devices, networks & sign-ins",
            description: "Who may sign in on what and from where, devices waiting for approval, and where everybody signed in from.",
            href: "/settings/security/access",
            icon: Fingerprint,
            permission: ["security.manage", "access.approveDevices", "access.viewSignIns"],
          },
          {
            key: "locks",
            label: "Account locks",
            description: "Lock one person — or, as super admin, the whole company — out of the CRM behind a notice they can't get past.",
            href: "/settings/locks",
            icon: Lock,
            permission: "users.lock",
          },
          {
            key: "chat",
            label: "Chat",
            description: "Whether files sent in chat can be saved, and how long messages are kept. The super admin can export one chat.",
            href: "/settings/chat",
            icon: MessageCircle,
            permission: "settings.manage",
            module: "chat",
          },
          {
            key: "word-filter",
            label: "Word filter",
            description: "Words kept out of chat and tickets: Deskzo's preset of abusive words in English, Hindi and Hinglish, and your own.",
            href: "/settings/word-filter",
            icon: MessageSquareOff,
            permission: "settings.manage",
            module: ["chat", "helpdesk"],
          },
        ],
      },
      {
        key: "compliance",
        label: "Taxes & compliance",
        items: [
          {
            key: "taxes",
            label: "Taxes",
            description: "The default rate new items and document lines start with, and items with no rate given it.",
            href: "/settings/taxes",
            icon: BadgePercent,
            permission: "settings.manage",
          },
          {
            key: "einvoicing",
            label: "e-Invoicing",
            description: "The IRP connection that stamps an invoice with its IRN and QR code.",
            href: "/settings/einvoicing",
            icon: ReceiptText,
            permission: "settings.manage",
            countryFeature: "einvoice",
          },
          {
            key: "eway",
            label: "e-Way bills",
            description: "The portal connection, and the threshold for movement inside your own state.",
            href: "/settings/eway",
            icon: Truck,
            permission: "settings.manage",
            module: "sales_documents",
            countryFeature: "eway",
          },
          {
            key: "numbering",
            label: "Document numbering",
            description: "The prefix and running number each kind of document is issued with.",
            href: "/settings/numbering",
            icon: Hash,
            permission: "settings.manage",
            module: ["sales_documents", "purchase_documents"],
          },
          {
            key: "document-templates",
            label: "Document templates",
            description: "How each kind of document looks on paper: several templates per kind, one the default — layout, colour, what it shows and its wording.",
            href: "/settings/document-templates",
            icon: LayoutTemplate,
            permission: "settings.manage",
            module: ["sales_documents", "purchase_documents"],
          },
          {
            key: "approvals",
            label: "Document approvals",
            description: "Which documents need signing off before they can be issued, and who may sign them.",
            href: "/settings/approvals",
            icon: ShieldCheck,
            permission: "settings.manage",
            module: ["sales_documents", "purchase_documents"],
          },
        ],
      },
      {
        key: "reach",
        label: "Customers & messaging",
        items: [
          {
            key: "portal",
            label: "Customer portal",
            description: "Who gets a login, what they can see, and what they can ask for.",
            href: "/settings/portal",
            icon: Users,
            permission: "portal.manage",
            module: "customer_portal",
          },
          {
            key: "messaging",
            label: "Mail & messaging",
            description: "The providers that send mail, the domain it comes from, and when it may go out.",
            href: "/settings/messaging",
            icon: Send,
            permission: "settings.manage",
            module: "marketing",
          },
          {
            // Owner, 18 Oct 2026: every email customers get, where it goes from, and the switches for those that go on their own (src/lib/customer-emails.ts).
            key: "customer-emails",
            label: "Customer emails",
            description: "Every email your customers get from here — which go on their own, where they're sent from, and what stops them — with a switch for the automatic ones.",
            href: "/settings/customer-emails",
            icon: MailCheck,
            permission: "settings.manage",
          },
          {
            // Owner, 28 Nov 2026: the DPDP toolkit — the privacy notice to the people in the CRM, and their consents (src/lib/privacy).
            key: "privacy",
            label: "Privacy (DPDP)",
            description: "Your privacy notice to the people in your CRM, who answers their concerns, sending it to existing contacts, and the consent register.",
            href: "/settings/privacy",
            icon: ScrollText,
            permission: "settings.manage",
          },
          {
            // Owner, 11 Nov 2026: the ready-written emails and WhatsApp messages people send by hand (src/lib/quick-messages).
            key: "message-templates",
            label: "Message templates",
            description: "Ready-written emails and WhatsApp messages your team sends by hand — after a call, or to introduce a new account manager.",
            href: "/settings/message-templates",
            icon: MailCheck,
            permission: "settings.manage",
          },
          {
            // Owner, 31 Oct 2026: an address or a whole domain the workspace never mails (src/lib/mail-blocks.ts) — every plan.
            key: "blocked-addresses",
            label: "Blocked addresses",
            description: "Addresses and whole domains this workspace never mails — all mail, invoices too, or only marketing and reminders.",
            href: "/settings/blocked-addresses",
            icon: MailX,
            permission: "settings.manage",
          },
          {
            // Owner, 18 Oct 2026: which notifications go by email too, chosen for everyone (src/lib/notifications/email-settings.ts).
            key: "notification-emails",
            label: "Email notifications",
            description: "Which notifications are emailed as well as shown in the app — the same for everyone — and where they're sent from.",
            href: "/settings/notification-emails",
            icon: BellRing,
            permission: "settings.manage",
            module: "notifications",
          },
          {
            key: "feedback",
            label: "Customer feedback",
            description: "How long a feedback link lasts, and what it says when it opens.",
            href: "/settings/feedback",
            icon: MessageSquareHeart,
            permission: "settings.manage",
            module: "feedback",
          },
          {
            key: "support-email",
            label: "Support email",
            description: "The address your support mail is forwarded to, so every email becomes a ticket, and how a new one is answered.",
            href: "/settings/support-email",
            icon: Inbox,
            permission: "settings.manage",
            module: "helpdesk",
          },
          {
            // Owner, 25 Nov 2026: colleagues' requests, apart from customers' tickets (src/lib/desks).
            key: "help-desk",
            label: "Help desk",
            description: "The desks employees ask inside the company — IT, admin, accounts — with the department behind each, what it can be asked for and its times.",
            href: "/settings/help-desk",
            icon: LifeBuoy,
            permission: "settings.manage",
            module: "desks",
          },
          {
            // Owner, 24 Oct 2026: website chat and WhatsApp in one inbox (src/lib/inbox).
            key: "inbox",
            label: "Customer inbox",
            description: "Your website's chat bubble and what its bot answers, your WhatsApp numbers — shared and reps' own — and whether new customers become leads.",
            href: "/settings/inbox",
            icon: MessageSquareMore,
            permission: "settings.manage",
            module: "inbox",
          },
          {
            // Owner, 28 Nov 2026: documents, pay-now links and reminders on WhatsApp, each switched on here (src/lib/whatsapp-uses).
            key: "whatsapp-messages",
            label: "WhatsApp messages",
            description: "Quotes, proformas and invoices sent on WhatsApp from their page, the pay-now link, and renewal, payment and appointment reminders — each off until you switch it on.",
            href: "/settings/whatsapp-messages",
            icon: MessageSquareMore,
            permission: "settings.manage",
          },
          {
            // Owner, 4 Dec 2026: the company's MSG91 account, and reminders by SMS, each switched on here (src/lib/msg91).
            key: "sms-messages",
            label: "SMS messages",
            description: "Connect MSG91: renewal, payment and appointment reminders go by SMS too, on your DLT-approved templates — each off until you switch it on.",
            href: "/settings/sms-messages",
            icon: Smartphone,
            permission: "settings.manage",
            countryFeature: "msg91",
          },
          {
            // Owner, 4 Dec 2026: SMS through the company's Twilio account instead of MSG91, chosen in SMS messages (src/lib/twilio).
            key: "twilio",
            label: "Twilio",
            description: "Connect your Twilio account: SMS reminders go from your Twilio number or Messaging Service instead of MSG91, with a report of each one delivered.",
            href: "/settings/twilio",
            icon: Smartphone,
            permission: "settings.manage",
            countryFeature: "twilio",
          },
          {
            // Owner, 26 Oct 2026: what happens to a subscription nobody renewed (src/lib/renewal-lapse.ts).
            key: "renewals",
            label: "Renewals",
            description: "When a subscription ends and isn't renewed: who's told, and after how many days it's marked Lost.",
            href: "/settings/renewals",
            icon: CalendarClock,
            permission: "settings.manage",
            module: "renewals",
          },
          {
            // Owner, 26 Oct 2026: the business's cloud telephony — CallerDesk first, Knowlarity since 4 Dec 2026 (src/lib/telephony).
            key: "telephony",
            label: "Cloud calling",
            description: "Connect CallerDesk or Knowlarity: Call buttons ring through your business number, and every call on it — answered or missed — is logged on Calls.",
            href: "/settings/telephony",
            icon: PhoneCall,
            permission: "settings.manage",
            module: "calls",
          },
          {
            // Owner, 14 Nov 2026: company and contact details from the workspace's own Apollo.io account (src/lib/apollo).
            key: "apollo",
            label: "Apollo",
            description: "Connect your Apollo.io account: fill a company's industry, size and social links, a contact's email and mobile, and find people at a company.",
            href: "/settings/apollo",
            icon: DatabaseZap,
            permission: "settings.manage",
            module: "companies",
          },
          {
            // Owner, 14 Nov 2026: the same from the workspace's own Lusha account (src/lib/lusha).
            key: "lusha",
            label: "Lusha",
            description: "Connect your Lusha account: a company's details, a contact's email and phone, and people at a company — beside or instead of Apollo.",
            href: "/settings/lusha",
            icon: DatabaseZap,
            permission: "settings.manage",
            module: "companies",
          },
        ],
      },
      {
        key: "leads",
        label: "Leads",
        items: [
          {
            key: "pipeline",
            label: "Pipeline",
            description: "The stages a lead moves through — your own names, order and colours, and what each counts as.",
            href: "/settings/pipeline",
            icon: SquareKanban,
            permission: "pipeline.manage",
            // Lead stages and pipelines, and an order's own steps — each half where its module is.
            module: ["leads", "orders"],
          },
          {
            // Owner, 6 Dec 2026: "lead source list should be editable so more sources can be added from settings" (src/lib/leads/source-options.ts).
            key: "lead-sources",
            label: "Lead sources",
            description: "Where leads come from — Website, Referral, Outbound call… — renamed, reordered or switched off, and your own added: a trade show, an ad campaign.",
            href: "/settings/lead-sources",
            icon: ListPlus,
            permission: "settings.manage",
            module: "leads",
          },
          {
            // Owner, 28 Nov 2026: what counts in a lead's score, what it learned from won and lost leads, and whether it works (src/lib/leads/score.ts).
            key: "lead-scoring",
            label: "Lead scoring",
            description: "What counts in each lead's score, what your own won and lost leads have taught it, and how often hot leads are really won.",
            href: "/settings/lead-scoring",
            icon: Gauge,
            permission: "settings.manage",
            module: "leads",
          },
          {
            key: "lead-assignment",
            label: "Lead assignment",
            description: "Who a new lead goes to — round robin, fewest open leads, by brand, designation, source or state.",
            href: "/settings/lead-assignment",
            icon: Shuffle,
            permission: "settings.manage",
            module: "leads",
          },
          {
            key: "lead-capture",
            label: "Lead capture API",
            description: "API keys for your websites to send enquiries in as leads, and the documentation to give their developers.",
            href: "/settings/lead-capture",
            icon: KeyRound,
            permission: "settings.manage",
            module: "leads",
          },
          {
            // Owner, 4 Dec 2026: buyer enquiries from the company's IndiaMART Lead Manager, into Leads (src/lib/indiamart).
            key: "indiamart",
            label: "IndiaMART",
            description: "Connect your IndiaMART Lead Manager: every buyer enquiry comes into Leads on its own, assigned and scored as a website enquiry is.",
            href: "/settings/indiamart",
            icon: Store,
            permission: "settings.manage",
            module: "leads",
            countryFeature: "indiamart",
          },
          {
            // Owner, 4 Dec 2026: enquiries on the company's JustDial listing, into Leads (src/lib/justdial).
            key: "justdial",
            label: "JustDial",
            description: "Connect your JustDial listing: every enquiry on it comes into Leads the moment it's made, assigned and scored as a website enquiry is.",
            href: "/settings/justdial",
            icon: Store,
            permission: "settings.manage",
            module: "leads",
            countryFeature: "justdial",
          },
          {
            // Owner, 4 Dec 2026: property enquiries from the company's 99acres listings, into Leads (src/lib/99acres).
            key: "99acres",
            label: "99acres",
            description: "Connect your 99acres account: every enquiry on your listings and projects comes into Leads on its own, assigned and scored as a website enquiry is.",
            href: "/settings/99acres",
            icon: Building2,
            permission: "settings.manage",
            module: "leads",
            countryFeature: "99acres",
          },
          {
            // Owner, 4 Dec 2026: property enquiries from the company's MagicBricks listings, into Leads (src/lib/magicbricks).
            key: "magicbricks",
            label: "MagicBricks",
            description: "Connect your MagicBricks account: every enquiry on your listings and projects comes into Leads on its own, assigned and scored as a website enquiry is.",
            href: "/settings/magicbricks",
            icon: Building2,
            permission: "settings.manage",
            module: "leads",
            countryFeature: "magicbricks",
          },
          {
            // Owner, 4 Dec 2026: property enquiries from the company's Housing.com projects and listings, into Leads (src/lib/housing).
            key: "housing",
            label: "Housing.com",
            description: "Connect your Housing.com account: every enquiry on your projects and listings comes into Leads on its own, assigned and scored as a website enquiry is.",
            href: "/settings/housing",
            icon: Building2,
            permission: "settings.manage",
            module: "leads",
            countryFeature: "housing",
          },
          {
            key: "developers",
            label: "Developers & API",
            description: "Keys for the public API that act as you — for Zapier, Make or your own systems — and its documentation.",
            href: "/settings/developers",
            icon: KeyRound,
            // Security admins too, to see and revoke everybody's keys (src/actions/api-keys.ts).
            permission: ["api.manage", "security.manage"],
          },
        ],
      },
      {
        key: "lists",
        label: "Lists & taxonomy",
        items: [
          {
            key: "lists",
            label: "Lists",
            description: "Industries, company types, contact designations, project types, and the vault's own tags. Brands and product families are under Items & Inventory.",
            href: "/settings/lists",
            icon: Tags,
            permission: "settings.manage",
          },
          {
            key: "customer-categories",
            label: "Customer categories",
            description: "How customers are grouped — the icon and colour beside every customer's name, and how to treat them.",
            href: "/settings/customer-categories",
            icon: Shapes,
            permission: "companies.manageCategories",
          },
          {
            // Owner, 31 Oct 2026: each customer's history with you, and its tier (src/lib/customers/loyalty-rules.ts).
            key: "customer-loyalty",
            label: "Customer loyalty",
            description: "The rules for New, Champion, Loyal, Growing, At risk and Lapsed — the badge on Customers — and refreshing every customer's figures.",
            href: "/settings/customer-loyalty",
            icon: Medal,
            permission: "settings.manage",
            module: "companies",
          },
          {
            key: "custom-fields",
            label: "Custom fields",
            description: "Your own fields on companies, contacts, leads, orders and products — where they appear, which are required, and who sees them.",
            href: "/settings/custom-fields",
            icon: ListPlus,
            permission: "fields.manage",
          },
          {
            // Owner, 12 Nov 2026: what must be filled in, and in what form, on companies, contacts and leads (src/lib/field-rules).
            key: "field-rules",
            label: "Field rules",
            description: "Make fields compulsory, or hold them to a length, format, range or no two the same — always, or only when another field says so.",
            href: "/settings/field-rules",
            icon: ListPlus,
            permission: "settings.manage",
          },
          {
            key: "pin-directory",
            label: "PIN directory",
            description: "India Post's PIN codes behind every address form — synced from data.gov.in.",
            // India's (owner, 14 Nov 2026).
            countryFeature: "pin",
            href: "/settings/pin-directory",
            icon: MapPin,
            permission: "settings.manage",
          },
          {
            key: "world-places",
            label: "World places",
            description: "States, cities and postal codes for addresses outside India — synced from GeoNames.",
            href: "/settings/world-places",
            icon: Globe,
            permission: "settings.manage",
          },
        ],
      },
    ],
  },
  {
    key: "modules",
    label: "Module settings",
    description: "Configuration that belongs to one part of the app, and lives with it.",
    groups: [
      {
        key: "purchase",
        label: "Purchase",
        items: [
          {
            key: "vendor-codes",
            label: "Vendor codes",
            description: "The prefix each new vendor's code starts with — VEN-0001, VEN-0002 — and codes for the vendors added before.",
            href: "/settings/vendor-codes",
            icon: Hash,
            permission: "settings.manage",
            module: "vendors",
          },
          {
            key: "rebate-programmes",
            label: "Rebate programmes",
            description: "The backend rebates OEMs and distributors pay — Adobe 20% on an approved deal registration, Microsoft 2% — suggested on each order.",
            href: "/settings/rebate-programmes",
            icon: BadgePercent,
            // Seen by whoever sees rebates; the page lets only rebates.manage change them.
            permission: "rebates.view",
            module: "orders",
          },
        ],
      },
      {
        key: "finance",
        label: "Accounting",
        items: [
          {
            // Owner, 23 Oct 2026: pay-now links through the business's Razorpay or Cashfree, payment reminders,
            // credit hold and MSME late-payment interest (src/lib/collect).
            key: "payment-collection",
            label: "Payment collection",
            description: "Pay-now links through your Razorpay, Cashfree or Stripe, the reminders customers get before and after an invoice is due, credit hold, and MSME interest.",
            href: "/settings/payment-collection",
            icon: Banknote,
            permission: "settings.manage",
            module: "receivables",
          },
          {
            // Owner, 30 Oct 2026: the exchange-rate table new foreign-currency documents start at (src/lib/finance/rates.ts).
            key: "currencies",
            label: "Currencies",
            description: "The day's exchange rate for each currency your customers and vendors use — fetched daily, or typed from your bank.",
            href: "/settings/currencies",
            icon: Coins,
            permission: "payments.manage",
            module: ["sales_documents", "purchase_documents"],
          },
          {
            key: "accounts",
            label: "Chart of accounts",
            description: "The ledger accounts every posting lands in.",
            href: "/accounting/accounts",
            icon: Landmark,
            // Not "accounting.manage" — there is no such key. The chart is edited under
            // ledger.manageAccounts, and naming the wrong one hid this from everybody, super
            // admin included, because an unheld key is indistinguishable from a forbidden one.
            permission: "ledger.manageAccounts",
            module: "accounting",
            external: true,
          },
          {
            key: "books",
            label: "Close the books",
            description: "Locking a period so nobody can post into a month that has been reported.",
            href: "/accounting/books",
            icon: BookLock,
            permission: "books.close",
            module: "accounting",
            external: true,
          },
          {
            key: "revenue-close",
            label: "Revenue & Close",
            description: "Whether revenue and prepaids post themselves each night, how revenue spreads, and how large a monthly change must be to need explaining.",
            href: "/settings/revenue-close",
            icon: CalendarCheck,
            permission: "close.manage",
            module: "revenue_close",
          },
          {
            key: "close-checklist",
            label: "Month-end checklist",
            description: "The tasks every month's close is copied from: their order, owners, due days and automatic checks.",
            href: "/settings/close-checklist",
            icon: ListChecks,
            permission: "close.manage",
            module: "revenue_close",
          },
        ],
      },
      {
        key: "hr",
        label: "People",
        items: [
          {
            key: "holidays",
            label: "Holidays & leave",
            description: "The working calendar, and the kinds of leave people can take.",
            href: "/people/holidays",
            icon: CalendarDays,
            permission: "hr.manage",
            module: "hr",
            external: true,
          },
          {
            key: "devices",
            label: "Biometric terminals",
            description: "The attendance machines that report who came in.",
            href: "/people/devices",
            icon: Fingerprint,
            permission: "hr.manage",
            module: "hr",
            external: true,
          },
          {
            key: "attendance-locations",
            label: "Attendance locations",
            description: "Each office's GPS point and radius, and whether clocking in and out there needs the phone to be inside it — with exceptions for the days it can't be.",
            href: "/settings/attendance-locations",
            icon: LocateFixed,
            permission: "hr.manage",
            module: "hr",
          },
          {
            key: "expense-approvals",
            label: "Expense approvals",
            description: "Who approves expense claims: HR, the reporting manager, or the manager and then HR.",
            href: "/settings/expense-approvals",
            icon: Wallet,
            permission: "hr.manage",
            module: "expenses",
          },
          {
            key: "salary-structure",
            label: "Salary structure",
            description: "How a CTC is split into basic, HRA and allowances, and the company's own salary components.",
            href: "/settings/salary-structure",
            icon: IndianRupee,
            permission: "payroll.manage",
            module: "payroll",
          },
          {
            key: "wins",
            label: "Wins, awards & prizes",
            description: "What sales moments celebrate themselves, the fortnight's most-active awards, and the prizes for the top sellers and the most active.",
            href: "/wins/settings",
            icon: Trophy,
            permission: "wins.manage",
            module: "wins",
            external: true,
          },
          {
            key: "tv-screens",
            label: "TV screens",
            description: "The TVs showing the wins board — pair one with its code, choose its branch, take it off.",
            href: "/settings/tv-screens",
            icon: Tv,
            permission: "wins.tv",
            module: "wins",
          },
        ],
      },
      {
        key: "logistics",
        label: "IT assets & logistics",
        items: [
          {
            key: "asset-types",
            label: "Asset types",
            // The workspace's own list of what kinds of asset it keeps (owner, 18 Nov 2026 — src/lib/assets/types.ts).
            description: "The kinds of asset you keep — Laptop, Server, Printer… — renamed, reordered or hidden, and your own added: UPS, CCTV camera, projector.",
            href: "/settings/asset-types",
            icon: Boxes,
            permission: "assets.manage",
            module: "it_assets",
          },
          {
            key: "transporters",
            label: "Transporters",
            // The GSTIN and the e-way bill are India's (owner, 30 Oct 2026) — asked each time it is read,
            // so the browser's menu and the server's agree on the workspace's country.
            get description() {
              return workspacePack().india ? "The couriers you use, with the GSTIN an e-way bill needs." : "The couriers you use.";
            },
            href: "/logistics/transporters",
            icon: Truck,
            // Either opens it, matching the gate on the transporter actions: despatch is done by
            // the asset team and by order processing, and naming only one of them would hide the
            // screen from half the people who use it.
            permission: ["assets.manage", "orders.process"],
            module: "it_assets",
            external: true,
          },
        ],
      },
      {
        key: "visitors",
        label: "Reception",
        items: [
          {
            key: "kiosks",
            label: "Reception tablets",
            description: "The screens a visitor signs in on, and what each one is allowed to do.",
            href: "/visitors/kiosks",
            icon: Boxes,
            permission: "visitors.manage",
            module: "visitors",
            external: true,
          },
          {
            // Reservations (owner, 5 Dec 2026 — src/lib/reservations): the tables, rooms and courts guests reserve, and
            // the public pages they reserve on. Only where the module is installed.
            key: "reservations",
            label: "Tables & reservation pages",
            description: "The tables, rooms and courts guests reserve, and the pages they reserve on: hours, slot length, party sizes, waitlist and deposit.",
            href: "/reservations/setup",
            icon: CalendarDays,
            permission: "reservations.setup",
            module: "reservations",
            external: true,
          },
        ],
      },
      {
        key: "marketing",
        label: "Marketing",
        items: [
          {
            key: "templates",
            label: "Templates & journeys",
            description: "What gets sent, to whom, and what starts it.",
            href: "/marketing/templates",
            icon: Megaphone,
            permission: "marketing.manage",
            module: "marketing",
            external: true,
          },
          {
            key: "suppressions",
            label: "Suppression list",
            description: "Who must not be written to, and why.",
            href: "/marketing/suppressions",
            icon: Star,
            permission: "marketing.manage",
            module: "marketing",
            external: true,
          },
          {
            // Loyalty & offers (Phase 0 C — src/lib/loyalty): only where it is installed.
            key: "loyalty",
            label: "Loyalty & offers",
            description: "Points for every ₹100 of a paid bill, what a point is worth and when it expires, referrals, and the birthday and anniversary offers.",
            href: "/loyalty/settings",
            icon: Gift,
            permission: "loyalty.manage",
            module: "loyalty",
            external: true,
          },
        ],
      },
    ],
  },
  {
    key: "data",
    label: "Data & continuity",
    description: "Getting data in, getting it out, and getting it back.",
    groups: [
      {
        key: "portability",
        label: "Data",
        items: [
          {
            key: "data",
            label: "Import & export",
            description: "Your data in a spreadsheet, and a spreadsheet back into your data.",
            href: "/settings/data",
            icon: FileSpreadsheet,
            permission: "data.",
            permissionPrefix: true,
          },
          {
            // Owner, 25 Oct 2026 plan; built 23 Nov 2026: billing in Deskzo, books in Tally (src/lib/tally).
            key: "tally",
            label: "Tally",
            description: "Keep the books in Tally: each period's invoices, credit notes and receipts go to Tally as files the accountant imports.",
            href: "/settings/tally",
            icon: FileSpreadsheet,
            permission: ["books.close", "data.exportFinance"],
            module: "accounting",
          },
          {
            key: "old-crm",
            label: "Old CRM migration",
            description: "Bring the old CRM's customers, contacts, leads, renewals, tickets and call history across from its export, with a backup first and an undo.",
            href: "/settings/data/old-crm",
            icon: DatabaseZap,
            // A temporary tool that writes across the whole workspace: the super admin's alone (src/lib/legacy-import).
            permission: "settings.manage",
            superAdminOnly: true,
          },
          {
            key: "duplicate-leads",
            label: "Duplicate leads",
            description: "Leads an import brought in again over ones already here — reviewed, and the untouched copies taken away.",
            href: "/settings/data/duplicate-leads",
            icon: CopyMinus,
            // Deleting leads is the super admin's alone (src/lib/leads/duplicates.ts, src/actions/super-admin-delete.ts).
            permission: "settings.manage",
            superAdminOnly: true,
          },
          {
            key: "phone-repair",
            label: "Shortened phone numbers",
            description: "Phones an Excel-saved file turned into 9.20E+11, put back from the original file by old system ID or email.",
            href: "/settings/data/phone-repair",
            icon: PhoneOff,
            // Rewrites contacts across the workspace: the super admin's, as Duplicate leads is (src/lib/leads/phone-repair.ts).
            permission: "settings.manage",
            superAdminOnly: true,
          },
          {
            key: "delete-leads",
            label: "Delete all leads",
            description: "Every lead deleted after a backup, to import them again from a clean file.",
            href: "/settings/data/delete-leads",
            icon: Trash2,
            // Deleting leads is the super admin's alone (src/lib/leads/delete-all.ts, src/actions/super-admin-delete.ts).
            permission: "settings.manage",
            superAdminOnly: true,
          },
          {
            key: "backups",
            label: "Backups",
            description: "A nightly copy of the database and the uploads, and what to do with one.",
            href: "/settings/backups",
            icon: Archive,
            // The page requires backups.manage. Saying settings.manage got it exactly backwards:
            // offered to people it would refuse, hidden from the one person the key exists for.
            permission: "backups.manage",
          },
          {
            key: "maintenance",
            label: "Maintenance mode",
            description: "Take the app down for everybody but admins — now or at a time you choose — with a message.",
            href: "/settings/maintenance",
            icon: Wrench,
            permission: "settings.manage",
          },
        ],
      },
      {
        key: "mine",
        label: "Yours",
        items: [
          {
            key: "my-access",
            label: "What I can do",
            description: "Every permission this account holds, and where each one came from.",
            href: "/settings/my-access",
            icon: KeyRound,
            // Open to everybody: your own access is not an administrator’s to withhold, and until
            // this page existed most of the company had no way to find out what they were allowed
            // to do.
            permission: null,
          },
          {
            key: "profile",
            label: "My profile",
            description: "Your own name, photo, password and two-factor.",
            href: "/profile",
            icon: UserRound,
            permission: null,
            external: true,
          },
          {
            key: "notifications",
            label: "Notification preferences",
            description: "Which of the app's forty-odd notices reach you, and how.",
            href: "/notifications",
            icon: Banknote,
            permission: null,
            module: "notifications",
            external: true,
          },
          {
            // Owner, 18 Oct 2026: the Deskzo app on your own phone — calling first (src/lib/app).
            key: "phone",
            label: "Deskzo app",
            description: "Pair your phone with the Deskzo app: calls with customers log themselves, and Call buttons ring your phone.",
            href: "/settings/phone",
            icon: Smartphone,
            permission: null,
            module: "calls",
            released: deskzoAppReady,
          },
        ],
      },
    ],
  },
];

/** Flattened, for lookups and for the checks. */
export const SETTINGS_ITEMS: SettingsItem[] = SETTINGS.flatMap((s) => s.groups.flatMap((g) => g.items));

/**
 * Whether somebody may open a settings destination.
 *
 * `permissionPrefix` exists for Import & export, which any one of ten `data.*` keys opens — an
 * accountant who may export statements is not an administrator, and gating it on the exact string
 * would hide it from the only person who wants it.
 */
export function mayOpen(item: SettingsItem, permissions: string[]): boolean {
  if (item.permission === null) return true;
  const wanted = Array.isArray(item.permission) ? item.permission : [item.permission];
  return item.permissionPrefix
    ? permissions.some((held) => wanted.some((w) => held.startsWith(w)))
    : wanted.some((w) => permissions.includes(w));
}

function moduleShown(item: SettingsItem, enabledModules: string[]): boolean {
  if (!item.module) return true;
  const wanted: readonly string[] = typeof item.module === "string" ? [item.module] : item.module;
  return wanted.some((key) => enabledModules.includes(key));
}

function countryShown(item: SettingsItem): boolean {
  return !item.countryFeature || featureAvailable(workspaceCountry(), item.countryFeature);
}

/** The catalogue as this person would see it: nothing they cannot open, nothing switched off. */
export function visibleSettings(permissions: string[], enabledModules: string[], viewer: { superAdmin?: boolean } = {}): SettingsSection[] {
  return SETTINGS.map((section) => ({
    ...section,
    groups: section.groups
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (item) => mayOpen(item, permissions) && moduleShown(item, enabledModules) && countryShown(item) && (!item.superAdminOnly || viewer.superAdmin === true) && (!item.released || item.released()),
        ),
      }))
      .filter((group) => group.items.length > 0),
  })).filter((section) => section.groups.length > 0);
}

/**
 * Which entry a path is looking at.
 *
 * Longest match wins, so `/settings/data` does not claim `/settings` — the same prefix problem the
 * main sidebar solves by special-casing `/settings`, solved here by length instead, which does not
 * need a special case for the next route that nests.
 */
export function activeSettingsKey(pathname: string): string | null {
  const matches = SETTINGS_ITEMS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  if (matches.length === 0) return null;
  return matches.reduce((best, i) => (i.href.length > best.href.length ? i : best)).key;
}

/**
 * The same filter, expressed as keys.
 *
 * An entry carries its icon as a React component, and a component is a function — which cannot be
 * sent from a server component to a client one. So the server works out *which* entries a person
 * may see and sends the keys; the sidebar imports this module itself and rebuilds the tree from
 * them. Nothing crosses the boundary but strings.
 */
export function visibleSettingsKeys(permissions: string[], enabledModules: string[], viewer: { superAdmin?: boolean } = {}): string[] {
  return SETTINGS_ITEMS.filter(
    (item) => mayOpen(item, permissions) && moduleShown(item, enabledModules) && countryShown(item) && (!item.superAdminOnly || viewer.superAdmin === true) && (!item.released || item.released()),
  ).map((item) => item.key);
}

/** The catalogue narrowed to a set of keys, with empty groups and sections dropped. */
export function settingsForKeys(keys: string[]): SettingsSection[] {
  const allowed = new Set(keys);
  return SETTINGS.map((section) => ({
    ...section,
    groups: section.groups
      .map((group) => ({ ...group, items: group.items.filter((i) => allowed.has(i.key)) }))
      .filter((group) => group.items.length > 0),
  })).filter((section) => section.groups.length > 0);
}
