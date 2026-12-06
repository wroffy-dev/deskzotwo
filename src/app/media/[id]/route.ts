import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { notMigratedYet } from "@/lib/not-migrated";
import { pictureFile } from "@/lib/sites/pictures";

/**
 * A website picture in the editor and its previews (owner, 6 Dec 2026 — src/lib/sites/pictures.ts), at /media/<id> on
 * the workspace's own address, the same path a published website serves it at, so a picture's address is the same
 * wherever the site is drawn. Only to somebody signed in: a picture uploaded for a draft isn't public until a published
 * website uses it (src/app/site-public/[slug]/media/[id]/route.ts).
 *
 * Sent with the type it was kept as, never sniffed, and a policy that runs nothing if it is opened on its own. Ids are
 * never reused, so it is cacheable for good — privately, as the workspace's.
 */

const notFound = () => new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return notFound();
  const { id } = await params;
  let file: Awaited<ReturnType<typeof pictureFile>>;
  try {
    file = await pictureFile(db, id);
  } catch (err) {
    if (notMigratedYet(err)) return notFound();
    throw err;
  }
  if (!file) return notFound();
  return new Response(new Uint8Array(file.bytes), {
    status: 200,
    headers: {
      "content-type": file.mime,
      "content-length": String(file.bytes.byteLength),
      "cache-control": "private, max-age=31536000, immutable",
      etag: `"${file.sha256}"`,
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
