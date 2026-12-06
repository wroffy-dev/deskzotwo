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
import { connect99acres as connect, disconnect99acres as disconnect, pull99acres, set99acresOwner, setup99acres, type Setup99acres } from "@/lib/99acres/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › 99acres (owner, 4 Dec 2026 — src/lib/99acres): the company's 99acres sign-in, who its enquiries go to, and a
 * read on demand. `settings.manage`, as every connection's settings are.
 */

const SETTINGS_ONLY = "Only somebody who can change the workspace's settings can connect 99acres.";
const PATH = "/settings/99acres";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: SETTINGS_ONLY };
  if ((await currentTenant()).country !== "IN") return { error: "99acres is for workspaces in India." };
  if (!(await moduleAvailableForTenant("leads"))) return { error: "99acres brings enquiries into Leads, which isn't in this workspace's plan." };
  return { userId: user.id };
}

export type View99acres = Setup99acres & { switchedOn: boolean; people: { id: string; name: string }[] };

export async function settings99acres(): Promise<ActionResult<View99acres>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, people] = await Promise.all([
    setup99acres(),
    integrationSwitchedOn("99acres"),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { ok: true, data: toPlain({ ...setup, switchedOn, people }) };
}

export async function connect99acresAction(userName: string, password: string): Promise<ActionResult<{ brought: number }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("99acres"))) return { ok: false, error: await integrationOffMessage("99acres") };
  const saved = await connect(String(userName ?? ""), String(password ?? ""), who.userId);
  if (!saved.ok) return saved;
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: "NinetyNineAcresConnection", entityId: "default", entityLabel: "99acres connected" });
  revalidatePath(PATH);
  return { ok: true, data: { brought: saved.brought } };
}

export async function disconnect99acresAction(): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  await disconnect();
  await recordAudit({ userId: who.userId, action: "DELETE", entityType: "NinetyNineAcresConnection", entityId: "default", entityLabel: "99acres disconnected" });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** Who new enquiries go to: a person, or null for the lead assignment rules. */
export async function set99acresOwnerAction(ownerUserId: string | null): Promise<ActionResult<null>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const id = typeof ownerUserId === "string" && ownerUserId ? ownerUserId : null;
  const person = id ? await db.user.findFirst({ where: { id, active: true }, select: { name: true } }) : null;
  if (id && !person) return { ok: false, error: "That person isn't an active user here." };
  if (!(await setup99acres()).connected) return { ok: false, error: "Connect 99acres first." };
  await set99acresOwner(id);
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: "NinetyNineAcresConnection",
    entityId: "default",
    entityLabel: person ? `99acres enquiries go to ${person.name}` : "99acres enquiries go by the lead assignment rules",
  });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** "Read now": the next window at once, if ten minutes have passed since the last read — 99acres allows six an hour. */
export async function pull99acresNow(): Promise<ActionResult<{ brought: number; message: string }>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const done = await pull99acres({ soon: true });
  revalidatePath(PATH);
  if (!done.ran) {
    if (done.reason === "switched-off") return { ok: false, error: await integrationOffMessage("99acres") };
    if (done.reason === "not-connected") return { ok: false, error: "Connect 99acres first." };
    return { ok: false, error: "99acres allows six reads an hour, and it was read in the last ten minutes — try again shortly." };
  }
  if (done.error) return { ok: false, error: done.error };
  const message = done.brought
    ? `${done.brought} new ${done.brought === 1 ? "enquiry" : "enquiries"} brought into Leads.`
    : done.seen
      ? "Nothing new — every enquiry 99acres listed is already here."
      : "Nothing new on 99acres.";
  return { ok: true, data: { brought: done.brought, message: done.caughtUp ? message : `${message} Earlier enquiries are still being read in, a day at a time.` } };
}
