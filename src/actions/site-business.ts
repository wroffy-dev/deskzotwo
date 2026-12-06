"use server";

import { can } from "@/lib/authz/resolve";
import { requireModuleAccess } from "@/lib/modules-access";
import { installedBlockModules, openReservationPages } from "@/lib/sites/live-blocks";
import type { ActionResult } from "@/actions/company";

/**
 * What the website editor's fields for the business's own sections (src/lib/sites/studio/business-sections.ts) offer to
 * choose from, read when the field opens, so a page made in another tab shows up without reloading the editor.
 * Anybody who may open the editor (`site.edit` or `site.publish`) may read it; it names pages that are public anyway.
 */

export type ReservationPageChoice = { slug: string; title: string };

/** The workspace's open reservation pages (Reservations › Tables & pages), by title: the ones a site can book on. */
export async function loadReservationPageChoices(): Promise<ActionResult<{ installed: boolean; pages: ReservationPageChoice[] }>> {
  const user = await requireModuleAccess("site");
  const [mayEdit, mayPublish] = await Promise.all([can(user.id, "site.edit"), can(user.id, "site.publish")]);
  if (!mayEdit && !mayPublish) return { ok: false, error: "You can't edit the website." };
  try {
    if (!(await installedBlockModules()).has("reservations")) return { ok: true, data: { installed: false, pages: [] } };
    const pages = Object.entries(await openReservationPages()).map(([slug, title]) => ({ slug, title }));
    return { ok: true, data: { installed: true, pages } };
  } catch (err) {
    console.error("site editor: reservation pages failed", err);
    return { ok: false, error: "Your reservation pages couldn't be read." };
  }
}
