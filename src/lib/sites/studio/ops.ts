import type { CmsIssue } from "@/lib/cms/types";
import {
  checkSiteDoc,
  cleanProps,
  cleanStyle,
  freshSection,
  isSectionType,
  newId,
  sectionDef,
  sectionTitle,
  type DocPage,
  type Section,
  type SectionStyle,
  type SiteDoc,
  type Tokens,
} from "@/lib/sites/studio/schema";

/**
 * Changes to a version-2 site, as small named operations, and what a change did (`diffDocs`). The editor's buttons and
 * Deskzo AI's proposals are both turned into these, so an AI edit is the same kind of thing as a click: checked the
 * same way, undone the same way.
 *
 * Pure. Every function returns a new site and leaves the one it was given alone.
 */

export type EditOp =
  | { op: "setProps"; section: string; props: Record<string, unknown> }
  | { op: "setStyle"; section: string; style: Partial<SectionStyle> }
  | { op: "addSection"; page: string; type: string; after?: string | null; props?: Record<string, unknown>; style?: Partial<SectionStyle> }
  | { op: "removeSection"; section: string }
  | { op: "moveSection"; section: string; to: number }
  | { op: "setTokens"; tokens: { colors?: Partial<Tokens["colors"]>; fonts?: Partial<Tokens["fonts"]> } & Partial<Omit<Tokens, "colors" | "fonts">> }
  | { op: "setPage"; page: string; title?: string; seo?: { title?: string; description?: string } };

export function findSection(doc: SiteDoc, id: string): { page: DocPage; index: number; section: Section } | null {
  for (const page of doc.pages) {
    const index = page.sections.findIndex((s) => s.id === id);
    if (index >= 0) return { page, index, section: page.sections[index]! };
  }
  return null;
}

function mapSections(doc: SiteDoc, pageId: string, fn: (sections: Section[]) => Section[]): SiteDoc {
  return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? { ...p, sections: fn(p.sections) } : p)) };
}

export function updateSection(doc: SiteDoc, id: string, fn: (s: Section) => Section): SiteDoc {
  const at = findSection(doc, id);
  if (!at) return doc;
  return mapSections(doc, at.page.id, (list) => list.map((s) => (s.id === id ? fn(s) : s)));
}

export function moveSection(doc: SiteDoc, id: string, to: number): SiteDoc {
  const at = findSection(doc, id);
  if (!at) return doc;
  const target = Math.max(0, Math.min(at.page.sections.length - 1, to));
  if (target === at.index) return doc;
  return mapSections(doc, at.page.id, (list) => {
    const next = [...list];
    const [s] = next.splice(at.index, 1);
    next.splice(target, 0, s!);
    return next;
  });
}

export function insertSection(doc: SiteDoc, pageId: string, section: Section, after: string | null | undefined): SiteDoc {
  return mapSections(doc, pageId, (list) => {
    const i = after ? list.findIndex((s) => s.id === after) : -1;
    if (after === null) return [section, ...list];
    if (i < 0) return [...list, section];
    return [...list.slice(0, i + 1), section, ...list.slice(i + 1)];
  });
}

export function duplicateSection(doc: SiteDoc, id: string): { doc: SiteDoc; id: string } {
  const at = findSection(doc, id);
  if (!at) return { doc, id };
  const copy: Section = { ...structuredClone(at.section), id: newId() };
  return { doc: insertSection(doc, at.page.id, copy, id), id: copy.id };
}

export function removeSection(doc: SiteDoc, id: string): SiteDoc {
  const at = findSection(doc, id);
  if (!at) return doc;
  return mapSections(doc, at.page.id, (list) => list.filter((s) => s.id !== id));
}

/** Sets one field by its path inside a section's content ("heading", "items[2].title"). */
export function setField(doc: SiteDoc, sectionId: string, path: string, value: unknown): SiteDoc {
  return updateSection(doc, sectionId, (s) => ({ ...s, props: setAt(s.props, parsePath(path), value) as Record<string, unknown> }));
}

export function parsePath(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const part of path.split(".")) {
    const m = part.match(/^([^[\]]+)((?:\[\d+\])*)$/);
    if (!m) return out;
    out.push(m[1]!);
    for (const idx of m[2]!.matchAll(/\[(\d+)\]/g)) out.push(Number(idx[1]));
  }
  return out;
}

export function getAt(obj: unknown, keys: (string | number)[]): unknown {
  let cur = obj;
  for (const k of keys) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

function setAt(obj: unknown, keys: (string | number)[], value: unknown): unknown {
  if (!keys.length) return value;
  const [k, ...rest] = keys;
  if (typeof k === "number") {
    const arr = Array.isArray(obj) ? [...obj] : [];
    arr[k] = setAt(arr[k], rest, value);
    return arr;
  }
  const base = obj && typeof obj === "object" && !Array.isArray(obj) ? (obj as Record<string, unknown>) : {};
  return { ...base, [k!]: setAt(base[k!], rest, value) };
}

/** Applies operations in order. An operation naming something that isn't there is reported, not guessed at. */
export function applyOps(doc: SiteDoc, ops: EditOp[]): { doc: SiteDoc; problems: string[]; added: string[] } {
  let next = doc;
  const problems: string[] = [];
  const added: string[] = [];
  for (const op of ops) {
    switch (op.op) {
      case "setProps": {
        const at = findSection(next, op.section);
        if (!at) problems.push(`No section ${op.section}.`);
        else next = updateSection(next, op.section, (s) => ({ ...s, props: { ...s.props, ...op.props } }));
        break;
      }
      case "setStyle": {
        const at = findSection(next, op.section);
        if (!at) problems.push(`No section ${op.section}.`);
        // The per-screen settings stay as they were: what a phone shows is set in the editor, not by a restyle.
        else next = updateSection(next, op.section, (s) => ({ ...s, style: { ...s.style, ...op.style, ...(s.style.tablet ? { tablet: s.style.tablet } : {}), ...(s.style.mobile ? { mobile: s.style.mobile } : {}) } }));
        break;
      }
      case "addSection": {
        const page = next.pages.find((p) => p.id === op.page);
        if (!page) problems.push(`No page ${op.page}.`);
        else if (!isSectionType(op.type)) problems.push(`No kind of section called ${op.type}.`);
        else {
          const fresh = freshSection(op.type);
          const section: Section = { ...fresh, props: { ...fresh.props, ...(op.props ?? {}) }, style: { ...(op.style ?? {}) } };
          next = insertSection(next, page.id, section, op.after);
          added.push(section.id);
        }
        break;
      }
      case "removeSection":
        if (!findSection(next, op.section)) problems.push(`No section ${op.section}.`);
        else next = removeSection(next, op.section);
        break;
      case "moveSection":
        if (!findSection(next, op.section)) problems.push(`No section ${op.section}.`);
        else next = moveSection(next, op.section, op.to);
        break;
      case "setTokens":
        next = {
          ...next,
          tokens: {
            ...next.tokens,
            ...op.tokens,
            colors: { ...next.tokens.colors, ...(op.tokens.colors ?? {}) },
            fonts: { ...next.tokens.fonts, ...(op.tokens.fonts ?? {}) },
          },
        };
        break;
      case "setPage": {
        const page = next.pages.find((p) => p.id === op.page);
        if (!page) problems.push(`No page ${op.page}.`);
        else next = { ...next, pages: next.pages.map((p) => (p.id === op.page ? { ...p, ...(op.title !== undefined ? { title: op.title } : {}), seo: { ...p.seo, ...(op.seo ?? {}) } } : p)) };
        break;
      }
    }
  }
  return { doc: next, problems, added };
}

// ─── What changed ──────────────────────────────────────────────────────────────────────────────────────────

export type FieldChange = { path: string; before: unknown; after: unknown };
export type SectionChange = {
  pageId: string;
  pageTitle: string;
  sectionId: string;
  label: string;
  kind: "added" | "removed" | "changed" | "moved";
  fields: FieldChange[];
  style: FieldChange[];
};
export type DocDiff = {
  sections: SectionChange[];
  tokens: FieldChange[];
  pages: { pageId: string; pageTitle: string; fields: FieldChange[] }[];
  /** Sections left exactly as they were. */
  untouched: number;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function changesIn(before: unknown, after: unknown, path: string, out: FieldChange[]): void {
  if (same(before, after)) return;
  const isPlain = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (isPlain(before) && isPlain(after)) {
    const keys = new Set([...Object.keys(before as object), ...Object.keys(after as object)]);
    for (const k of keys) changesIn((before as Record<string, unknown>)[k], (after as Record<string, unknown>)[k], path ? `${path}.${k}` : k, out);
    return;
  }
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length && before.every((x) => isPlain(x))) {
    before.forEach((b, i) => changesIn(b, after[i], `${path}[${i}]`, out));
    return;
  }
  out.push({ path, before, after });
}

/**
 * The positions of the longest run that kept its order (a longest increasing subsequence of `order`): moving one section
 * down three places marks that one as moved, not the three it passed.
 */
function longestKept(order: number[]): number[] {
  const tails: number[] = [];
  const prev: number[] = new Array(order.length).fill(-1);
  for (let i = 0; i < order.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (order[tails[mid]!]! < order[i]!) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const out: number[] = [];
  for (let k = tails[tails.length - 1] ?? -1; k >= 0; k = prev[k]!) out.unshift(k);
  return out;
}

/** Every difference between two versions of a site: section by section, then the tokens and the pages' own settings. */
export function diffDocs(before: SiteDoc, after: SiteDoc): DocDiff {
  const sections: SectionChange[] = [];
  let untouched = 0;
  const beforeIds = new Map<string, { page: DocPage; index: number; section: Section }>();
  for (const page of before.pages) page.sections.forEach((section, index) => beforeIds.set(section.id, { page, index, section }));
  const seen = new Set<string>();
  for (const page of after.pages) {
    // Moved: a different place among the sections this page had before and still has.
    const common = page.sections.filter((s) => beforeIds.get(s.id)?.page.id === page.id).map((s) => s.id);
    const beforeOrder = (before.pages.find((p) => p.id === page.id)?.sections ?? []).map((s) => s.id).filter((id) => common.includes(id));
    const stayed = longestKept(common.map((id) => beforeOrder.indexOf(id))).map((i) => common[i]!);
    page.sections.forEach((section) => {
      seen.add(section.id);
      const was = beforeIds.get(section.id);
      const label = sectionTitle(section);
      if (!was) {
        sections.push({ pageId: page.id, pageTitle: page.title, sectionId: section.id, label, kind: "added", fields: [], style: [] });
        return;
      }
      const fields: FieldChange[] = [];
      changesIn(was.section.props, section.props, "", fields);
      const style: FieldChange[] = [];
      changesIn({ ...was.section.style, hidden: !!was.section.hidden, hideOn: was.section.hideOn ?? [] }, { ...section.style, hidden: !!section.hidden, hideOn: section.hideOn ?? [] }, "", style);
      const movedOnPage = was.page.id === page.id && !stayed.includes(section.id);
      if (fields.length || style.length) sections.push({ pageId: page.id, pageTitle: page.title, sectionId: section.id, label, kind: "changed", fields, style });
      else if (movedOnPage || was.page.id !== page.id) sections.push({ pageId: page.id, pageTitle: page.title, sectionId: section.id, label, kind: "moved", fields: [], style: [] });
      else untouched += 1;
    });
  }
  for (const [id, was] of beforeIds) if (!seen.has(id)) sections.push({ pageId: was.page.id, pageTitle: was.page.title, sectionId: id, label: sectionTitle(was.section), kind: "removed", fields: [], style: [] });
  const tokens: FieldChange[] = [];
  changesIn(before.tokens, after.tokens, "", tokens);
  changesIn(before.chrome, after.chrome, "chrome", tokens);
  if (before.name !== after.name) tokens.push({ path: "name", before: before.name, after: after.name });
  const pages: DocDiff["pages"] = [];
  for (const page of after.pages) {
    const was = before.pages.find((p) => p.id === page.id);
    const fields: FieldChange[] = [];
    if (!was) fields.push({ path: "page", before: null, after: page.title });
    else changesIn({ title: was.title, slug: was.slug, inNav: was.inNav, seo: was.seo }, { title: page.title, slug: page.slug, inNav: page.inNav, seo: page.seo }, "", fields);
    if (fields.length) pages.push({ pageId: page.id, pageTitle: page.title, fields });
  }
  return { sections, tokens, pages, untouched };
}

/** Issues in `after` that `before` didn't have — what a change broke, not what was already unfinished. */
export function newIssues(before: SiteDoc, after: SiteDoc): CmsIssue[] {
  const was = new Set(checkSiteDoc(before, "draft").issues.map((i) => `${i.path}|${i.message}`));
  return checkSiteDoc(after, "draft").issues.filter((i) => !was.has(`${i.path}|${i.message}`));
}

/** A section's content and style, cleaned as the checks would clean them (for an AI proposal before it is shown). */
export function cleanSection(section: Section): Section {
  const issues: CmsIssue[] = [];
  return { ...section, props: cleanProps(section.type, section.props, "draft", "props", issues, section.id), style: cleanStyle(section.type, section.style) as SectionStyle };
}

export const sectionLabel = (s: Section) => `${sectionDef(s.type).label}: ${sectionTitle(s)}`;
