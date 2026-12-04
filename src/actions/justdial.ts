"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { toPlain } from "@/lib/serialize";
import { countryFeatureAvailable, moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import { connectJustdial as connect, disconnectJustdial as disconnect, justdialSetup, setJustdialOwner, type JustdialSetup } from "@/lib/justdial/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › JustDial (owner, 4 Dec 2026 — src/lib/justdial): the address the company's listing sends enquiries to, a
 * new one when the old got out, and who enquiries go to. `settings.manage`, as every connection's settings are; never
 * while viewing as somebody.
 */

const PATH = "/settings/justdial";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: "Only somebody who can change the workspace's settings can connect JustDial." };
  if (!(await countryFeatureAvailable("justdial"))) return { error: "JustDial is for workspaces in India." };
  if (!(await moduleAvailableForTenant("leads"))) return { error: "JustDial brings enquiries into Leads, which isn't in this workspace's plan." };
  return { userId: user.id };
}

async function mayChange(): Promise<{ userId: string } | { error: string }> {
  const who = await mayManage();
  if ("error" in who) return who;
  const viewingAs = await refuseWhileViewingAs();
  return viewingAs ? { error: viewingAs } : who;
}

export type JustdialView = JustdialSetup & { switchedOn: boolean; people: { id: string; name: string }[] };

export async function justdialSettings(): Promise<ActionResult<JustdialView>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, people] = await Promise.all([
    justdialSetup(),
    integrationSwitchedOn("justdial"),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { ok: true, data: toPlain({ ...setup, switchedOn, people }) };
}

/** Switches JustDial on — or, with `fresh`, makes a new address and ends the old one. */
export async function connectJustdial(fresh = false): Promise<ActionResult<{ path: string }>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("justdial"))) return { ok: false, error: await integrationOffMessage("justdial") };
  if (fresh && !(await justdialSetup()).connected) return { ok: false, error: "Connect JustDial first." };
  const made = await connect(who.userId, { fresh: fresh === true });
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: "JustdialConnection", entityId: "default", entityLabel: fresh ? "JustDial: a new address made, the old one ended" : "JustDial connected" });
  revalidatePath(PATH);
  return { ok: true, data: made };
}

export async function disconnectJustdial(): Promise<ActionResult<null>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  await disconnect();
  await recordAudit({ userId: who.userId, action: "DELETE", entityType: "JustdialConnection", entityId: "default", entityLabel: "JustDial disconnected" });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** Who new enquiries go to: a person, or null for the lead assignment rules. */
export async function setJustdialOwnerAction(ownerUserId: string | null): Promise<ActionResult<null>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  const id = typeof ownerUserId === "string" && ownerUserId ? ownerUserId : null;
  const person = id ? await db.user.findFirst({ where: { id, active: true }, select: { name: true } }) : null;
  if (id && !person) return { ok: false, error: "That person isn't an active user here." };
  if (!(await justdialSetup()).connected) return { ok: false, error: "Connect JustDial first." };
  await setJustdialOwner(id);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: "JustdialConnection",
    entityId: "default",
    entityLabel: person ? `JustDial enquiries go to ${person.name}` : "JustDial enquiries go by the lead assignment rules",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}
