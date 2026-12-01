"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { OffsiteError, checkStore, type CheckStep, type OffsiteStore } from "@/lib/offsite/store";
import { MANAGERS, OWNERS, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { ConsoleRefused } from "@/lib/platform/refused";
import { getSecret, getSetting, setSecret, setSetting } from "@/lib/platform/settings";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";
import { confirmStaffCode, tellOtherOwners } from "@/lib/platform/step-up";
import { parseStoreConfig } from "@/lib/offsite/config";
import { forgetStorageBoxSettings, openAzureBox, openSavedBox, parseConnectionString, serverBox, storageMoveActive, type MoveState, type SavedBox } from "@/lib/storage/box";
import { cancelWorkspaceMove, retryWorkspaceMove, setWorkspaceStore } from "@/lib/storage/workspace-stores";
import { cancelStorageMove, retryStorageMove, saveActiveBox, startStorageMove } from "@/lib/storage/move";

/**
 * Settings › Backups & logs › Storage box (owner, 24 Nov 2026: "Azure Blob Storage connection — ye saas admin me option
 * add kr do whi se add ho jaye"): the Azure container every workspace's files go to, set here rather than on the server.
 *
 *   Save, Remove         owners — it decides where every workspace's files are kept
 *   Check connection     owners and admins; an owner may check what is typed before saving it
 *
 * The connection string is sealed under the platform key as it is saved and never shown back; an empty field keeps
 * the one saved. A save is refused unless the box answers writing, reading, listing and deleting. What is saved here
 * comes before the server's environment (src/lib/storage/box.ts).
 *
 * Moving to another account or container while the current box holds files leaves those files where they are: every
 * workspace's existing documents and photos would stop opening until they are copied across. So that change, and
 * removing a box in use, need saying so in words.
 */

async function asStaff<T>(roles: readonly StaffRole[], work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(roles);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    if (err instanceof OffsiteError) return { ok: false, error: err.message };
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

export type StorageBoxInput = {
  /** The account's connection string; empty keeps the one saved here. */
  connection?: unknown;
  container?: unknown;
  /** "I understand the files already in the box stay there": needed to change a box that holds files, or remove it. */
  acknowledge?: unknown;
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** What is typed, the saved connection string standing in for an empty field. */
async function readInput(input: StorageBoxInput): Promise<{ connection: string; container: string; typedConnection: string | null }> {
  const typed = text(input.connection, 4000).replace(/^"|"$/g, "");
  const container = text(input.container, 63) || "deskzo";
  if (typed) {
    if (/\s/.test(typed)) throw new ConsoleRefused("Paste the connection string exactly as Azure shows it, on one line.");
    parseConnectionString(typed);
    return { connection: typed, container, typedConnection: typed };
  }
  const saved = await getSecret("storage.connection");
  if (!saved) throw new ConsoleRefused("Paste the storage account's connection string (Azure portal › Storage account › Access keys).");
  return { connection: saved, container, typedConnection: null };
}

/** Whether the box holds any workspace's files — one listing of its top folder, never every file. */
async function holdsFiles(box: OffsiteStore): Promise<boolean> {
  const { prefixes, objects } = await box.list("workspaces/", { delimiter: true });
  return prefixes.length > 0 || objects.length > 0;
}

export async function consoleCheckStorageBox(input?: StorageBoxInput | null): Promise<ConsoleResult<{ label: string; steps: CheckStep[] }>> {
  return asStaff(input ? OWNERS : MANAGERS, async () => {
    let store: OffsiteStore | null;
    if (input) {
      const { connection, container } = await readInput(input);
      store = openAzureBox(connection, container);
    } else {
      store = await serverBox();
      if (!store) throw new ConsoleRefused("No storage box is set up yet.");
    }
    return { label: store.label, steps: await checkStore(store) };
  });
}

export async function consoleSaveStorageBox(input: StorageBoxInput): Promise<ConsoleResult<{ label: string }>> {
  return asStaff(OWNERS, async (staff) => {
    if (await storageMoveActive()) throw new ConsoleRefused("Files are being moved — the box, or a workspace's. Let that finish, or cancel it, first.");
    const { connection, container, typedConnection } = await readInput(input ?? {});
    const next = openAzureBox(connection, container);
    const steps = await checkStore(next);
    const failed = steps.find((s) => !s.ok);
    if (failed) throw new ConsoleRefused(`Not saved — the box didn't answer ${failed.step}: ${failed.detail}`);

    const now = await serverBox().catch(() => null);
    if (now && now.fingerprint !== next.fingerprint && input?.acknowledge !== true && (await holdsFiles(now))) {
      throw new ConsoleRefused(
        `The storage box now in use (${now.label}) holds workspaces' files. Saving a different account or container leaves them there, and every existing document and photo stops opening until they are copied across. Tick the box to say you understand, then save again.`,
      );
    }
    if (typedConnection) await setSecret("storage.connection", typedConnection, staff.id);
    await setSetting("storage.container", container, staff.id);
    forgetStorageBoxSettings();
    await consoleAudit(staff, "storage.save", { box: next.label, connection: typedConnection ? "replaced" : "kept", changedFrom: now && now.fingerprint !== next.fingerprint ? now.label : null });
    revalidateConsole();
    return { label: next.label };
  });
}

/** The box saved here taken away: the server's environment decides again (or none). */
export async function consoleRemoveStorageBox(input?: StorageBoxInput | null): Promise<ConsoleResult<null>> {
  return asStaff(OWNERS, async (staff) => {
    if (await storageMoveActive()) throw new ConsoleRefused("Files are being moved — the box, or a workspace's. Let that finish, or cancel it, first.");
    const saved = await getSecret("storage.connection");
    if (!saved) throw new ConsoleRefused("No storage box is saved in the console.");
    const now = await serverBox().catch(() => null);
    if (now && input?.acknowledge !== true && (await holdsFiles(now).catch(() => true))) {
      throw new ConsoleRefused(`${now.label} holds workspaces' files. Without it they stop opening. Tick the box to say you understand, then remove it again.`);
    }
    const label = now?.label ?? (await getSetting("storage.container"));
    await setSecret("storage.connection", null, staff.id);
    await setSetting("storage.container", null, staff.id);
    forgetStorageBoxSettings();
    await consoleAudit(staff, "storage.remove", { box: label });
    revalidateConsole();
    return null;
  });
}

// ─── Another store, and moving the box to it (owner, 1 Dec 2026) ───────────────────────────────────────────────────

/**
 * A store for the box: Cloudflare R2 or any S3-compatible bucket, or an Azure container. Nothing here is kept until it
 * is set; the secret is never shown back.
 *
 *   R2      endpoint https://<account id>.r2.cloudflarestorage.com, bucket, access key id and secret (an R2 API token's
 *           "Object Read & Write" keys, limited to the bucket); region "auto"
 *   S3      endpoint, region, bucket, access key id and secret
 *   Azure   the storage account's connection string, and the container
 */
export type StorageTargetInput = {
  provider?: unknown;
  endpoint?: unknown;
  region?: unknown;
  bucket?: unknown;
  accessKeyId?: unknown;
  secret?: unknown;
  pathStyle?: unknown;
  connection?: unknown;
  container?: unknown;
  /** A fresh code from the owner's authenticator: setting the box changes where every file is kept. */
  code?: unknown;
};

const R2_HOST = /\.r2\.cloudflarestorage\.com$/i;

function targetOf(input: StorageTargetInput | null | undefined): SavedBox {
  const x = input ?? {};
  if (x.provider === "azure") {
    const connection = text(x.connection, 4000).replace(/^"|"$/g, "");
    if (!connection) throw new ConsoleRefused("Paste the storage account's connection string (Azure portal › Storage account › Access keys).");
    if (/\s/.test(connection)) throw new ConsoleRefused("Paste the connection string exactly as Azure shows it, on one line.");
    parseConnectionString(connection);
    return { kind: "azure", connection, container: text(x.container, 63) || "deskzo" };
  }
  if (x.provider === "s3") {
    const endpoint = text(x.endpoint, 300).replace(/\/+$/, "");
    const r2 = (() => {
      try {
        return R2_HOST.test(new URL(endpoint).hostname);
      } catch {
        return false;
      }
    })();
    const config = parseStoreConfig({
      provider: "s3",
      endpoint,
      region: text(x.region, 32) || (r2 ? "auto" : ""),
      bucket: text(x.bucket, 63),
      accessKeyId: text(x.accessKeyId, 128),
      // R2 answers at the account's address with the bucket in the path.
      pathStyle: r2 ? true : x.pathStyle === true,
      prefix: "",
    });
    if (config.provider !== "s3") throw new ConsoleRefused("Choose Cloudflare R2 (S3) or Azure Blob.");
    const secret = text(x.secret, 256);
    if (!secret) throw new ConsoleRefused("Paste the secret access key.");
    return { kind: "s3", config, secret };
  }
  throw new ConsoleRefused("Choose Cloudflare R2 (S3) or Azure Blob.");
}

/** The store typed, checked: it is written to, read, listed and deleted from. Nothing is saved. */
export async function consoleCheckStorageTarget(input: StorageTargetInput): Promise<ConsoleResult<{ label: string; steps: CheckStep[] }>> {
  return asStaff(OWNERS, async () => {
    const store = openSavedBox(targetOf(input));
    return { label: store.label, steps: await checkStore(store) };
  });
}

/**
 * The box set to the store typed. When the box in use holds files they are moved there (src/lib/storage/move.ts): the
 * platform worker copies every one, and the new store becomes the box only when all are across. With no box, or an
 * empty one, it is the box at once.
 */
export async function consoleSetStorageBox(input: StorageTargetInput): Promise<ConsoleResult<{ label: string; moving: boolean }>> {
  return asStaff(OWNERS, async (staff) => {
    await confirmStaffCode(staff, input?.code);
    if (await storageMoveActive()) throw new ConsoleRefused("Files are already being moved — the box, or a workspace's. Let that finish, or cancel it, first.");
    const target = targetOf(input);
    const next = openSavedBox(target);
    const now = await serverBox().catch(() => null);
    if (now && now.fingerprint === next.fingerprint) throw new ConsoleRefused("That is the box already in use.");
    if (now && (await holdsFiles(now).catch(() => true))) {
      const move = await startStorageMove(target, staff.id);
      await consoleAudit(staff, "storage.move.start", { from: move.from, to: move.to, moveId: move.id });
      await tellOtherOwners(staff, `started moving the storage box from ${move.from} to ${move.to}`);
      revalidateConsole();
      return { label: move.to, moving: true };
    }
    const failed = (await checkStore(next)).find((s) => !s.ok);
    if (failed) throw new ConsoleRefused(`Not saved: the store didn't answer ${failed.step}: ${failed.detail}`);
    await saveActiveBox(target, staff.id);
    await consoleAudit(staff, "storage.save", { box: next.label, changedFrom: now?.label ?? null });
    await tellOtherOwners(staff, `set the storage box to ${next.label}`);
    revalidateConsole();
    return { label: next.label, moving: false };
  });
}

export async function consoleRetryStorageMove(code: unknown): Promise<ConsoleResult<MoveState>> {
  return asStaff(OWNERS, async (staff) => {
    await confirmStaffCode(staff, code);
    const move = await retryStorageMove(staff.id);
    await consoleAudit(staff, "storage.move.retry", { moveId: move.id });
    revalidateConsole();
    return move;
  });
}

export async function consoleCancelStorageMove(code: unknown): Promise<ConsoleResult<MoveState>> {
  return asStaff(OWNERS, async (staff) => {
    await confirmStaffCode(staff, code);
    const move = await cancelStorageMove(staff.id);
    await consoleAudit(staff, "storage.move.cancel", { moveId: move.id, from: move.from, to: move.to });
    await tellOtherOwners(staff, `cancelled moving the storage box to ${move.to}`);
    revalidateConsole();
    return move;
  });
}

/**
 * A workspace's files in a store of its own (owner, 1 Dec 2026, phase 3), or back in the server's box: `provider`
 * "server" for the box, otherwise a store as `StorageTargetInput` gives one. When where its files are now holds
 * some they are moved (src/lib/storage/workspace-stores.ts), as the box's own are. Owners, with a fresh code.
 */
export type WorkspaceStoreInput = {
  /** The workspace's id. */
  workspace?: unknown;
  provider?: unknown;
  endpoint?: unknown;
  region?: unknown;
  bucket?: unknown;
  accessKeyId?: unknown;
  secret?: unknown;
  pathStyle?: unknown;
  connection?: unknown;
  container?: unknown;
  /** A fresh code from the owner's authenticator: it changes where the workspace's files are kept. */
  code?: unknown;
};

/** The workspace named, if it is one whose files can be moved: still on this server, its database not gone. */
async function movableWorkspace(id: unknown): Promise<{ id: string; slug: string }> {
  const tenantId = text(id, 64);
  const tenant = tenantId ? await controlDb().tenant.findUnique({ where: { id: tenantId }, select: { id: true, slug: true, status: true } }) : null;
  if (!tenant) throw new ConsoleRefused("That workspace isn't on this server.");
  if (tenant.status === "DEPROVISIONED" || tenant.status === "PROVISIONING") throw new ConsoleRefused(`${tenant.slug} has no files to keep: it is ${tenant.status === "DEPROVISIONED" ? "closed and purged" : "still being set up"}.`);
  return { id: tenant.id, slug: tenant.slug };
}

export async function consoleSetWorkspaceStore(input: WorkspaceStoreInput): Promise<ConsoleResult<{ label: string; moving: boolean }>> {
  return asStaff(OWNERS, async (staff) => {
    await confirmStaffCode(staff, input?.code);
    const tenant = await movableWorkspace(input?.workspace);
    const target = input?.provider === "server" ? "server" : targetOf(input);
    const result = await setWorkspaceStore(tenant.id, target, staff.id);
    const where = target === "server" ? "the server's box" : result.label;
    await consoleAudit(staff, result.moving ? "storage.workspace.move.start" : "storage.workspace.save", { tenantId: tenant.id, to: result.label }, tenant.id);
    await tellOtherOwners(staff, result.moving ? `started moving ${tenant.slug}'s files to ${where}` : `set ${tenant.slug}'s files to be kept in ${where}`);
    revalidateConsole();
    return result;
  });
}

export async function consoleRetryWorkspaceMove(input: { workspace?: unknown; code?: unknown }): Promise<ConsoleResult<MoveState>> {
  return asStaff(OWNERS, async (staff) => {
    await confirmStaffCode(staff, input?.code);
    const tenant = await movableWorkspace(input?.workspace);
    const move = await retryWorkspaceMove(tenant.id, staff.id);
    await consoleAudit(staff, "storage.workspace.move.retry", { tenantId: tenant.id, moveId: move.id }, tenant.id);
    revalidateConsole();
    return move;
  });
}

export async function consoleCancelWorkspaceMove(input: { workspace?: unknown; code?: unknown }): Promise<ConsoleResult<MoveState>> {
  return asStaff(OWNERS, async (staff) => {
    await confirmStaffCode(staff, input?.code);
    const tenant = await movableWorkspace(input?.workspace);
    const move = await cancelWorkspaceMove(tenant.id, staff.id);
    await consoleAudit(staff, "storage.workspace.move.cancel", { tenantId: tenant.id, moveId: move.id, to: move.to }, tenant.id);
    await tellOtherOwners(staff, `cancelled moving ${tenant.slug}'s files to ${move.to}`);
    revalidateConsole();
    return move;
  });
}
