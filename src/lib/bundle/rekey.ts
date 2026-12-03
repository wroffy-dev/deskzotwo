import { openForPartnerUnder, openForTenantUnder, platformKeyOf, sealForPartner, sealForTenant, type OtherPlatformKey } from "@/lib/platform/kek";
import type { OtherServerKeys } from "@/lib/backup/at-rest";
import type { ControlRowsFile } from "@/lib/bundle/control-rows";

/**
 * A workspace backup from another server (owner, 3 Dec 2026 — moving wroffy from wroffy.deskzo.com to this CRM, A to
 * Z): one made under that server's PLATFORM_MASTER_KEY, restored here under this server's, which stays as it is.
 *
 * What in a workspace backup that key locks, and what becomes of it here:
 *
 *   · the workspace's own keys (Tenant.keyBundleCipher) — what its database's encrypted fields, its sessions, its
 *     tracking and document links are under: opened under the other key, sealed again under this one. Its data is
 *     then read exactly as there.
 *   · its files — documents, attachments, photos, call recordings and support attachments, each sealed by
 *     src/lib/backup/at-rest.ts under a key derived from the platform key: each opened and sealed again as it is
 *     written (`resealFromOtherServer`). A file sealed before that server had a platform key opens under its
 *     AUTH_SECRET instead, so that can be given too. A recording that was never sealed is copied as it is.
 *   · a partner's bank details it carries with its partner (Partner.payoutCipher): sealed again here; dropped with a
 *     note if they don't open (the partner's portal asks again), since a partner is matched to this server's anyway.
 *
 * Nothing else in a workspace backup depends on the platform key: its database address is never carried, and
 * linked sign-in, staff, sign-in tickets and the old server's own backups don't travel.
 *
 * The other server's keys are given on this server only — environment variables to `npm run bundle -- restore …
 * --from-another-server` — and held in memory for the run: never written to the run's record, its log, a file or
 * the console, and never sent through the admin console.
 */

export type FromAnotherServer = {
  keys: OtherServerKeys;
  /** The address name is taken here by a workspace that was closed: rename that one ("<slug>-closed-<date>") first. */
  renameClosedClash: boolean;
};

/** The other server's keys from SOURCE_PLATFORM_MASTER_KEY (and SOURCE_AUTH_SECRET, optional). Throws saying what is missing. */
export function otherServerKeysFromEnv(env: Record<string, string | undefined> = process.env): OtherServerKeys {
  const raw = env.SOURCE_PLATFORM_MASTER_KEY?.trim();
  if (!raw) throw new Error("Set SOURCE_PLATFORM_MASTER_KEY to the other server's PLATFORM_MASTER_KEY (and SOURCE_AUTH_SECRET to its AUTH_SECRET if it is older than its platform key).");
  const platform = platformKeyOf(raw);
  const own = env.PLATFORM_MASTER_KEY?.trim();
  if (own && platformKeyOf(own).fingerprint === platform.fingerprint) throw new Error("SOURCE_PLATFORM_MASTER_KEY is this server's own key: restore without --from-another-server.");
  return { platform, authSecret: env.SOURCE_AUTH_SECRET?.trim() || null };
}

/** Whether a backup with this header's key fingerprint was made under these keys. */
export function madeUnder(fingerprint: string | null | undefined, other: OtherPlatformKey): boolean {
  return !!fingerprint && fingerprint === other.fingerprint;
}

/**
 * A workspace's control-plane rows from another server, with what they hold sealed under its key sealed again under
 * this server's. Throws when the workspace's keys don't open: then nothing of it could be read here. `notes` says
 * what was done, for the run's log.
 */
export function rekeyControlRows(file: ControlRowsFile, tenantId: string, other: OtherPlatformKey): { file: ControlRowsFile; notes: string[] } {
  const notes: string[] = [];
  const tenant = file.models?.Tenant?.[0];
  if (!tenant) throw new Error("The backup carries no workspace record to restore.");
  const sealedKeys = typeof tenant.keyBundleCipher === "string" ? tenant.keyBundleCipher : "";
  if (!sealedKeys) throw new Error("The workspace's keys aren't in the backup (it was purged there), so its data couldn't be read anywhere.");
  let keys: string;
  try {
    keys = openForTenantUnder(other, tenantId, "key-bundle", sealedKeys);
  } catch {
    throw new Error("The workspace's keys don't open under the other server's key: SOURCE_PLATFORM_MASTER_KEY is not the key this backup was made under.");
  }
  const models = { ...file.models, Tenant: [{ ...tenant, keyBundleCipher: sealForTenant(tenantId, "key-bundle", keys) }, ...file.models.Tenant!.slice(1)] };
  notes.push("The workspace's keys opened under the other server's key and sealed again under this server's.");

  const partners = (file.shared?.Partner ?? []).map((p) => {
    const sealed = typeof p.payoutCipher === "string" ? p.payoutCipher : null;
    if (!sealed) return p;
    const id = String(p.id);
    try {
      return { ...p, payoutCipher: sealForPartner(id, "partner-payout", openForPartnerUnder(other, id, "partner-payout", sealed)) };
    } catch {
      notes.push(`Partner ${String(p.name ?? id)}'s bank details didn't open under the other server's key and were left out: they are asked for again in the partner portal.`);
      return { ...p, payoutCipher: null };
    }
  });
  const shared = file.shared?.Partner ? { ...file.shared, Partner: partners } : file.shared;
  return { file: { ...file, models, shared }, notes };
}
