import type { AssetKind, AssetOwnership, AssetStatus, Prisma } from "@prisma/client";
import { assetTypesReady } from "@/lib/assets/types";

/** The register's filters, as the page's address carries them (src/app/(dashboard)/assets/page.tsx). */
export type AssetFilters = {
  search?: string;
  ownership?: string;
  status?: string;
  kind?: string;
  /** An asset type's id (src/lib/assets/types.ts). */
  type?: string;
  companyId?: string;
  custodianUserId?: string;
  /** "mine" narrows to what the signed-in person is holding. */
  scope?: string;
};

/**
 * Which assets the register shows this person with these filters — the list (src/actions/it-asset.ts `listAssets`)
 * and its download (`exportAssets`) alike, so the file is never more than the screen (owner, 30 Nov 2026).
 *
 * Without the view-all permission somebody sees exactly what they are holding, which is the useful default for
 * everybody else — "what have I got, and when does it go back".
 */
export async function assetListWhere(userId: string, viewAll: boolean, filters?: AssetFilters): Promise<Prisma.AssetWhereInput> {
  const mine = !viewAll || filters?.scope === "mine";
  // Text only: a server action is handed whatever the caller sends, and an object here would be a Prisma filter.
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  const custodian = text(filters?.custodianUserId);
  const companyId = text(filters?.companyId);
  const search = text(filters?.search);

  // The scope apart from the filters, under AND (security review, 23 Oct 2026): spread in one object, a
  // custodian filter after it took its place, and the company's OR and the search's OR overwrote each other.
  return {
    AND: [
      mine ? { custodianUserId: userId } : {},
      text(filters?.ownership) ? { ownership: filters!.ownership as AssetOwnership } : {},
      text(filters?.status) ? { status: filters!.status as AssetStatus } : {},
      text(filters?.kind) ? { kind: filters!.kind as AssetKind } : {},
      // The workspace's own type (owner, 18 Nov 2026 — src/lib/assets/types.ts), where it has them.
      // Not migrated yet: a built-in type's id names its kind.
      text(filters?.type) ? ((await assetTypesReady()) ? { typeId: filters!.type as string } : { kind: String(filters!.type).replace(/^atype_/, "").toUpperCase() as AssetKind }) : {},
      custodian ? { custodianUserId: custodian } : {},
      companyId ? { OR: [{ ownerCompanyId: companyId }, { siteCompanyId: companyId }] } : {},
      search
        ? {
            OR: [
              { assetTag: { contains: search, mode: "insensitive" as const } },
              { serialNumber: { contains: search, mode: "insensitive" as const } },
              { name: { contains: search, mode: "insensitive" as const } },
              { make: { contains: search, mode: "insensitive" as const } },
              { model: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {},
    ],
  };
}
