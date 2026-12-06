"use server";

import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { notMigratedYet } from "@/lib/not-migrated";
import { StorageFull } from "@/lib/storage/allowance";
import { StoredRefRefused } from "@/lib/storage/files";
import { deletePicture, describePicture, keepPicture, listPictures, PictureRefused, PICTURE_MAX_BYTES, type PictureRow } from "@/lib/sites/pictures";
import type { ActionResult } from "@/actions/company";

/**
 * "Your pictures" in the website editor (owner, 6 Dec 2026 — src/lib/sites/pictures.ts): upload, list, describe and
 * delete the workspace's website pictures. Uploading, describing and deleting are `site.edit`'s, as changing the pages
 * is; anybody who may open the editor (`site.edit` or `site.publish`) may see the library.
 */

const NOT_ALLOWED = "You can't change the website's pictures.";
const NOT_READY = "Pictures aren't set up on this server yet. Ask an administrator to update it.";

async function who() {
  const user = await requireModuleAccess("site");
  const [mayEdit, mayPublish] = await Promise.all([can(user.id, "site.edit"), can(user.id, "site.publish")]);
  return { user, mayEdit, mayPublish };
}

/** What went wrong, for the person: a refusal's own words, or a plain "try again". */
function failed(err: unknown, what: string): { ok: false; error: string } {
  if (err instanceof PictureRefused || err instanceof StorageFull || err instanceof StoredRefRefused) return { ok: false, error: err.message };
  if (notMigratedYet(err)) return { ok: false, error: NOT_READY };
  console.error(`site pictures: ${what} failed`, err);
  return { ok: false, error: `The picture couldn't be ${what}. Please try again.` };
}

/** Uploads one picture (form field `file`). The same file uploaded before comes back as it was (`duplicate`). */
export async function uploadSitePicture(form: FormData): Promise<ActionResult<{ row: PictureRow; duplicate: boolean }>> {
  const { user, mayEdit } = await who();
  if (!mayEdit) return { ok: false, error: NOT_ALLOWED };
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Choose a picture to upload." };
  if (file.size > PICTURE_MAX_BYTES) return { ok: false, error: "That picture is larger than 5 MB. Save it smaller and try again." };
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const out = await keepPicture(db, { bytes, filename: file.name }, user.id);
    if (!out.duplicate) await recordAudit({ userId: user.id, action: "CREATE", entityType: "SitePicture", entityId: out.row.id, entityLabel: `Website picture: ${out.row.filename}` });
    return { ok: true, data: out };
  } catch (err) {
    return failed(err, "uploaded");
  }
}

/** A page of the library, newest first. */
export async function loadSitePictures(opts: { page?: number; q?: string } = {}): Promise<ActionResult<Awaited<ReturnType<typeof listPictures>>>> {
  const { mayEdit, mayPublish } = await who();
  if (!mayEdit && !mayPublish) return { ok: false, error: NOT_ALLOWED };
  try {
    return { ok: true, data: await listPictures(db, { page: Number(opts.page) || 1, q: typeof opts.q === "string" ? opts.q : "" }) };
  } catch (err) {
    return failed(err, "listed");
  }
}

/** Changes what a picture is said to show, for its next uses. */
export async function describeSitePicture(id: string, alt: string): Promise<ActionResult<PictureRow>> {
  const { mayEdit } = await who();
  if (!mayEdit) return { ok: false, error: NOT_ALLOWED };
  try {
    return { ok: true, data: await describePicture(db, String(id), String(alt ?? "")) };
  } catch (err) {
    return failed(err, "saved");
  }
}

/** Deletes a picture no website uses; refused, naming the websites, while one does. */
export async function deleteSitePicture(id: string): Promise<ActionResult<null>> {
  const { user, mayEdit } = await who();
  if (!mayEdit) return { ok: false, error: NOT_ALLOWED };
  try {
    const sites = await db.site.findMany({ select: { key: true, name: true, draft: true } });
    const label = (key: string) => {
      const s = sites.find((x) => x.key === key);
      const own = s?.draft && typeof s.draft === "object" && !Array.isArray(s.draft) ? (s.draft as { name?: unknown }).name : null;
      return s?.name || (typeof own === "string" && own) || "a website";
    };
    await deletePicture(db, String(id), label);
    await recordAudit({ userId: user.id, action: "DELETE", entityType: "SitePicture", entityId: String(id), entityLabel: "Website picture deleted" });
    return { ok: true, data: null };
  } catch (err) {
    return failed(err, "deleted");
  }
}
