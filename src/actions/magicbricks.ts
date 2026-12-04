"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { toPlain } from "@/lib/serialize";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { currentTenant } from "@/lib/tenancy/resolve";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import {
  connectMagicbricksKey,
  pullMagicbricks,
  removeMagicbricksKey,
  setMagicbricksOwner,
  setMagicbricksPush,
  setupMagicbricks,
  type SetupMagicbricks,
} from "@/lib/magicbricks/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › MagicBricks (owner, 4 Dec 2026 — src/lib/magicbricks): the Pull API key, the push address, who enquiries go
 * to, and a read on demand. `settings.manage`, as every connection's settings are.
 */

const SETTINGS_ONLY = "Only somebody who can change the workspace's settings can connect MagicBricks.";
const PATH = "/settings/magicbricks";
const ENTITY = "MagicbricksConnection";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: SETTINGS_ONLY };
  if ((await currentTenant()).country !== "IN") return { error: "MagicBricks is for workspaces in India." };
  if (!(await moduleAvailableForTenant("leads"))) return { error: "MagicBricks brings enquiries into Leads, which isn't in this workspace's plan." };
  return { userId: user.id };
}

export type ViewMagicbricks = SetupMagicbricks & { switchedOn: boolean; people: { id: string; name: string }[] };

export async function settingsMagicbricks(): Promise<ActionResult<ViewMagicbricks>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, people] = await Promise.all([
    setupMagicbricks(),
    integrationSwitchedOn("magicbricks"),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { ok: true, data: toPlain({ ...setup, switchedOn, people }) };
}

export async function connectMagicbricksKeyAction(input: string): Promise<ActionResult<{ brought: number }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("magicbricks"))) return { ok: false, error: await integrationOffMessage("magicbricks") };
  const raw = String(input ?? "").trim();
  if (!raw || raw.length > 2000) return { ok: false, error: "Paste the Pull API key, or the whole Pull API URL, that MagicBricks' team shared with you." };
  const saved = await connectMagicbricksKey(raw, who.userId);
  if (!saved.ok) return saved;
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: ENTITY, entityId: "default", entityLabel: "MagicBricks Pull API key saved" });
  revalidatePath(PATH);
  return { ok: true, data: { brought: saved.brought } };
}

export async function removeMagicbricksKeyAction(): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  await removeMagicbricksKey();
  await recordAudit({ userId: who.userId, action: "DELETE", entityType: ENTITY, entityId: "default", entityLabel: "MagicBricks Pull API key removed" });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** The push address on (made the first time) or off. */
export async function setMagicbricksPushAction(on: boolean): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  if (on === true && !(await integrationSwitchedOn("magicbricks"))) return { ok: false, error: await integrationOffMessage("magicbricks") };
  await setMagicbricksPush(on === true, who.userId);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: ENTITY,
    entityId: "default",
    entityLabel: on === true ? "MagicBricks push address switched on" : "MagicBricks push address switched off",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** Who new enquiries go to: a person, or null for the lead assignment rules. */
export async function setMagicbricksOwnerAction(ownerUserId: string | null): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const id = typeof ownerUserId === "string" && ownerUserId ? ownerUserId : null;
  const person = id ? await db.user.findFirst({ where: { id, active: true }, select: { name: true } }) : null;
  if (id && !person) return { ok: false, error: "That person isn't an active user here." };
  if (!(await setupMagicbricks()).connected) return { ok: false, error: "Connect MagicBricks first." };
  await setMagicbricksOwner(id);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: ENTITY,
    entityId: "default",
    entityLabel: person ? `MagicBricks enquiries go to ${person.name}` : "MagicBricks enquiries go by the lead assignment rules",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** "Read now": the next window at once, if five minutes have passed since the last read. */
export async function pullMagicbricksNow(): Promise<ActionResult<{ brought: number; message: string }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const done = await pullMagicbricks({ soon: true });
  revalidatePath(PATH);
  if (!done.ran) {
    if (done.reason === "switched-off") return { ok: false, error: await integrationOffMessage("magicbricks") };
    if (done.reason === "not-connected") return { ok: false, error: "Add the Pull API key first." };
    return { ok: false, error: "MagicBricks was read in the last five minutes — try again shortly." };
  }
  if (done.error) return { ok: false, error: done.error };
  const message = done.brought
    ? `${done.brought} new ${done.brought === 1 ? "enquiry" : "enquiries"} brought into Leads.`
    : done.seen
      ? "Nothing new — every enquiry MagicBricks listed is already here."
      : "Nothing new on MagicBricks.";
  return { ok: true, data: { brought: done.brought, message: done.caughtUp ? message : `${message} Earlier enquiries are still being read in, a day at a time.` } };
}
