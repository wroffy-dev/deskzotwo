"use server";

import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { notMigratedYet } from "@/lib/not-migrated";
import { deleteSavedSection, listSavedSections, saveSection, SavedSectionRefused, type SavedSection } from "@/lib/sites/saved-sections";
import type { ActionResult } from "@/actions/company";

/**
 * Saved sections in the website editor (owner, 6 Dec 2026 — src/lib/sites/saved-sections.ts). Anybody who may open the
 * editor sees them; saving and deleting are `site.edit`'s, as changing the pages is.
 */

const NOT_READY = "Saved sections aren't set up on this server yet. Ask an administrator to update it.";

async function who() {
  const user = await requireModuleAccess("site");
  const [mayEdit, mayPublish] = await Promise.all([can(user.id, "site.edit"), can(user.id, "site.publish")]);
  return { user, mayEdit, mayPublish };
}

function failed(err: unknown, what: string): { ok: false; error: string } {
  if (err instanceof SavedSectionRefused) return { ok: false, error: err.message };
  if (notMigratedYet(err)) return { ok: false, error: NOT_READY };
  console.error(`saved sections: ${what} failed`, err);
  return { ok: false, error: `The section couldn't be ${what}. Please try again.` };
}

export async function loadSavedSections(): Promise<ActionResult<SavedSection[]>> {
  const { mayEdit, mayPublish } = await who();
  if (!mayEdit && !mayPublish) return { ok: false, error: "You can't open the website editor." };
  try {
    return { ok: true, data: await listSavedSections(db) };
  } catch (err) {
    return failed(err, "listed");
  }
}

export async function saveSiteSection(section: unknown, name: unknown): Promise<ActionResult<SavedSection>> {
  const { user, mayEdit } = await who();
  if (!mayEdit) return { ok: false, error: "You can't change the website." };
  try {
    const saved = await saveSection(db, section, name, user.id);
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "SiteSavedSection", entityId: saved.id, entityLabel: `Saved website section: ${saved.name}` });
    return { ok: true, data: saved };
  } catch (err) {
    return failed(err, "saved");
  }
}

export async function deleteSiteSection(id: string): Promise<ActionResult<null>> {
  const { user, mayEdit } = await who();
  if (!mayEdit) return { ok: false, error: "You can't change the website." };
  try {
    await deleteSavedSection(db, String(id));
    await recordAudit({ userId: user.id, action: "DELETE", entityType: "SiteSavedSection", entityId: String(id), entityLabel: "Saved website section" });
    return { ok: true, data: null };
  } catch (err) {
    return failed(err, "deleted");
  }
}
