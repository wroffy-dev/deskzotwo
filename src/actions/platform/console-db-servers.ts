"use server";

import type { ConsoleResult } from "@/actions/platform/console";
import { MANAGERS, consoleAudit, consoleRefusal } from "@/lib/platform/console-guard";
import { appWorkUrl, listAppServers, setAppServer, setDbCodeServer, type AppServerRow } from "@/lib/platform/app-servers";
import { DbServerRefused, addDbServer, checkDbServer, listDbServers, removeDbServer, renameDbServer, saveManagedDbServer, setDbServerPlacement, type DbServerRow, type DbServerState } from "@/lib/platform/db-servers";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";

/**
 * Servers › a server › Database server in the admin console (src/lib/platform/db-servers.ts): the database servers
 * of ours for workspaces' databases, one being set up on a server, checked again, or forgotten. Owners and admins;
 * the admin console asks for a fresh authenticator code before it adds one. Every change is in the audit log.
 */

async function run<T>(work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(MANAGERS);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    if (err instanceof DbServerRefused) return { ok: false, error: err.message };
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

export async function consoleDbServers(): Promise<ConsoleResult<DbServerRow[]>> {
  return run(() => listDbServers());
}

/** A database server on one of the admin console's servers, or a fresh token for it: the token and where to enroll, this once. */
export async function consoleAddDbServer(input: { adminServerId?: unknown; name?: unknown }): Promise<ConsoleResult<{ id: string; token: string; url: string; expiresAt: Date }>> {
  return run(async (staff) => {
    const made = await addDbServer({ adminServerId: String(input?.adminServerId ?? ""), name: String(input?.name ?? "") }, staff.id);
    await consoleAudit(staff, "dbServer.enroll", { id: made.id, adminServerId: String(input?.adminServerId ?? ""), name: String(input?.name ?? "") });
    return made;
  });
}

/**
 * A managed database (Azure Database for PostgreSQL and the like) as a database server, or its name or login changed
 * (`id`). Staff type its admin password here; it goes sealed into the CRM and is never shown or logged. Audited.
 */
export async function consoleSaveManagedDbServer(input: {
  id?: unknown;
  name?: unknown;
  host?: unknown;
  port?: unknown;
  user?: unknown;
  password?: unknown;
}): Promise<ConsoleResult<{ id: string; status: DbServerState; error: string | null; network: "private" | "internet" }>> {
  return run(async (staff) => {
    const saved = await saveManagedDbServer(input ?? {}, staff.id);
    await consoleAudit(staff, saved.created ? "dbServer.managed.add" : "dbServer.managed.change", {
      id: saved.id,
      name: saved.name,
      host: String(input?.host ?? "").trim().toLowerCase(),
      user: String(input?.user ?? "").trim(),
      network: saved.network,
      status: saved.status,
      ...(typeof input?.password === "string" && input.password ? { passwordSet: true } : {}),
    });
    return { id: saved.id, status: saved.status, error: saved.error, network: saved.network };
  });
}

/**
 * A managed database paired with a server of ours, whose agent then runs its workspaces' code (null: unpaired, their
 * code back on the CRM's server). Audited.
 */
export async function consoleSetDbCodeServer(id: string, codeServerId: string | null): Promise<ConsoleResult<{ partner: string | null; back: number }>> {
  return run(async (staff) => {
    const r = await setDbCodeServer(String(id ?? ""), codeServerId ? String(codeServerId) : null);
    await consoleAudit(staff, "dbServer.codeServer", { id: String(id ?? ""), name: r.name, codeServerId: codeServerId ? String(codeServerId) : null, partner: r.partner, back: r.back });
    return { partner: r.partner, back: r.back };
  });
}

/** A database server's name (ours or managed). Audited. */
export async function consoleRenameDbServer(id: string, name: string): Promise<ConsoleResult<{ name: string }>> {
  return run(async (staff) => {
    const r = await renameDbServer(String(id ?? ""), name);
    await consoleAudit(staff, "dbServer.rename", { id: String(id ?? ""), name: r.name, was: r.was });
    return { name: r.name };
  });
}

export async function consoleCheckDbServer(id: string): Promise<ConsoleResult<DbServerRow>> {
  return run(() => checkDbServer(String(id ?? "")));
}

/** The countries whose new workspaces are made on this server ("*": every country no server names). Audited. */
export async function consoleSetDbServerPlacement(id: string, countries: string[]): Promise<ConsoleResult<{ placeCountries: string[]; movedFrom: string[] }>> {
  return run(async (staff) => {
    const set = await setDbServerPlacement(String(id ?? ""), countries);
    await consoleAudit(staff, "dbServer.placement", { id: String(id ?? ""), name: set.name, countries: set.placeCountries, takenFrom: set.movedFrom });
    return { placeCountries: set.placeCountries, movedFrom: set.movedFrom };
  });
}

/** The database servers as places workspaces' code may run too, by the database server's id. */
export async function consoleAppServers(): Promise<ConsoleResult<AppServerRow[]>> {
  return run(() => listAppServers());
}

/** Whether workspaces' code may run on this server, and where its agent asks for work. The admin console asks for a fresh code first. Audited. */
export async function consoleSetAppServer(id: string, on: boolean): Promise<ConsoleResult<{ back: number; url: string }>> {
  return run(async (staff) => {
    const set = await setAppServer(String(id ?? ""), on === true);
    await consoleAudit(staff, on === true ? "dbServer.app.on" : "dbServer.app.off", { id: String(id ?? ""), name: set.name, ...(set.back ? { back: set.back } : {}) });
    return { back: set.back, url: appWorkUrl() };
  });
}

export async function consoleRemoveDbServer(id: string): Promise<ConsoleResult<null>> {
  return run(async (staff) => {
    const gone = await removeDbServer(String(id ?? ""));
    await consoleAudit(staff, "dbServer.remove", { id: String(id ?? ""), name: gone.name });
    return null;
  });
}
