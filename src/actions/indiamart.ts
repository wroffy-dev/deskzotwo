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
import { connectIndiamart as connect, disconnectIndiamart as disconnect, indiamartSetup, pullIndiamart, setIndiamartOwner, type IndiamartSetup } from "@/lib/indiamart/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › IndiaMART (owner, 4 Dec 2026 — src/lib/indiamart): the company's Lead Manager key, who its enquiries go to,
 * a read on demand, and the push address. `settings.manage`, as every connection's settings are.
 */

const SETTINGS_ONLY = "Only somebody who can change the workspace's settings can connect IndiaMART.";
const PATH = "/settings/indiamart";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: SETTINGS_ONLY };
  if ((await currentTenant()).country !== "IN") return { error: "IndiaMART is for workspaces in India." };
  if (!(await moduleAvailableForTenant("leads"))) return { error: "IndiaMART brings enquiries into Leads, which isn't in this workspace's plan." };
  return { userId: user.id };
}

export type IndiamartView = IndiamartSetup & { switchedOn: boolean; people: { id: string; name: string }[] };

export async function indiamartSettings(): Promise<ActionResult<IndiamartView>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, people] = await Promise.all([
    indiamartSetup(),
    integrationSwitchedOn("indiamart"),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { ok: true, data: toPlain({ ...setup, switchedOn, people }) };
}

export async function connectIndiamart(key: string): Promise<ActionResult<{ brought: number }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("indiamart"))) return { ok: false, error: await integrationOffMessage("indiamart") };
  const saved = await connect(String(key ?? ""), who.userId);
  if (!saved.ok) return saved;
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: "IndiamartConnection", entityId: "default", entityLabel: "IndiaMART connected" });
  revalidatePath(PATH);
  return { ok: true, data: { brought: saved.brought } };
}

export async function disconnectIndiamart(): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  await disconnect();
  await recordAudit({ userId: who.userId, action: "DELETE", entityType: "IndiamartConnection", entityId: "default", entityLabel: "IndiaMART disconnected" });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** Who new enquiries go to: a person, or null for the lead assignment rules. */
export async function setIndiamartOwnerAction(ownerUserId: string | null): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const id = typeof ownerUserId === "string" && ownerUserId ? ownerUserId : null;
  const person = id ? await db.user.findFirst({ where: { id, active: true }, select: { name: true } }) : null;
  if (id && !person) return { ok: false, error: "That person isn't an active user here." };
  if (!(await indiamartSetup()).connected) return { ok: false, error: "Connect IndiaMART first." };
  await setIndiamartOwner(id);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: "IndiamartConnection",
    entityId: "default",
    entityLabel: person ? `IndiaMART enquiries go to ${person.name}` : "IndiaMART enquiries go by the lead assignment rules",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** "Read now": the next window at once, if IndiaMART's five minutes have passed. */
export async function pullIndiamartNow(): Promise<ActionResult<{ brought: number; message: string }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const done = await pullIndiamart({ soon: true });
  revalidatePath(PATH);
  if (!done.ran) {
    if (done.reason === "switched-off") return { ok: false, error: await integrationOffMessage("indiamart") };
    if (done.reason === "not-connected") return { ok: false, error: "Connect IndiaMART first." };
    return { ok: false, error: "IndiaMART allows one read every five minutes — try again shortly." };
  }
  if (done.error) return { ok: false, error: done.error };
  const message = done.brought
    ? `${done.brought} new ${done.brought === 1 ? "enquiry" : "enquiries"} brought into Leads.`
    : done.seen
      ? "Nothing new — every enquiry IndiaMART listed is already here."
      : "Nothing new on IndiaMART.";
  return { ok: true, data: { brought: done.brought, message: done.caughtUp ? message : `${message} Earlier enquiries are still being read in, a week at a time.` } };
}
