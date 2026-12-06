import { AiRefusal, aiService, aiTurn, aiUnavailable } from "@/lib/ai/gateway";
import type { ToolCall, ToolSpec, Turn } from "@/lib/copilot/types";
import type { SiteData } from "@/lib/sites/studio/data";
import { applyOps, cleanSection, diffDocs, findSection, newIssues, type DocDiff, type EditOp } from "@/lib/sites/studio/ops";
import { checkSiteDoc, COLOR_KEYS, FONT_KEYS, FONT_LABELS, SECTION_TYPES, isSectionType, sectionDef, sectionTitle, type FieldDef, type Section, type SiteDoc } from "@/lib/sites/studio/schema";

/**
 * Editing a website with Deskzo AI, in the studio editor ("Make this hero more premium", "Rewrite this treatment
 * section in Hindi", "Add a cake pickup FAQ above the footer") — `proposeSiteEdit`.
 *
 *   1. The model is told what it may change — an element (one field of one section), a section, a page, or the whole
 *      site — and is shown that part of the draft, the kinds of section there are, and the names of the business's
 *      products, treatments or menu. No prices, stock, bookings, payments or records: those aren't in the pages at all.
 *   2. It answers with one tool call: a list of edits (src/lib/sites/studio/ops.ts `EditOp`). The edits are checked
 *      here, in code, not trusted to the prompt: only the target may change; only words, links, icons, lists of words,
 *      a section's layout, tone, colours, width and heading font; never pictures, the products or treatments a section
 *      shows, the price switch, what is hidden, or the per-screen settings; sections that take an order, a booking or a
 *      payment are never added or removed; and the result must pass the checks a save does. A proposal with problems
 *      goes back once, with the problems listed. At most three turns, charged as "Website: editing with Deskzo AI".
 *
 * It saves nothing. The editor shows the change before and after, with the sections it touches outlined, and the
 * person applies it (a copy of the draft is kept in History first), rejects it, or undoes it after applying. Publishing
 * is always the person's own step.
 *
 * SITES_AI_STANDIN=1 (never in production) answers with a small stand-in instead of a model, for demos without an AI
 * account: it knows the three instructions above and goes through exactly the same checks. The checks
 * (scripts/check-sites-templates.ts) use a fake model through the real gateway instead.
 */

export const MAX_INSTRUCTION = 600;
const MAX_TURNS = 3;
const MAX_OPS = 24;

/** What an instruction may change. */
export type EditTarget = { kind: "element"; section: string; field: string } | { kind: "section"; section: string } | { kind: "page"; page: string } | { kind: "site" };

export class SiteEditRefusal extends Error {}

export type SiteEditProposal = {
  summary: string;
  notes: string[];
  /** The whole draft as it would be. */
  after: SiteDoc;
  diff: DocDiff;
  /** Sections the change adds, changes or moves — outlined on the canvas. */
  touched: string[];
  // `credits` in thousandths, as the ledger keeps them (src/lib/ai/catalogue.ts `creditsText`).
  usage: { input: number; output: number; turns: number; credits: number };
  /** Made by the demo stand-in (SITES_AI_STANDIN), not by a model. */
  standIn: boolean;
};

// ─── What Deskzo AI may change ─────────────────────────────────────────────────────────────────────────────

/** Sections that take an order, a booking or a payment: their words may change, never whether they are there. */
export const FLOW_SECTIONS: ReadonlySet<string> = new Set(["productDetail", "checkout", "bookingFlow", "pickupOrder", "enquiryForm"]);
/** Kinds of field Deskzo AI may write. Pictures are chosen by people; references point at the business's data. */
const WRITABLE_KINDS: ReadonlySet<string> = new Set(["text", "lines", "action", "select", "toggle", "icon", "list"]);
/**
 * Fields people fill in themselves, with why: whether prices show, and facts a model could make up — a video, where the
 * business is, its social pages, its numbers, its customers' words, its prices (owner, 6 Dec 2026: the basic elements).
 */
const PEOPLE_ONLY: ReadonlyMap<string, string> = new Map([
  ["showPrices", "whether prices show is changed by people only"],
  ["video", "which video plays is chosen by people"],
  ["place", "where the business is comes from people"],
  ["profiles", "the business's social pages are entered by people"],
  ["numbers", "numbers about the business are facts people enter"],
  ["reviews", "testimonials are customers' own words, entered by people"],
  ["bars", "how full a bar is is a fact people enter"],
  ["plans", "prices and what they include are entered by people"],
  // The More group (./more-sections.ts): a countdown's date, a price list's prices, a playlist's videos, where points sit on a picture.
  ["endsAt", "the date and time a countdown ends is set by people"],
  ["entries", "prices are entered by people"],
  ["videos", "which videos play is chosen by people"],
  ["spots", "where each point sits on the picture is set by people"],
]);
/** A section's own style Deskzo AI may set. The per-screen settings (spacing, alignment, heading size) stay as they are. */
export const AI_STYLE_KEYS = ["tone", "bg", "fg", "width", "layout", "headingFont"] as const;

export function aiWritable(def: FieldDef): boolean {
  if (PEOPLE_ONLY.has(def.key) || !WRITABLE_KINDS.has(def.kind)) return false;
  return def.kind !== "list" || def.fields.every((f) => f.kind === "text" || f.kind === "lines" || f.kind === "icon");
}

function why(def: FieldDef): string {
  const own = PEOPLE_ONLY.get(def.key);
  if (own) return own;
  if (def.kind === "image" || (def.kind === "list" && def.fields.some((f) => f.kind === "image"))) return "pictures are chosen by people";
  if (def.kind === "list" && def.fields.some((f) => f.kind === "action" || f.kind === "toggle" || f.kind === "select")) return "its buttons and choices are set by people";
  return "it points at the business's products, treatments or people, which Deskzo AI doesn't change";
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The model's edits, in the shape ops.ts takes, and what was wrong with the ones that weren't. */
export function opsOf(raw: unknown): { ops: EditOp[]; problems: string[] } {
  const ops: EditOp[] = [];
  const problems: string[] = [];
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_OPS) problems.push(`At most ${MAX_OPS} edits in one proposal.`);
  list.slice(0, MAX_OPS).forEach((o, i) => {
    const at = `Edit ${i + 1}`;
    if (!isObj(o)) return void problems.push(`${at} isn't an object.`);
    const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null);
    switch (o.op) {
      case "setProps":
        if (!str("section") || !isObj(o.props)) problems.push(`${at}: setProps needs "section" and "props".`);
        else ops.push({ op: "setProps", section: str("section")!, props: o.props });
        break;
      case "setStyle":
        if (!str("section") || !isObj(o.style)) problems.push(`${at}: setStyle needs "section" and "style".`);
        else ops.push({ op: "setStyle", section: str("section")!, style: o.style });
        break;
      case "addSection":
        if (!str("page") || !str("type")) problems.push(`${at}: addSection needs "page" and "type".`);
        else ops.push({ op: "addSection", page: str("page")!, type: str("type")!, after: o.after === null ? null : (str("after") ?? undefined), props: isObj(o.props) ? o.props : {}, style: isObj(o.style) ? o.style : {} });
        break;
      case "removeSection":
        if (!str("section")) problems.push(`${at}: removeSection needs "section".`);
        else ops.push({ op: "removeSection", section: str("section")! });
        break;
      case "moveSection":
        if (!str("section") || typeof o.to !== "number" || !Number.isInteger(o.to)) problems.push(`${at}: moveSection needs "section" and a whole number "to".`);
        else ops.push({ op: "moveSection", section: str("section")!, to: o.to });
        break;
      case "setTokens":
        if (!isObj(o.tokens)) problems.push(`${at}: setTokens needs "tokens".`);
        else ops.push({ op: "setTokens", tokens: o.tokens as Extract<EditOp, { op: "setTokens" }>["tokens"] });
        break;
      case "setPage": {
        if (!str("page")) problems.push(`${at}: setPage needs "page".`);
        else ops.push({ op: "setPage", page: str("page")!, ...(typeof o.title === "string" ? { title: o.title } : {}), ...(isObj(o.seo) ? { seo: { ...(typeof o.seo.title === "string" ? { title: o.seo.title } : {}), ...(typeof o.seo.description === "string" ? { description: o.seo.description } : {}) } } : {}) });
        break;
      }
      default:
        problems.push(`${at}: "${String(o.op)}" isn't an edit Deskzo AI can make.`);
    }
  });
  return { ops, problems };
}

/** HTML or Markdown-style tags in words: visitors would see them as written, since every word is shown as plain text. */
const MARKUP = /<\/?[a-z][^>]*>|<!--/i;
const hasMarkup = (v: unknown): boolean => (typeof v === "string" ? MARKUP.test(v) : Array.isArray(v) ? v.some(hasMarkup) : isObj(v) ? Object.values(v).some(hasMarkup) : false);

function propsProblem(type: string, props: Record<string, unknown>, onlyField: string | null): string | null {
  const def = sectionDef(type as Section["type"]);
  for (const key of Object.keys(props)) {
    const f = def.fields.find((x) => x.key === key);
    if (!f) return `${def.label} has no field "${key}".`;
    if (!aiWritable(f)) return `"${f.label}" can't be changed by Deskzo AI: ${why(f)}.`;
    if (onlyField !== null && key !== onlyField) return `Only "${def.fields.find((x) => x.key === onlyField)?.label ?? onlyField}" may change.`;
    if (hasMarkup(props[key])) return `"${f.label}" has HTML in it: write plain text only.`;
  }
  return null;
}

function styleProblem(style: Record<string, unknown>): string | null {
  const bad = Object.keys(style).filter((k) => !(AI_STYLE_KEYS as readonly string[]).includes(k));
  return bad.length ? `Deskzo AI sets only ${AI_STYLE_KEYS.join(", ")} of a section's style, not ${bad.join(", ")}. The per-screen settings stay as they are.` : null;
}

/** Whether one edit stays inside the target and the rules above. Null when it does. */
export function scopeProblem(op: EditOp, target: EditTarget, doc: SiteDoc): string | null {
  const inPage = (pageId: string) => target.kind === "site" || (target.kind === "page" && target.page === pageId);
  const sectionTarget = target.kind === "element" || target.kind === "section" ? target.section : null;
  switch (op.op) {
    case "setProps":
    case "setStyle": {
      const at = findSection(doc, op.section);
      if (!at) return `There is no section "${op.section}".`;
      if (sectionTarget ? op.section !== sectionTarget : !inPage(at.page.id)) return `Section "${op.section}" is outside what was chosen to change.`;
      if (op.op === "setStyle") return target.kind === "element" ? "With one element chosen, only its words change, not the section's style." : styleProblem(op.style as Record<string, unknown>);
      return propsProblem(at.section.type, op.props, target.kind === "element" ? target.field.split(".")[0]! : null);
    }
    case "addSection":
      if (sectionTarget) return "Adding a section needs the page or the site as the target.";
      if (!doc.pages.some((p) => p.id === op.page)) return `There is no page "${op.page}".`;
      if (!inPage(op.page)) return "That page is outside what was chosen to change.";
      if (!isSectionType(op.type)) return `There is no kind of section called "${op.type}".`;
      if (FLOW_SECTIONS.has(op.type)) return `${sectionDef(op.type).label} takes orders, bookings or payments: people add it themselves.`;
      return propsProblem(op.type, op.props ?? {}, null) ?? styleProblem((op.style ?? {}) as Record<string, unknown>);
    case "removeSection":
    case "moveSection": {
      if (sectionTarget) return "Removing or moving sections needs the page or the site as the target.";
      const at = findSection(doc, op.section);
      if (!at) return `There is no section "${op.section}".`;
      if (!inPage(at.page.id)) return `Section "${op.section}" is outside what was chosen to change.`;
      if (op.op === "removeSection" && FLOW_SECTIONS.has(at.section.type)) return `${sectionDef(at.section.type).label} takes orders, bookings or payments: people remove it themselves.`;
      return null;
    }
    case "setTokens": {
      if (target.kind !== "site") return "The site's colours and fonts change only with the whole site as the target.";
      const t = op.tokens as Record<string, unknown>;
      if (isObj(t.colors)) {
        for (const [k, v] of Object.entries(t.colors)) {
          if (!(COLOR_KEYS as readonly string[]).includes(k)) return `There is no site colour "${k}".`;
          if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) return `Colour "${k}" must be written #rrggbb.`;
        }
      }
      if (isObj(t.fonts)) for (const [k, v] of Object.entries(t.fonts)) if (!["heading", "body"].includes(k) || !(FONT_KEYS as readonly string[]).includes(String(v))) return `Fonts are heading and body, each one of ${FONT_KEYS.join(", ")}.`;
      return null;
    }
    case "setPage":
      if (!doc.pages.some((p) => p.id === op.page)) return `There is no page "${op.page}".`;
      if (hasMarkup(op.title) || hasMarkup(op.seo)) return "A page's title and description are plain text: no HTML.";
      return target.kind === "site" || (target.kind === "page" && target.page === op.page) ? null : "That page is outside what was chosen to change.";
  }
}

type Evaluated = { ok: true; after: SiteDoc; diff: DocDiff; touched: string[] } | { ok: false; problems: string[] };

/** Applies a proposal's edits to the draft and checks the result. */
export function evaluateProposal(rawOps: unknown, target: EditTarget, before: SiteDoc): Evaluated {
  const { ops, problems } = opsOf(rawOps);
  for (const op of ops) {
    const p = scopeProblem(op, target, before);
    if (p) problems.push(p);
  }
  if (!ops.length && !problems.length) problems.push("The proposal changes nothing.");
  if (problems.length) return { ok: false, problems };

  const applied = applyOps(before, ops);
  if (applied.problems.length) return { ok: false, problems: applied.problems };
  // What the edits touched is cleaned as a save cleans it; everything else is left exactly as it was.
  const changed = new Set<string>([...applied.added, ...ops.flatMap((o) => (o.op === "setProps" || o.op === "setStyle" ? [o.section] : []))]);
  const tokens = ops.some((o) => o.op === "setTokens") ? checkSiteDoc(applied.doc, "draft").value.tokens : applied.doc.tokens;
  const after: SiteDoc = { ...applied.doc, tokens, pages: applied.doc.pages.map((p) => ({ ...p, sections: p.sections.map((s) => (changed.has(s.id) ? cleanSection(s) : s)) })) };

  const out: string[] = newIssues(before, after).map((i) => (i.blockId ? `${i.message} (section ${i.blockId})` : i.message));
  // However the edits were written: nothing hidden or shown, and every screen's own settings as they were.
  for (const page of after.pages)
    for (const s of page.sections) {
      const was = findSection(before, s.id)?.section;
      if (!was) continue;
      if (!!was.hidden !== !!s.hidden || JSON.stringify(was.hideOn ?? []) !== JSON.stringify(s.hideOn ?? [])) out.push(`Section "${s.id}" would be shown or hidden: people do that themselves.`);
      if (JSON.stringify(was.style.tablet ?? null) !== JSON.stringify(s.style.tablet ?? null) || JSON.stringify(was.style.mobile ?? null) !== JSON.stringify(s.style.mobile ?? null)) out.push(`Section "${s.id}" would change its tablet or phone settings.`);
    }
  const diff = diffDocs(before, after);
  if (!diff.sections.length && !diff.tokens.length && !diff.pages.length) out.push("The proposal changes nothing.");
  if (out.length) return { ok: false, problems: out };
  return { ok: true, after, diff, touched: diff.sections.filter((s) => s.kind !== "removed").map((s) => s.sectionId) };
}

// ─── What the model is told ───────────────────────────────────────────────────────────────────────────────

const PROPOSE: ToolSpec = {
  name: "propose_site_changes",
  description: "Hand back the change to the website's draft as a list of edits. Call it once, with every edit.",
  parameters: {
    type: "object",
    properties: {
      summary: { type: "string", description: "One sentence for the person: what the change does, under 160 characters." },
      ops: { type: "array", items: { type: "object" }, description: "The edits, in order, each as the instructions describe." },
      notes: { type: "array", items: { type: "string" }, description: "Up to 3 short notes for the person: things to check before publishing, choices made." },
    },
    required: ["summary", "ops"],
  },
};

function fieldLine(f: FieldDef): string {
  const size = f.kind === "text" || f.kind === "lines" ? ` (up to ${f.max} characters${f.kind === "lines" ? `, ${f.maxItems} paragraphs` : ""})` : "";
  if (f.kind === "list") return `${f.key}: a list of up to ${f.maxItems} ${f.itemLabel.toLowerCase()}s, each {${f.fields.map((g) => `${g.key}${g.kind === "icon" ? ": icon" : ""}`).join(", ")}}`;
  if (f.kind === "select") return `${f.key}: one of ${f.options.map((o) => `"${o.value}"`).join(", ")}`;
  if (f.kind === "action") return `${f.key}: a button {label, href} — href a page of the site ("/menu"), "#section-id", "tel:", "mailto:" or https`;
  return `${f.key}: ${f.kind}${size}`;
}

function catalogue(): string {
  return SECTION_TYPES.map((t) => {
    const d = sectionDef(t);
    const writable = d.fields.filter(aiWritable);
    return `- ${t} — ${d.label}${d.only ? " (product page only)" : ""}${d.single ? " (once a page)" : ""}${FLOW_SECTIONS.has(t) ? " (takes orders, bookings or payments: never add or remove)" : ""}. Layouts: ${d.layouts.map((l) => l.value).join(", ")}. Fields you may write: ${writable.length ? writable.map(fieldLine).join("; ") : "none"}.`;
  }).join("\n");
}

/** A section as the model sees it: its fields, with pictures and references named rather than given. */
function sectionView(s: Section): Record<string, unknown> {
  const def = sectionDef(s.type);
  const props: Record<string, unknown> = {};
  for (const f of def.fields) {
    const v = s.props[f.key];
    props[f.key] = aiWritable(f) ? v : f.kind === "image" ? (v ? "[a picture, chosen by people]" : null) : "[set by people]";
  }
  return { id: s.id, type: s.type, label: def.label, ...(s.hidden ? { hidden: true } : {}), style: Object.fromEntries(Object.entries(s.style).filter(([k]) => (AI_STYLE_KEYS as readonly string[]).includes(k))), props };
}

function targetWords(target: EditTarget, doc: SiteDoc): string {
  if (target.kind === "site") return "The whole site: any page, section, the site's colours and fonts (setTokens) and pages' titles and descriptions.";
  if (target.kind === "page") {
    const page = doc.pages.find((p) => p.id === target.page);
    return `The page "${page?.title}" (id ${target.page}): its sections (setProps, setStyle, addSection, removeSection, moveSection) and its own title and description (setPage).`;
  }
  const at = findSection(doc, target.section);
  const label = at ? `${sectionDef(at.section.type).label} "${sectionTitle(at.section)}"` : target.section;
  if (target.kind === "section") return `Only the section ${label} (id ${target.section}) on the page "${at?.page.title}": setProps and setStyle on it, nothing else.`;
  return `Only the field "${target.field.split(".")[0]}" of the section ${label} (id ${target.section}): one setProps on it with that one key, nothing else.`;
}

function systemPrompt(doc: SiteDoc, data: SiteData, target: EditTarget): string {
  const pages = target.kind === "site" ? doc.pages : doc.pages.filter((p) => p.id === (target.kind === "page" ? target.page : findSection(doc, target.section)?.page.id));
  const draft = { name: doc.name, kind: doc.vertical, tokens: target.kind === "site" ? doc.tokens : undefined, pages: pages.map((p) => ({ id: p.id, title: p.title, address: `/${p.slug === "home" ? "" : p.slug}`, seo: p.seo, sections: p.sections.map(sectionView) })), otherPages: doc.pages.filter((p) => !pages.includes(p)).map((p) => ({ id: p.id, title: p.title, address: `/${p.slug === "home" ? "" : p.slug}` })) };
  const business = {
    collections: data.collections.map((c) => c.name),
    products: data.products.map((p) => ({ name: p.name, tagline: p.tagline, noticeHours: p.noticeHours || undefined })),
    treatments: data.services.map((s) => ({ name: s.name, minutes: s.durationMin })),
    people: data.people.map((p) => ({ name: p.name, role: p.role })),
    hours: data.hours,
    pickup: data.pickup,
    booking: data.booking,
    address: [...data.business.address, data.business.area, data.business.city].filter(Boolean).join(", "),
  };
  return `You edit a small business's website draft in Deskzo Sites' editor. You change the draft only by calling propose_site_changes once, with a list of edits. The person sees your change before and after and decides whether to apply it; nothing is published by you.

What you may change: ${targetWords(target, doc)}

Edits (each an object with "op"):
- {"op":"setProps","section":id,"props":{field: value, …}} — replaces those fields of a section; leave the others out.
- {"op":"setStyle","section":id,"style":{…}} — only ${AI_STYLE_KEYS.join(", ")}. tone: "base"|"surface"|"accent"|"inverse". width: "narrow"|"normal"|"wide"|"full". layout: one of the section's layouts. headingFont: one of ${FONT_KEYS.join(", ")}. bg, fg: "#rrggbb".
- {"op":"addSection","page":pageId,"type":type,"after":sectionId|null,"props":{…},"style":{…}} — after null puts it first; leave "after" out to put it last (just above the footer).
- {"op":"removeSection","section":id}, {"op":"moveSection","section":id,"to":index from 0}
- {"op":"setTokens","tokens":{"colors":{${COLOR_KEYS.join(", ")}},"fonts":{"heading","body"},"radius":"none"|"soft"|"round","buttons":"solid"|"outline"|"pill","scale":"s"|"m"|"l","eyebrowCase":"upper"|"normal"}} — whole site only.
- {"op":"setPage","page":pageId,"title":…,"seo":{"title","description"}}

Rules:
- Change only what the instruction asks, inside what you may change. Leave every other section exactly as it is.
- Never change prices, stock, bookings or payments: they are the business's data, not the pages', and you can't reach them. Fields shown as "[set by people]" (pictures, the products or treatments a section shows, whether prices show) stay as they are: leave them out.
- Don't invent facts: no reviews, ratings, awards, certifications, numbers of customers, years in business, or offers. Use only what the draft and the business details below say.
- Write in the site's language unless asked for another. Keep within each field's length. Plain text: no HTML or Markdown.
- Text on a coloured background must stay readable: if you set bg or fg, keep strong contrast.

Kinds of section:
${catalogue()}

The draft (what you may see of it):
${JSON.stringify(draft)}

The business (sample details while the site is a demo):
${JSON.stringify(business)}`;
}

function proposalOf(call: ToolCall | undefined): { summary: string; notes: string[]; ops: unknown } | null {
  if (!call || !isObj(call.input)) return null;
  const input = call.input;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  return { summary: text(input.summary, 200) || "A change to the draft.", notes: Array.isArray(input.notes) ? input.notes.map((n) => text(n, 200)).filter(Boolean).slice(0, 3) : [], ops: input.ops };
}

// ─── Running it ────────────────────────────────────────────────────────────────────────────────────────────

/** The demo stand-in is on: SITES_AI_STANDIN=1, and never in production. */
export function standInOn(): boolean {
  return process.env.SITES_AI_STANDIN === "1" && process.env.NODE_ENV !== "production";
}

/** Whether editing with Deskzo AI can run for this person now, in words — null when it can. */
export function siteEditUnavailable(userId: string): Promise<string | null> {
  return standInOn() ? Promise.resolve(null) : aiUnavailable(userId, "sites.edit");
}

/** Where an instruction is sent, in words shown before anybody types one. */
export async function siteEditProvider(): Promise<string> {
  if (standInOn()) return "the demo stand-in on this computer (SITES_AI_STANDIN): nothing is sent anywhere";
  const service = await aiService("sites.edit");
  if (!service) return "Deskzo AI";
  return `Deskzo AI (${service.model}, processed in ${service.residency}${service.noTraining ? ", never used for training" : ""})`;
}

function checkTarget(target: EditTarget, doc: SiteDoc): string | null {
  if (target.kind === "site") return null;
  if (target.kind === "page") return doc.pages.some((p) => p.id === target.page) ? null : "That page isn't in the draft any more.";
  const at = findSection(doc, target.section);
  if (!at) return "That section isn't in the draft any more.";
  if (target.kind === "element") {
    const f = sectionDef(at.section.type).fields.find((x) => x.key === target.field.split(".")[0]);
    if (!f) return "That element isn't in the section any more.";
    if (!aiWritable(f)) return `Deskzo AI can't change "${f.label}": ${why(f)}. Choose the section instead.`;
  }
  return null;
}

export async function proposeSiteEdit(input: { userId: string; instruction: string; target: EditTarget; doc: SiteDoc; data: SiteData }): Promise<SiteEditProposal> {
  const instruction = input.instruction.trim();
  if (instruction.length < 4) throw new SiteEditRefusal("Say what to change — for example, “Make this hero more premium”.");
  if (instruction.length > MAX_INSTRUCTION) throw new SiteEditRefusal(`Keep the instruction under ${MAX_INSTRUCTION} characters.`);
  const bad = checkTarget(input.target, input.doc);
  if (bad) throw new SiteEditRefusal(bad);
  const usage = { input: 0, output: 0, turns: 0, credits: 0 };

  if (standInOn()) {
    const made = standInProposal(instruction, input.target, input.doc, input.data);
    if ("refusal" in made) throw new SiteEditRefusal(made.refusal);
    const checked = evaluateProposal(made.ops, input.target, input.doc);
    if (!checked.ok) throw new SiteEditRefusal(`The stand-in's change didn't pass the checks: ${checked.problems.join(" ")}`);
    return { summary: made.summary, notes: made.notes, after: checked.after, diff: checked.diff, touched: checked.touched, usage, standIn: true };
  }

  const system = systemPrompt(input.doc, input.data, input.target);
  const history: Turn[] = [{ role: "user", text: instruction }];
  let repaired = false;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    let outcome;
    try {
      outcome = await aiTurn({ userId: input.userId, feature: "sites.edit", system, history, tools: [PROPOSE] });
    } catch (err) {
      if (err instanceof AiRefusal) throw new SiteEditRefusal(err.message);
      throw err;
    }
    usage.input += outcome.usage.input;
    usage.output += outcome.usage.output;
    usage.turns += 1;
    usage.credits += outcome.charge.credits;
    if (outcome.stop === "refused") throw new SiteEditRefusal("The AI declined to make that change. Try saying it differently.");

    const call = outcome.toolCalls.find((c) => c.name === PROPOSE.name);
    history.push({ role: "assistant", text: outcome.text, toolCalls: outcome.toolCalls, ...(outcome.native ? { native: { provider: outcome.family, model: outcome.model, content: outcome.native, masked: outcome.masked } } : {}) });
    const proposal = proposalOf(call);
    if (!proposal) {
      if (outcome.toolCalls.length) history.push({ role: "tool", results: outcome.toolCalls.map((c) => ({ id: c.id, name: c.name, output: `Only ${PROPOSE.name} is available.`, isError: true })) });
      else history.push({ role: "user", text: `Call ${PROPOSE.name} with the edits now.` });
      continue;
    }
    const checked = evaluateProposal(proposal.ops, input.target, input.doc);
    if (checked.ok) return { summary: proposal.summary, notes: proposal.notes, after: checked.after, diff: checked.diff, touched: checked.touched, usage, standIn: false };
    if (repaired) throw new SiteEditRefusal(`Deskzo AI's change didn't pass the checks: ${checked.problems.slice(0, 3).join(" ")} Try a smaller or clearer instruction.`);
    repaired = true;
    const fix = `The edits have these problems. Fix them and call ${PROPOSE.name} again with every edit:\n- ${checked.problems.slice(0, 15).join("\n- ")}`;
    history.push({ role: "tool", results: outcome.toolCalls.map((c) => ({ id: c.id, name: c.name, isError: true, output: c.id === call!.id ? fix : "Ignored: one call with every edit is enough." })) });
  }
  throw new SiteEditRefusal("Deskzo AI didn't come back with a change the editor can show. Try saying it differently, or more simply.");
}

// ─── The demo stand-in ─────────────────────────────────────────────────────────────────────────────────────

/** Hindi for the sample sites' words the demo translates. A real model translates anything; this knows these. */
const HINDI: Record<string, string> = {
  Treatments: "इलाज",
  "Care for every age": "हर उम्र के लिए देखभाल",
  "From a child's first check-up to braces and root canals, in one clinic with the same dentists each visit.": "बच्चे के पहले चेक-अप से लेकर ब्रेसेस और रूट कैनाल तक — एक ही क्लिनिक में, हर बार उन्हीं डेंटिस्ट के साथ।",
  "Check-ups and cleaning": "चेक-अप और सफ़ाई",
  "A full check and a gentle clean, every six months.": "हर छह महीने में पूरी जाँच और हल्की सफ़ाई।",
  "Fillings and root canals": "फ़िलिंग और रूट कैनाल",
  "Tooth-coloured fillings, and root canals done in as few sittings as possible.": "दाँत के रंग की फ़िलिंग, और जितनी कम बैठकों में हो सके उतने में रूट कैनाल।",
  "Braces and clear aligners": "ब्रेसेस और क्लियर अलाइनर",
  "Planned with you, with the cost and time set out at the start.": "आपके साथ मिलकर तय किया गया इलाज — ख़र्च और समय शुरुआत में ही बताया जाता है।",
  Whitening: "दाँतों की व्हाइटनिंग",
  "In-clinic whitening, after a check that it suits your teeth.": "क्लिनिक में व्हाइटनिंग, यह जाँचने के बाद कि यह आपके दाँतों के लिए ठीक है।",
  "Children's dentistry": "बच्चों के दाँतों का इलाज",
  "Short, friendly visits that build good habits.": "छोटी, दोस्ताना मुलाक़ातें, जिनसे अच्छी आदतें बनती हैं।",
  "Tooth pain, today": "दाँत में दर्द? आज ही",
  "Call us and we'll find you a time the same day we're open.": "हमें फ़ोन करें — क्लिनिक खुला होने पर हम उसी दिन आपके लिए समय निकालेंगे।",
  "Treatments and starting prices": "इलाज और शुरुआती क़ीमतें",
  "What each visit involves, how long it usually takes, and the price it starts at. Your dentist gives you a written estimate before any treatment.":
    "हर विज़िट में क्या होता है, आम तौर पर कितना समय लगता है, और उसकी शुरुआती क़ीमत क्या है। किसी भी इलाज से पहले आपके डेंटिस्ट आपको लिखित अनुमान देते हैं।",
  "Book an appointment": "अपॉइंटमेंट बुक करें",
  "Call the clinic": "क्लिनिक को फ़ोन करें",
  "Your dentists": "आपके डेंटिस्ट",
  "The same faces, every visit": "हर बार वही जाने-पहचाने चेहरे",
  "Common questions": "आम सवाल",
};

type StandIn = { summary: string; ops: unknown[]; notes: string[] } | { refusal: string };

const SERIFS = ["cormorant", "fraunces", "georgia"] as const;

function hoursText(h: number): string {
  return h % 24 === 0 && h >= 48 ? `${h / 24} days` : `${h} hours`;
}

/** The stand-in's answer to the three demo instructions, as edits the checks then take or refuse like a model's. */
export function standInProposal(instruction: string, target: EditTarget, doc: SiteDoc, data: SiteData): StandIn {
  const words = instruction.toLowerCase();
  const pageId = target.kind === "page" ? target.page : target.kind === "site" ? (doc.pages.find((p) => p.slug === "home")?.id ?? doc.pages[0]!.id) : findSection(doc, target.section)?.page.id;
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]!;
  const chosen = target.kind === "section" || target.kind === "element" ? findSection(doc, target.section)?.section : undefined;

  // "Rewrite this treatment section in Hindi"
  if (/hindi|हिंदी|हिन्दी/.test(words)) {
    const section = chosen ?? page.sections.find((s) => s.type === "services" || /treatment/i.test(sectionTitle(s))) ?? page.sections[0];
    if (!section) return { refusal: "This page has no sections to translate." };
    const def = sectionDef(section.type);
    let missed = 0;
    const tr = (v: string) => {
      if (!v.trim()) return v;
      const h = HINDI[v.trim()];
      if (!h) missed += 1;
      return h ?? v;
    };
    const only = target.kind === "element" ? target.field.split(".")[0] : null;
    const props: Record<string, unknown> = {};
    for (const f of def.fields) {
      if ((only && f.key !== only) || !aiWritable(f)) continue;
      const v = section.props[f.key];
      if (f.kind === "text" && typeof v === "string" && v.trim()) props[f.key] = tr(v);
      else if (f.kind === "lines" && Array.isArray(v)) props[f.key] = v.map((x) => (typeof x === "string" ? tr(x) : x));
      else if (f.kind === "action" && isObj(v) && typeof v.label === "string" && v.label.trim()) props[f.key] = { ...v, label: tr(v.label) };
      else if (f.kind === "list" && Array.isArray(v))
        props[f.key] = v.map((item) => {
          if (!isObj(item)) return item;
          const o: Record<string, unknown> = { ...item };
          for (const g of f.fields) if (g.kind === "text" && g.key !== "href" && typeof o[g.key] === "string") o[g.key] = tr(o[g.key] as string);
          return o;
        });
    }
    const tried = Object.keys(props).length;
    if (tried && missed && JSON.stringify(props) === JSON.stringify(Object.fromEntries(Object.keys(props).map((k) => [k, section.props[k]]))))
      return { refusal: "None of this section's words are in the demo stand-in's phrase list (it knows the dental sample's treatments). A connected AI model translates anything." };
    const notes = [
      ...(missed ? [`${missed} line${missed === 1 ? " wasn't" : "s weren't"} in the demo stand-in's phrase list and stay${missed === 1 ? "s" : ""} in English. A connected AI model translates everything.`] : []),
      ...(section.type === "services" ? ["Treatment names and prices come from your business data and stay as they are."] : []),
      "Ask a Hindi-speaking colleague to read it before you publish.",
    ];
    return { summary: `${def.label} “${sectionTitle(section)}” rewritten in Hindi.`, ops: Object.keys(props).length ? [{ op: "setProps", section: section.id, props }] : [], notes };
  }

  // "Make this hero more premium"
  if (/premium|luxur|elegant|upscale|refined|classy/.test(words)) {
    if (target.kind === "element") return { refusal: "Restyling changes a whole section. Choose “This section” as what to change, then ask again." };
    const section = chosen ?? page.sections.find((s) => s.type === "hero") ?? page.sections[0];
    if (!section) return { refusal: "This page has no sections to restyle." };
    const def = sectionDef(section.type);
    const nowFont = section.style.headingFont ?? doc.tokens.fonts.heading;
    const font = SERIFS.find((f) => f !== nowFont) ?? "cormorant";
    const nowLayout = section.style.layout ?? def.layouts[0]!.value;
    const preferred = section.type === "hero" ? ["framed", "fullbleed", "split", "minimal"] : [];
    const layout = preferred.find((l) => l !== nowLayout && def.layouts.some((x) => x.value === l));
    const style: Record<string, unknown> = { tone: "inverse", headingFont: font, ...(layout ? { layout } : {}) };
    const layoutLabel = layout ? def.layouts.find((l) => l.value === layout)!.label : null;
    return {
      summary: `A darker, quieter ${def.label.toLowerCase()} with a ${FONT_LABELS[font].replace(/ (.*)$/, "")} heading${layoutLabel ? `, in the “${layoutLabel}” layout` : ""}.`,
      ops: [{ op: "setStyle", section: section.id, style }],
      notes: ["Words and pictures stay as they are.", "Tablet and phone keep their own spacing and sizes."],
    };
  }

  // "Add a cake pickup FAQ above the footer"
  if (/\bfaqs?\b|questions/.test(words)) {
    if (target.kind === "element" || target.kind === "section") return { refusal: "Adding a section needs the page as what to change. Choose “This page”, then ask again." };
    // Pickup answers only for a business that takes orders to collect (its bakes need notice).
    const pickup = /pick ?-?up|collect|cake|order/.test(words) && data.products.some((p) => p.noticeHours > 0);
    const items: { q: string; a: string }[] = [];
    const address = [...data.business.address, data.business.area, data.business.city].filter(Boolean).join(", ");
    if (pickup) {
      const needing = data.products.filter((p) => p.noticeHours >= 12);
      if (needing.length) {
        const most = Math.max(...needing.map((p) => p.noticeHours));
        const least = Math.min(...needing.map((p) => p.noticeHours));
        const longest = needing.filter((p) => p.noticeHours === most).map((p) => p.name);
        items.push({
          q: "How much notice do cakes need?",
          a:
            least === most
              ? `Order cakes at least ${hoursText(most)} before you collect them.`
              : `Between ${hoursText(least)} and ${hoursText(most)}, depending on the cake. ${longest.slice(0, 2).join(" and ")} need${longest.length === 1 ? "s" : ""} the most: ${hoursText(most)}.`,
        });
      }
      const p = data.pickup;
      items.push({
        q: "When can I collect my order?",
        a: `Choose a pickup time when you order. ${p.slotMinutes === 60 ? "Times are on the hour" : `Times are every ${p.slotMinutes} minutes`} while we're open, from ${hoursText(p.leadHours)} after you order and up to ${p.daysAhead} days ahead.`,
      });
    }
    if (address) items.push({ q: pickup ? "Where do I collect it?" : "Where are you?", a: `${pickup ? "At the counter: " : ""}${address}.${data.business.parking ? ` ${data.business.parking}` : ""}`.trim() });
    if (data.business.phone) items.push({ q: "Can I ask about my order?", a: `Yes — call us on ${data.business.phone}${data.business.whatsapp ? " or message us on WhatsApp" : ""}.` });
    if (!items.length) return { refusal: "The business details have nothing yet to answer questions with. Fill them in under Website › Catalogue first." };
    const last = page.sections[page.sections.length - 1]?.id;
    return {
      summary: `${pickup ? "A pickup questions section" : "A questions section"} added at the end of ${page.title}, just above the footer.`,
      ops: [{ op: "addSection", page: page.id, type: "faq", ...(last ? { after: last } : {}), props: { eyebrow: pickup ? "Before you order" : "", heading: pickup ? "Pickup questions" : "Questions and answers", intro: "", items: items.slice(0, 6) } }],
      notes: ["The answers come from your business details: the pickup settings and each cake's notice. Check them before you publish."],
    };
  }

  return { refusal: "This demo stand-in knows three instructions: “Make this hero more premium”, “Rewrite this section in Hindi” and “Add a cake pickup FAQ above the footer”. Connect Deskzo AI in the console for anything else." };
}
