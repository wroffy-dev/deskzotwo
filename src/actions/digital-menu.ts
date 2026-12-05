"use server";

import { revalidatePath } from "next/cache";
import type { MenuDiet } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { refuseWhileViewingAs } from "@/lib/session";
import { menuRows, type MenuRow } from "@/lib/digital-menu/menu";
import { baseCurrency } from "@/lib/currency";
import type { ActionResult } from "@/actions/company";

/**
 * The Menu page (Digital menu, owner, 5 Dec 2026 — Phase 0 D, src/lib/digital-menu): which of the workspace's items are
 * on the menu, each marked veg, non-veg or egg and sold out or not. Open to whoever the module is open to — the same
 * people who keep the items. Never while viewing as somebody. Taking an item off leaves the item exactly as it was.
 */

const PATH = "/menu";
const DIETS: readonly MenuDiet[] = ["VEG", "NON_VEG", "EGG"];
const MAX_ADD = 100;

export type DigitalMenuView = { rows: MenuRow[]; currency: string };

export type MenuCandidate = { id: string; name: string; category: string | null; price: number };

async function editor(): Promise<{ id: string } | { error: string }> {
  const user = await requireModuleAccess("digital_menu");
  const viewingAs = await refuseWhileViewingAs();
  return viewingAs ? { error: viewingAs } : user;
}

async function view(): Promise<DigitalMenuView> {
  return { rows: await menuRows(db), currency: baseCurrency() };
}

const dietOf = (v: unknown): MenuDiet | null | undefined => (v === null || v === "" ? null : DIETS.includes(v as MenuDiet) ? (v as MenuDiet) : undefined);

/** Everything on the menu. */
export async function loadDigitalMenu(): Promise<DigitalMenuView> {
  await requireModuleAccess("digital_menu");
  return view();
}

/** Items in use that aren't on the menu yet, by name or category, for the "Add to the menu" search. */
export async function findMenuCandidates(query: string): Promise<MenuCandidate[]> {
  await requireModuleAccess("digital_menu");
  const q = String(query ?? "").trim().slice(0, 80);
  const rows = await db.item.findMany({
    where: {
      active: true,
      digitalMenuItem: { is: null },
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { category: { contains: q, mode: "insensitive" as const } }] } : {}),
    },
    select: { id: true, name: true, category: true, sellingPrice: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: 30,
  });
  return rows.map((r) => ({ id: r.id, name: r.name, category: r.category, price: Number(r.sellingPrice) }));
}

/** Puts items on the menu (those already on it are left as they are), all with the same mark. */
export async function addToMenu(input: { itemIds: string[]; diet?: string | null }): Promise<ActionResult<DigitalMenuView>> {
  const user = await editor();
  if ("error" in user) return { ok: false, error: user.error };
  const ids = [...new Set((Array.isArray(input?.itemIds) ? input.itemIds : []).filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 40))];
  if (!ids.length) return { ok: false, error: "Choose the items to put on the menu." };
  if (ids.length > MAX_ADD) return { ok: false, error: `At most ${MAX_ADD} items at a time.` };
  const diet = dietOf(input?.diet ?? null);
  if (diet === undefined) return { ok: false, error: "Choose veg, non-veg or egg." };
  const items = await db.item.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, name: true } });
  if (items.length !== ids.length) return { ok: false, error: "Some of those items aren't in use any more. Search again." };
  await db.digitalMenuItem.createMany({ data: items.map((i) => ({ itemId: i.id, diet, addedById: user.id })), skipDuplicates: true });
  await recordAudit({
    userId: user.id,
    action: "CREATE",
    entityType: "DigitalMenuItem",
    entityId: items[0]!.id,
    entityLabel: `Put on the menu: ${items.map((i) => i.name).slice(0, 5).join(", ")}${items.length > 5 ? ` and ${items.length - 5} more` : ""}`.slice(0, 300),
  });
  revalidatePath(PATH);
  return { ok: true, data: await view() };
}

/** Marks a dish veg, non-veg or egg, sold out or back, or moves it within its category. */
export async function updateMenuItem(input: { id: string; diet?: string | null; soldOut?: boolean; position?: number }): Promise<ActionResult<DigitalMenuView>> {
  const user = await editor();
  if ("error" in user) return { ok: false, error: user.error };
  const id = String(input?.id ?? "");
  const row = await db.digitalMenuItem.findUnique({ where: { id }, select: { id: true, item: { select: { name: true } } } });
  if (!row) return { ok: false, error: "That item isn't on the menu any more." };
  const data: { diet?: MenuDiet | null; soldOut?: boolean; position?: number } = {};
  if (input && "diet" in input) {
    const diet = dietOf(input.diet);
    if (diet === undefined) return { ok: false, error: "Choose veg, non-veg or egg." };
    data.diet = diet;
  }
  if (typeof input?.soldOut === "boolean") data.soldOut = input.soldOut;
  if (input?.position !== undefined) {
    if (!Number.isInteger(input.position) || input.position < 0 || input.position > 9999) return { ok: false, error: "A place is a whole number from 0." };
    data.position = input.position;
  }
  if (!Object.keys(data).length) return { ok: true, data: await view() };
  await db.digitalMenuItem.update({ where: { id }, data });
  const said = [data.soldOut === true ? "sold out" : data.soldOut === false ? "back on" : null, data.diet !== undefined ? `marked ${data.diet ? data.diet.toLowerCase().replace("_", "-") : "unmarked"}` : null, data.position !== undefined ? `moved to place ${data.position}` : null]
    .filter(Boolean)
    .join(", ");
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "DigitalMenuItem", entityId: id, entityLabel: `Menu: ${row.item.name} ${said}`.slice(0, 300) });
  revalidatePath(PATH);
  return { ok: true, data: await view() };
}

/** Takes an item off the menu. The item itself is untouched. */
export async function removeFromMenu(id: string): Promise<ActionResult<DigitalMenuView>> {
  const user = await editor();
  if ("error" in user) return { ok: false, error: user.error };
  const row = await db.digitalMenuItem.findUnique({ where: { id: String(id ?? "") }, select: { id: true, item: { select: { name: true } } } });
  if (!row) return { ok: true, data: await view() };
  await db.digitalMenuItem.delete({ where: { id: row.id } });
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "DigitalMenuItem", entityId: row.id, entityLabel: `Taken off the menu: ${row.item.name}`.slice(0, 300) });
  revalidatePath(PATH);
  return { ok: true, data: await view() };
}
