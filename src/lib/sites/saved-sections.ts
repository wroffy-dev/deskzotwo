import type { Prisma } from "@prisma/client";
import type { TenantDb } from "@/lib/db";
import { cleanProps, cleanStyle, isSectionType, newId, sectionTitle, type Section } from "@/lib/sites/studio/schema";

/**
 * Sections saved to reuse (owner, 6 Dec 2026, as Elementor's saved templates): a section as it is — its kind, words,
 * pictures and style — kept under a name, offered in the editor's library on every one of the workspace's websites,
 * added as a copy with an id of its own. Changing a page's copy never changes the saved one, nor other copies.
 *
 * Kept as a draft keeps a section (src/lib/sites/studio/schema.ts `cleanProps`, `cleanStyle`), never hidden; at most
 * 100 a workspace. Pro sections, a module's sections and switched-off kinds are offered as the library offers them.
 */

export const MAX_SAVED_SECTIONS = 100;

export type SavedSectionDb = Pick<TenantDb, "siteSavedSection">;
export type SavedSection = { id: string; name: string; section: Section; createdAt: Date };

/** A section to keep: cleaned as a draft keeps it, with a new id, shown; null for anything that isn't a section. */
export function sectionToSave(raw: unknown): Section | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as { type?: unknown; props?: unknown; style?: unknown };
  if (typeof o.type !== "string" || !isSectionType(o.type)) return null;
  const id = newId();
  return { id, type: o.type, props: cleanProps(o.type, o.props, "draft", "section.props", [], id), style: cleanStyle(o.type, o.style) };
}

/** The name a saved section is kept under: as typed, or its heading. */
export function savedName(name: unknown, section: Section): string {
  const typed = typeof name === "string" ? name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) : "";
  return typed || sectionTitle(section);
}

const fromRow = (r: { id: string; name: string; section: Prisma.JsonValue; createdAt: Date }): SavedSection | null => {
  const section = sectionToSave(r.section);
  return section ? { id: r.id, name: r.name, section, createdAt: r.createdAt } : null;
};

export async function listSavedSections(client: SavedSectionDb): Promise<SavedSection[]> {
  const rows = await client.siteSavedSection.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: MAX_SAVED_SECTIONS, select: { id: true, name: true, section: true, createdAt: true } });
  return rows.map(fromRow).filter((x): x is SavedSection => !!x);
}

/** Thrown with words for the person. */
export class SavedSectionRefused extends Error {}

export async function saveSection(client: SavedSectionDb, raw: unknown, name: unknown, byUserId: string | null): Promise<SavedSection> {
  const section = sectionToSave(raw);
  if (!section) throw new SavedSectionRefused("That section can't be saved.");
  if ((await client.siteSavedSection.count()) >= MAX_SAVED_SECTIONS) throw new SavedSectionRefused(`You have ${MAX_SAVED_SECTIONS} saved sections. Delete one you don't use first.`);
  const row = await client.siteSavedSection.create({
    data: { name: savedName(name, section), type: section.type, section: section as unknown as Prisma.InputJsonValue, createdById: byUserId },
    select: { id: true, name: true, section: true, createdAt: true },
  });
  return fromRow(row)!;
}

export async function deleteSavedSection(client: SavedSectionDb, id: string): Promise<void> {
  await client.siteSavedSection.deleteMany({ where: { id } });
}
