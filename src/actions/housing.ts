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
import { connectHousing, pullHousing, removeHousingKey, setHousingOwner, setHousingPush, setupHousing, type SetupHousing } from "@/lib/housing/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Housing.com (owner, 4 Dec 2026 — src/lib/housing): the ID and API key, the push address, who enquiries go
 * to, and a read on demand. It needs `settings.manage`, as every connection's settings do.
 */

const SETTINGS_ONLY = "Only somebody who can change the workspace's settings can connect Housing.com.";
const PATH = "/settings/housing";
const ENTITY = "HousingConnection";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: SETTINGS_ONLY };
  if ((await currentTenant()).country !== "IN") return { error: "Housing.com is for workspaces in India." };
  if (!(await moduleAvailableForTenant("leads"))) return { error: "Housing.com brings enquiries into Leads, which isn't in this workspace's plan." };
  return { userId: user.id };
}

export type ViewHousing = SetupHousing & { switchedOn: boolean; people: { id: string; name: string }[] };

export async function settingsHousing(): Promise<ActionResult<ViewHousing>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, people] = await Promise.all([
    setupHousing(),
    integrationSwitchedOn("housing"),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { ok: true, data: toPlain({ ...setup, switchedOn, people }) };
}

export async function connectHousingAction(profileId: string, apiKey: string): Promise<ActionResult<{ brought: number }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("housing"))) return { ok: false, error: await integrationOffMessage("housing") };
  const id = String(profileId ?? "").trim();
  const key = String(apiKey ?? "").trim();
  if (!id || !key || id.length > 200 || key.length > 2000) return { ok: false, error: "Enter both the ID and the API key Housing.com's team gave you." };
  const saved = await connectHousing(id, key, who.userId);
  if (!saved.ok) return saved;
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: ENTITY, entityId: "default", entityLabel: `Housing.com API key saved for ID ${id}` });
  revalidatePath(PATH);
  return { ok: true, data: { brought: saved.brought } };
}

export async function removeHousingKeyAction(): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  await removeHousingKey();
  await recordAudit({ userId: who.userId, action: "DELETE", entityType: ENTITY, entityId: "default", entityLabel: "Housing.com API key removed" });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** The push address on (made the first time) or off. */
export async function setHousingPushAction(on: boolean): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  if (on === true && !(await integrationSwitchedOn("housing"))) return { ok: false, error: await integrationOffMessage("housing") };
  await setHousingPush(on === true, who.userId);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: ENTITY,
    entityId: "default",
    entityLabel: on === true ? "Housing.com push address switched on" : "Housing.com push address switched off",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** Who new enquiries go to: a person, or null for the lead assignment rules. */
export async function setHousingOwnerAction(ownerUserId: string | null): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const id = typeof ownerUserId === "string" && ownerUserId ? ownerUserId : null;
  const person = id ? await db.user.findFirst({ where: { id, active: true }, select: { name: true } }) : null;
  if (id && !person) return { ok: false, error: "That person isn't an active user here." };
  if (!(await setupHousing()).connected) return { ok: false, error: "Connect Housing.com first." };
  await setHousingOwner(id);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: ENTITY,
    entityId: "default",
    entityLabel: person ? `Housing.com enquiries go to ${person.name}` : "Housing.com enquiries go by the lead assignment rules",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** "Read now": the next window at once, if five minutes have passed since the last read. */
export async function pullHousingNow(): Promise<ActionResult<{ brought: number; message: string }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const done = await pullHousing({ soon: true });
  revalidatePath(PATH);
  if (!done.ran) {
    if (done.reason === "switched-off") return { ok: false, error: await integrationOffMessage("housing") };
    if (done.reason === "not-connected") return { ok: false, error: "Add the ID and API key first." };
    return { ok: false, error: "Housing.com was read in the last five minutes. Try again shortly." };
  }
  if (done.error) return { ok: false, error: done.error };
  const message = done.brought
    ? `${done.brought} new ${done.brought === 1 ? "enquiry" : "enquiries"} brought into Leads.`
    : done.seen
      ? "Nothing new: every enquiry Housing.com listed is already here."
      : "Nothing new on Housing.com.";
  return { ok: true, data: { brought: done.brought, message: done.caughtUp ? message : `${message} Earlier enquiries are still being read in, a day at a time.` } };
}
