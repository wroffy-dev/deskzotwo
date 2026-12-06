"use server";

import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { notMigratedYet } from "@/lib/not-migrated";
import { StorageFull } from "@/lib/storage/allowance";
import { StoredRefRefused } from "@/lib/storage/files";
import { FONT_MAX_BYTES, keepFont, type FontRow } from "@/lib/sites/font-files";
import { PictureRefused } from "@/lib/sites/pictures";
import type { ActionResult } from "@/actions/company";

/**
 * Uploading a font for the website editor's Site design › Fonts (owner, 6 Dec 2026 — src/lib/sites/font-files.ts).
 * `site.edit`'s, as uploading pictures is. The person says the business holds a licence to use it on a website.
 */
export async function uploadSiteFont(form: FormData): Promise<ActionResult<{ row: FontRow; duplicate: boolean }>> {
  const user = await requireModuleAccess("site");
  if (!(await can(user.id, "site.edit"))) return { ok: false, error: "You can't change the website's fonts." };
  if (form.get("licensed") !== "yes") return { ok: false, error: "Say that the business may use this font on its website first." };
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Choose a font file to upload." };
  if (file.size > FONT_MAX_BYTES) return { ok: false, error: "That font is larger than 2 MB. A WOFF2 file is usually much smaller." };
  try {
    const out = await keepFont(db, { bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name }, user.id);
    if (!out.duplicate) await recordAudit({ userId: user.id, action: "CREATE", entityType: "SitePicture", entityId: out.row.id, entityLabel: `Website font: ${out.row.name} (the uploader confirmed a licence for web use)` });
    return { ok: true, data: out };
  } catch (err) {
    if (err instanceof PictureRefused || err instanceof StorageFull || err instanceof StoredRefRefused) return { ok: false, error: err.message };
    if (notMigratedYet(err)) return { ok: false, error: "Fonts aren't set up on this server yet. Ask an administrator to update it." };
    console.error("site fonts: upload failed", err);
    return { ok: false, error: "The font couldn't be uploaded. Please try again." };
  }
}
