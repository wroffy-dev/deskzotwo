import type { ImageRef, Section, SectionStyle, SectionType } from "@/lib/sites/studio/schema";

/**
 * Small helpers the version-2 templates are written with (./atelier-skincare.ts, ./clarity-dental.ts,
 * ./hearth-bakery.ts), so each reads as its content rather than as brackets.
 */

export const sec = (id: string, type: SectionType, props: Record<string, unknown>, style: SectionStyle = {}, extra: Pick<Section, "hidden" | "hideOn"> = {}): Section => ({ id, type, props, style, ...extra });

export const art = (key: string, alt: string, focus?: ImageRef["focus"]): ImageRef => ({ art: key, alt, ...(focus ? { focus } : {}) });

export const act = (label: string, href: string) => ({ label, href });

/** Rupees to paise. */
export const inr = (rupees: number) => Math.round(rupees * 100);

/** What a catalogue entry for a version-2 template holds: the design, its sample business data, and where it is listed. */
export type StudioTemplate = {
  key: string;
  name: string;
  summary: string;
  category: { key: string; name: string };
  tier: "FREE" | "PREMIUM";
  doc: import("@/lib/sites/studio/schema").SiteDoc;
  data: import("@/lib/sites/studio/data").SiteData;
};
