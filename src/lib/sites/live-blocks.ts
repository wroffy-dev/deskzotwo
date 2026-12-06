import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { getModuleDefinition } from "@/lib/modules";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { allowsLink } from "@/lib/forms/categories";
import { liveMenu } from "@/lib/digital-menu/menu";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { PAGE_ADDRESS, SITE_BLOCK_MODULE, type SiteLive } from "@/lib/sites/block-modules";
import { sectionModule } from "@/lib/sites/studio/business-sections";
import type { SitePage } from "@/lib/sites/spec";

/**
 * What a business website's own blocks draw on (src/lib/sites/block-modules.ts), read for the page being shown, as the
 * workspace — the public site runs it inside `runAsTenant`. Only what the page's blocks need is read: a page without a
 * menu block never reads the menu.
 *
 * A module that isn't in this build's registry counts as not installed. Without that, a key not known yet (Reservations,
 * before Phase 0 B is merged) would read as "on", which is what a module nobody switched off is.
 */

/** The gated modules that are installed here: in the plan, switched on, and known to this build. */
export async function installedBlockModules(): Promise<Set<string>> {
  const keys = [...new Set(Object.values(SITE_BLOCK_MODULE))];
  const on = await Promise.all(keys.map(async (key) => (getModuleDefinition(key) ? moduleAvailableForTenant(key) : false)));
  return new Set(keys.filter((_, i) => on[i]));
}

/** The forms a block may show, by address: active, and fillable on their public link. */
export async function openForms(slugs: readonly string[] | null): Promise<Record<string, string>> {
  const wanted = slugs ? slugs.filter((s) => PAGE_ADDRESS.test(s)) : null;
  if (wanted && !wanted.length) return {};
  const rows = await db.inboundForm.findMany({
    where: { active: true, ...(wanted ? { slug: { in: wanted } } : {}) },
    select: { slug: true, name: true, fillMode: true },
    orderBy: { name: "asc" },
    take: 200,
  });
  return Object.fromEntries(rows.filter((r) => allowsLink(r.fillMode)).map((r) => [r.slug, r.name]));
}

/** What the page's blocks draw on, now. */
export async function siteLive(page: SitePage): Promise<SiteLive> {
  const types = new Set(page.doc.blocks.map((b) => b.type));
  const installed = await installedBlockModules();
  const formSlugs = page.doc.blocks.flatMap((b) => (b.type === "enquiryForm" && b.props.form ? [b.props.form] : []));
  const [origin, menu, forms] = await Promise.all([
    tenantOrigin(),
    types.has("menu") && installed.has("digital_menu") ? liveMenu(db) : Promise.resolve(null),
    formSlugs.length && installed.has("forms") ? openForms(formSlugs) : Promise.resolve({}),
  ]);
  return { origin, installed: [...installed], menu, forms };
}

/** The active reservation pages, by address, with their titles: the ones a site may link to. */
export async function openReservationPages(): Promise<Record<string, string>> {
  try {
    const rows = await db.reservationPage.findMany({ where: { active: true }, select: { slug: true, title: true }, orderBy: { title: "asc" }, take: 200 });
    return Object.fromEntries(rows.map((r) => [r.slug, r.title]));
  } catch (err) {
    if (notMigratedYet(err)) return {};
    throw err;
  }
}

/**
 * What a version-2 site's business sections (src/lib/sites/studio/business-sections.ts) draw on, now. The editor reads
 * it all; the live site reads the menu only for a page with a menu section (`wantMenu`). Forms aren't here: the
 * studio's own enquiry form reads its form itself.
 */
export async function studioLive(wantMenu: boolean): Promise<SiteLive> {
  const installed = await installedBlockModules();
  const [origin, menu, reservationPages] = await Promise.all([
    tenantOrigin(),
    wantMenu && installed.has("digital_menu") ? liveMenu(db) : Promise.resolve(null),
    installed.has("reservations") ? openReservationPages() : Promise.resolve({}),
  ]);
  return { origin, installed: [...installed], menu, forms: {}, reservationPages };
}

/**
 * What a studio page's business sections draw on, for the live site and the preview: null when the page shows none,
 * so a page without them reads nothing more than before.
 */
export async function studioPageLive(sections: readonly { type: string; hidden?: boolean }[]): Promise<SiteLive | null> {
  const shown = sections.filter((s) => !s.hidden && sectionModule(s.type));
  if (!shown.length) return null;
  return studioLive(shown.some((s) => s.type === "digitalMenu"));
}
