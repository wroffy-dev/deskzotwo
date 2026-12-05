import { cache } from "react";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { TEMPLATE_KEY, templateForNewSite, TemplateUnavailable, type OfferedTemplate } from "@/lib/sites/catalogue";

/**
 * The deskzo.com/sites pages' one way to a design: the version on offer now, or null when there is no such design,
 * it is off sale, or the catalogue can't be reached. Cached for the request, so a page and its metadata read it once.
 */
export const offeredDesign = cache(async (key: string): Promise<OfferedTemplate | null> => {
  if (!TEMPLATE_KEY.test(key) || key.length > 60 || !controlConfigured()) return null;
  try {
    return await templateForNewSite(controlDb(), key);
  } catch (err) {
    if (err instanceof TemplateUnavailable) return null;
    throw err;
  }
});

/** The design's own pages on deskzo.com: details, the interactive preview, and building a site from it. */
export const designHref = (key: string) => `/sites/${key}`;
export const previewHref = (key: string, page = "") => `/sites/${key}/preview${page && page !== "home" ? `/${page}` : ""}`;
export const buildHref = (key: string) => `/sites/${key}/build`;
