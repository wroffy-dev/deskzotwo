import { ATELIER_SKINCARE } from "@/lib/sites/templates/atelier-skincare";
import { CLARITY_DENTAL } from "@/lib/sites/templates/clarity-dental";
import { HEARTH_BAKERY } from "@/lib/sites/templates/hearth-bakery";
import type { StudioTemplate } from "@/lib/sites/templates/studio-kit";

/**
 * The version-2 designs Deskzo ships (src/lib/sites/studio), as `npm run sites:seed` puts them in the catalogue.
 * The catalogue is what is offered and pinned; these are only where its first versions come from.
 */
export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [ATELIER_SKINCARE, CLARITY_DENTAL, HEARTH_BAKERY];

/** Where each category sits in the gallery, for categories the seed adds. */
export const STUDIO_CATEGORY_ORDER: Record<string, number> = { dental: 10, beauty: 20, bakery: 30 };
