import type { CmsIssue } from "@/lib/cms/types";
import type { ValidationMode } from "@/lib/cms/validate";
import { checkWebsiteSpec, SPEC_VERSION, type WebsiteSpec } from "@/lib/sites/spec";
import { checkSiteDoc, DOC_VERSION, type SiteDoc } from "@/lib/sites/studio/schema";
import { checkSiteData, type SiteData } from "@/lib/sites/studio/data";

/**
 * A Deskzo Sites website of either version, told apart by its `v`: version 1 (src/lib/sites/spec.ts, the marketing
 * CMS's blocks) or version 2 (src/lib/sites/studio/schema.ts, the studio's sections, tokens and business data). Both
 * are kept in the same columns — a template version's `spec`, a site's `draft`, a revision's `spec` — and go through
 * the same catalogue, pinning, publishing and rollback; only checking and drawing differ.
 */

export type AnySpec = WebsiteSpec | SiteDoc;

export const isStudioSpec = (raw: unknown): boolean => typeof raw === "object" && raw !== null && (raw as { v?: unknown }).v === DOC_VERSION;

export type AnyChecked = { ok: true; value: AnySpec; issues: CmsIssue[] } | { ok: false; value: AnySpec | null; issues: CmsIssue[] };

/** Checks a website of either version, as a draft or as published. */
export function checkAnySpec(raw: unknown, mode: ValidationMode): AnyChecked {
  if (isStudioSpec(raw)) {
    const checked = checkSiteDoc(raw, mode);
    return checked.ok ? { ok: true, value: checked.value, issues: [] } : { ok: false, value: checked.value, issues: checked.issues };
  }
  const checked = checkWebsiteSpec(raw, mode);
  return checked.ok ? { ok: true, value: checked.value, issues: [] } : { ok: false, value: null, issues: checked.issues };
}

/**
 * A version-2 design described in version 1's terms — its name and its colour — for code that only reads those (a
 * quote's swatch). It has no pages: its website is the design's `studio`.
 */
export function studioSummary(doc: SiteDoc): WebsiteSpec {
  const serif = doc.tokens.fonts.heading === "cormorant" || doc.tokens.fonts.heading === "fraunces" || doc.tokens.fonts.heading === "georgia";
  return { v: SPEC_VERSION, name: doc.name, theme: { accent: doc.tokens.colors.accent, font: serif ? "serif" : "inter" }, pages: [] };
}

/** A version-2 design's business data as stored with it (a template version's `data`), cleaned. */
export function studioDataOf(raw: unknown): SiteData {
  return checkSiteData(raw ?? {}).value;
}
