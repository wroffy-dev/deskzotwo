/**
 * WhatsApp message templates — what the settings screen and the server share (src/lib/inbox/templates.ts). No server
 * code, so client components may import it.
 *
 * Meta's rules, checked before anything is sent so an admin hears them in plain words rather than as Meta's error:
 * a name in lower case, digits and underscores; a body of at most 1,024 characters with its blanks {{1}}, {{2}}… in
 * order, a sample for each, and neither starting nor ending on a blank; a header and footer of at most 60 characters
 * without blanks; at most 10 buttons, of which at most 2 open a website and 1 calls a number.
 */

import { blanksIn } from "@/lib/inbox/start-shared";

export const TEMPLATE_CATEGORIES = ["MARKETING", "UTILITY"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
export const CATEGORY_WORDS: Record<string, string> = {
  MARKETING: "Marketing — offers, news, invitations",
  UTILITY: "Utility — order updates, reminders, account changes",
  AUTHENTICATION: "Authentication — one-time codes",
};

/** The languages offered first; any code in Meta's form (en, en_US, pt_BR) is taken. */
export const COMMON_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "en_US", label: "English (US)" },
  { code: "en_GB", label: "English (UK)" },
  { code: "hi", label: "Hindi" },
  { code: "mr", label: "Marathi" },
  { code: "gu", label: "Gujarati" },
  { code: "bn", label: "Bengali" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "kn", label: "Kannada" },
  { code: "ml", label: "Malayalam" },
  { code: "pa", label: "Punjabi" },
  { code: "ur", label: "Urdu" },
  { code: "ar", label: "Arabic" },
];

export const TEMPLATE_LIMITS = { name: 512, body: 1024, header: 60, footer: 60, buttons: 10, urlButtons: 2, phoneButtons: 1, buttonText: 25, example: 200, blanks: 10, url: 2000 } as const;

export type TemplateButton = { type: "QUICK_REPLY"; text: string } | { type: "URL"; text: string; url: string } | { type: "PHONE_NUMBER"; text: string; phone: string };

/** What an admin writes. */
export type TemplateDraft = {
  name: string;
  language: string;
  category: TemplateCategory;
  headerText: string | null;
  body: string;
  footer: string | null;
  buttons: TemplateButton[];
  examples: string[];
};

/** A template as the screens show it. */
export type TemplateView = {
  id: string;
  wabaId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  headerFormat: string | null;
  headerText: string | null;
  body: string;
  footer: string | null;
  buttons: TemplateButton[];
  examples: string[];
  rejectedReason: string | null;
  submittedAt: string | null;
  syncedAt: string | null;
};

/** An approved template, for the pickers wherever a template is sent (inbox, start-chat, campaigns, workflows). */
export type ApprovedTemplate = { name: string; language: string; category: string; body: string; headerFormat: string | null; blanks: number };

export const STATUS_WORDS: Record<string, string> = {
  DRAFT: "Draft",
  PENDING: "Waiting for Meta",
  IN_APPEAL: "Appealed",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  PAUSED: "Paused by Meta",
  DISABLED: "Disabled by Meta",
  LIMIT_EXCEEDED: "Over Meta's limit",
  PENDING_DELETION: "Being deleted",
  DELETED: "Deleted",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const hasBlank = (s: string) => /\{\{\s*\d*\s*\}\}/.test(s);

export const isTemplateName = (name: string) => /^[a-z0-9_]{1,512}$/.test(name);
export const isLanguageCode = (code: string) => /^[a-z]{2,3}(_[A-Z]{2})?$/.test(code);

/** Buttons as stored or as Meta lists them, read leniently. */
export function readButtons(raw: unknown): TemplateButton[] {
  const out: TemplateButton[] = [];
  for (const b of Array.isArray(raw) ? raw : []) {
    if (!isObj(b)) continue;
    const type = str(b.type).toUpperCase();
    const text = str(b.text).trim().slice(0, TEMPLATE_LIMITS.buttonText * 2);
    if (!text) continue;
    if (type === "QUICK_REPLY") out.push({ type, text });
    else if (type === "URL") out.push({ type, text, url: str(b.url).trim() });
    else if (type === "PHONE_NUMBER") out.push({ type, text, phone: str(b.phone ?? b.phone_number).trim() });
  }
  return out.slice(0, TEMPLATE_LIMITS.buttons);
}

export const readExamples = (raw: unknown): string[] => (Array.isArray(raw) ? raw.map((x) => str(x).slice(0, TEMPLATE_LIMITS.example)) : []).slice(0, TEMPLATE_LIMITS.blanks);

/** What an admin sends, checked: the draft, or what to fix. */
export function checkDraft(input: unknown): { ok: true; draft: TemplateDraft } | { ok: false; error: string } {
  const r = isObj(input) ? input : {};
  const name = str(r.name).trim().toLowerCase();
  if (!isTemplateName(name)) return { ok: false, error: "Name it in lower case, digits and underscores — like order_update. Meta knows it by this name." };
  const language = str(r.language).trim();
  if (!isLanguageCode(language)) return { ok: false, error: "Choose the template's language." };
  const category = str(r.category).toUpperCase();
  if (!(TEMPLATE_CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: "Choose Marketing or Utility." };

  const headerText = str(r.headerText).trim() || null;
  if (headerText && headerText.length > TEMPLATE_LIMITS.header) return { ok: false, error: `Keep the header to ${TEMPLATE_LIMITS.header} characters.` };
  if (headerText && hasBlank(headerText)) return { ok: false, error: "The header can't have a blank — put it in the message." };
  const footer = str(r.footer).trim() || null;
  if (footer && footer.length > TEMPLATE_LIMITS.footer) return { ok: false, error: `Keep the footer to ${TEMPLATE_LIMITS.footer} characters.` };
  if (footer && hasBlank(footer)) return { ok: false, error: "The footer can't have a blank." };

  const body = str(r.body).trim();
  if (!body) return { ok: false, error: "Write the message." };
  if (body.length > TEMPLATE_LIMITS.body) return { ok: false, error: `Keep the message to ${TEMPLATE_LIMITS.body} characters.` };
  const blanks = blanksIn(body);
  if (blanks > TEMPLATE_LIMITS.blanks) return { ok: false, error: `${TEMPLATE_LIMITS.blanks} blanks at most.` };
  for (let i = 1; i <= blanks; i++) if (!body.includes(`{{${i}}}`)) return { ok: false, error: `The blanks go {{1}}, {{2}}… with none missed — {{${i}}} isn't there.` };
  if (/\{\{[^}]*\}\}/.test(body.replace(/\{\{\d{1,2}\}\}/g, ""))) return { ok: false, error: "Write each blank as {{1}}, {{2}}… — numbers only." };
  if (blanks && (/^\{\{\d{1,2}\}\}/.test(body) || /\{\{\d{1,2}\}\}[.!?]?$/.test(body))) return { ok: false, error: "Meta refuses a message that starts or ends with a blank — put a word before or after it." };

  const rawExamples = Array.isArray(r.examples) ? r.examples : [];
  const examples: string[] = [];
  for (let i = 0; i < blanks; i++) {
    const e = str(rawExamples[i]).trim();
    if (!e) return { ok: false, error: `Give a sample for {{${i + 1}}} — Meta reads the message with it.` };
    if (e.length > TEMPLATE_LIMITS.example) return { ok: false, error: `Keep the sample for {{${i + 1}}} to ${TEMPLATE_LIMITS.example} characters.` };
    examples.push(e);
  }

  const rawButtons = Array.isArray(r.buttons) ? r.buttons : [];
  if (rawButtons.length > TEMPLATE_LIMITS.buttons) return { ok: false, error: `${TEMPLATE_LIMITS.buttons} buttons at most.` };
  const buttons: TemplateButton[] = [];
  for (const b of rawButtons) {
    const o = isObj(b) ? b : {};
    const type = str(o.type).toUpperCase();
    const text = str(o.text).trim();
    if (!text) return { ok: false, error: "Give each button its words." };
    if (text.length > TEMPLATE_LIMITS.buttonText) return { ok: false, error: `"${text}": a button's words are ${TEMPLATE_LIMITS.buttonText} characters at most.` };
    if (type === "QUICK_REPLY") buttons.push({ type, text });
    else if (type === "URL") {
      const url = str(o.url).trim();
      let fine = false;
      try {
        fine = url.length <= TEMPLATE_LIMITS.url && new URL(url).protocol === "https:";
      } catch {
        fine = false;
      }
      if (!fine) return { ok: false, error: `"${text}": give the web address it opens, starting https://.` };
      buttons.push({ type, text, url });
    } else if (type === "PHONE_NUMBER") {
      const phone = str(o.phone).replace(/[\s()-]/g, "");
      if (!/^\+\d{8,15}$/.test(phone)) return { ok: false, error: `"${text}": give the number it calls with its country code, like +919876543210.` };
      buttons.push({ type, text, phone });
    } else return { ok: false, error: "A button replies, opens a website or calls a number." };
  }
  if (buttons.filter((b) => b.type === "URL").length > TEMPLATE_LIMITS.urlButtons) return { ok: false, error: `${TEMPLATE_LIMITS.urlButtons} website buttons at most.` };
  if (buttons.filter((b) => b.type === "PHONE_NUMBER").length > TEMPLATE_LIMITS.phoneButtons) return { ok: false, error: "One call button at most." };
  // Meta wants the replies together and the links together, not mixed in between.
  const kinds = buttons.map((b) => (b.type === "QUICK_REPLY" ? "q" : "c")).join("");
  if (/q+c+q|c+q+c/.test(kinds)) return { ok: false, error: "Keep the reply buttons together, and the website and call buttons together." };

  return { ok: true, draft: { name, language, category: category as TemplateCategory, headerText, body, footer, buttons, examples } };
}

/** The draft in Meta's form, for POST /{waba}/message_templates. */
export function metaComponents(d: TemplateDraft): Record<string, unknown>[] {
  const components: Record<string, unknown>[] = [];
  if (d.headerText) components.push({ type: "HEADER", format: "TEXT", text: d.headerText });
  components.push({ type: "BODY", text: d.body, ...(d.examples.length ? { example: { body_text: [d.examples] } } : {}) });
  if (d.footer) components.push({ type: "FOOTER", text: d.footer });
  if (d.buttons.length) {
    components.push({
      type: "BUTTONS",
      buttons: d.buttons.map((b) =>
        b.type === "URL" ? { type: "URL", text: b.text, url: b.url } : b.type === "PHONE_NUMBER" ? { type: "PHONE_NUMBER", text: b.text, phone_number: b.phone } : { type: "QUICK_REPLY", text: b.text },
      ),
    });
  }
  return components;
}

/** One of Meta's listed templates, in Deskzo's form; null when it has no body (nothing to send or show). */
export function fromMeta(raw: unknown): {
  metaId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  headerFormat: string | null;
  headerText: string | null;
  body: string;
  footer: string | null;
  buttons: TemplateButton[];
  examples: string[];
  rejectedReason: string | null;
} | null {
  if (!isObj(raw)) return null;
  const name = str(raw.name);
  const language = str(raw.language);
  if (!isTemplateName(name) || !language) return null;
  let body = "";
  let headerFormat: string | null = null;
  let headerText: string | null = null;
  let footer: string | null = null;
  let buttons: TemplateButton[] = [];
  let examples: string[] = [];
  for (const c of Array.isArray(raw.components) ? raw.components : []) {
    if (!isObj(c)) continue;
    const type = str(c.type).toUpperCase();
    if (type === "BODY") {
      body = str(c.text);
      const ex = isObj(c.example) && Array.isArray(c.example.body_text) ? c.example.body_text[0] : null;
      examples = readExamples(ex);
    } else if (type === "HEADER") {
      headerFormat = str(c.format).toUpperCase() || "TEXT";
      headerText = headerFormat === "TEXT" ? str(c.text) || null : null;
    } else if (type === "FOOTER") footer = str(c.text) || null;
    else if (type === "BUTTONS") buttons = readButtons(c.buttons);
  }
  if (!body) return null;
  const reason = str(raw.rejected_reason);
  return {
    metaId: str(raw.id),
    name,
    language,
    category: str(raw.category).toUpperCase() || "UTILITY",
    status: str(raw.status).toUpperCase() || "PENDING",
    headerFormat,
    headerText,
    body,
    footer,
    buttons,
    examples,
    rejectedReason: reason && reason !== "NONE" ? reason : null,
  };
}

/** Meta's `message_template_status_update` webhook value, as one change; null for anything else. */
export type TemplateStatusUpdate = { wabaId: string; metaId: string | null; name: string; language: string | null; status: string; reason: string | null };

export function parseTemplateUpdates(body: unknown): TemplateStatusUpdate[] {
  const out: TemplateStatusUpdate[] = [];
  const root = isObj(body) ? body : {};
  if (str(root.object) !== "whatsapp_business_account") return out;
  for (const entry of Array.isArray(root.entry) ? root.entry : []) {
    if (!isObj(entry)) continue;
    const wabaId = str(entry.id);
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      if (!isObj(change) || str(change.field) !== "message_template_status_update" || !isObj(change.value)) continue;
      const v = change.value;
      const name = str(v.message_template_name);
      const status = str(v.event).toUpperCase();
      if (!wabaId || !name || !status) continue;
      const metaId = v.message_template_id === undefined ? "" : String(v.message_template_id);
      const reason = str(v.reason);
      out.push({ wabaId, metaId: metaId || null, name, language: str(v.message_template_language) || null, status, reason: reason && reason !== "NONE" ? reason : null });
    }
  }
  return out;
}
