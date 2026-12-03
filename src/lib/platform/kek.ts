import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, type Hmac } from "node:crypto";

/**
 * The platform key: what every workspace's own keys, and its database address, are sealed under in
 * the control plane.
 *
 * Derived from PLATFORM_MASTER_KEY (base64 of 32 random bytes; set once, backed up with the
 * database backups, never changed without re-sealing every workspace). Nothing is ever encrypted
 * with it directly except these seals, so it can later move into a cloud key service behind these
 * two functions without anything else noticing.
 *
 * Each seal is bound to its workspace and its purpose as AES-GCM associated data: a sealed key
 * bundle copied onto another workspace's row, or a database address pasted into the key bundle's
 * column, fails to open rather than opening as something else. What belongs to no workspace is
 * bound the same way to "platform" (the platform's own secrets) or to "partner:<id>" (a partner's
 * bank details).
 */

const FORMAT = "k1";
let cached: { raw: string; key: Buffer } | null = null;

/** The key a PLATFORM_MASTER_KEY's text gives — this server's, or another server's (`platformKeyOf`). */
function keyFromText(raw: string, name = "PLATFORM_MASTER_KEY"): Buffer {
  const decoded = Buffer.from(raw, "base64");
  const isBase64 = decoded.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "");
  const material = isBase64 ? decoded : Buffer.from(raw, "utf8");
  if (material.length < 32) throw new Error(`${name} must be at least 32 bytes — base64 of 32 random bytes.`);
  return Buffer.from(hkdfSync("sha256", material, "deskzo/platform", "kek/v1", 32));
}

function platformKey(): Buffer {
  const raw = process.env.PLATFORM_MASTER_KEY?.trim();
  if (!raw) throw new Error("PLATFORM_MASTER_KEY is not set, so workspace keys cannot be opened.");
  if (cached?.raw === raw) return cached.key;
  const key = keyFromText(raw);
  cached = { raw, key };
  return key;
}

/** "storage-secret": the secret of a workspace's own files store (src/lib/storage/box.ts, `storage.workspace.<id>`). */
export type SealPurpose = "db-url" | "key-bundle" | "storage-secret";

/** Whose it is and what for, as GCM associated data: "<tenant id>|db-url", "platform|reference-sync-key". */
const aad = (owner: string, purpose: string) => Buffer.from(`${owner}|${purpose}`, "utf8");

function seal(owner: string, purpose: string, plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", platformKey(), iv);
  cipher.setAAD(aad(owner, purpose));
  const data = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  return [FORMAT, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

function open(owner: string, purpose: string, sealed: string, key: Buffer = platformKey()): string {
  const [format, iv, tag, data] = sealed.split(".");
  if (format !== FORMAT || !iv || !tag || data === undefined) throw new Error("Not a sealed value this platform wrote.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(aad(owner, purpose));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function sealForTenant(tenantId: string, purpose: SealPurpose, plainText: string): string {
  return seal(tenantId, purpose, plainText);
}

export function openForTenant(tenantId: string, purpose: SealPurpose, sealed: string): string {
  return open(tenantId, purpose, sealed);
}

/**
 * "link-*": linked sign-in's tokens and credential stamps (src/lib/platform/linked/keys.ts), keyed per
 * verifying workspace. "email-index": find-my-workspace's address index, keyed to "platform".
 * "platform-invoice": the private links to Deskzo's own tax invoices and credit notes, keyed to "platform".
 */
export type SignPurpose = "backup-archive" | "cms-preview" | "link-intent" | "link-completion" | "link-switch" | "switch-trust" | "link-stamp" | "email-index" | "platform-invoice" | "key-fingerprint";

/**
 * A signature only the platform can make, for one workspace and one purpose — derived from the
 * platform key, so it needs no key of its own and nobody without PLATFORM_MASTER_KEY can forge one.
 * A backup archive the platform wrote carries one; a file crafted elsewhere, or written for another
 * workspace, does not verify (src/lib/backup/archive.ts).
 */
export function platformHmac(tenantId: string, purpose: SignPurpose, key: Buffer = platformKey()): Hmac {
  const derived = Buffer.from(hkdfSync("sha256", key, "deskzo/platform-sign", `${purpose}|${tenantId}`, 32));
  return createHmac("sha256", derived);
}

/**
 * A key the platform derives for one workspace and one purpose, never stored. "backup-at-rest": what a
 * workspace's backups are encrypted under on the server (src/lib/backup/at-rest.ts) — derived rather than
 * kept in its key bundle, so a restore that installs another server's keys doesn't strand the backups
 * already taken here, and nobody without PLATFORM_MASTER_KEY can read one off the disk.
 */
export function platformKeyFor(tenantId: string, purpose: "backup-at-rest", key: Buffer = platformKey()): Buffer {
  return Buffer.from(hkdfSync("sha256", key, "deskzo/platform-key", `${purpose}|${tenantId}`, 32));
}

const FINGERPRINT_LABEL = "deskzo platform key fingerprint v1";

/**
 * Which PLATFORM_MASTER_KEY this server has, without being it or leading to it: an HMAC of a fixed label under a key
 * derived for "key-fingerprint" (128 bits, hex). A Backup & Restore bundle carries this instead of the key
 * (src/lib/bundle/format.ts), so a restore can refuse a server with a different key — with a clear message, before
 * touching anything — rather than restoring data nothing there can open. Null when no platform key is set.
 */
export function platformKeyFingerprint(): string | null {
  if (!platformKeyConfigured()) return null;
  return "pk1:" + platformHmac("platform", "key-fingerprint").update(FINGERPRINT_LABEL).digest("hex").slice(0, 32);
}

// ─── Another server's key ────────────────────────────────────────────────────────────────────────

/**
 * Another server's PLATFORM_MASTER_KEY, for one job: restoring a workspace backup made there (src/lib/bundle/rekey.ts),
 * whose keys and files are opened under it and sealed again under this server's. Held in memory for that job only,
 * never stored, never logged; given on the server (`npm run bundle -- restore … --from-another-server`).
 */
export type OtherPlatformKey = { readonly key: Buffer; readonly fingerprint: string };

/** Another server's key from its PLATFORM_MASTER_KEY text. Throws when it isn't one. */
export function platformKeyOf(raw: string): OtherPlatformKey {
  const key = keyFromText(raw.trim(), "The other server's PLATFORM_MASTER_KEY");
  return { key, fingerprint: "pk1:" + platformHmac("platform", "key-fingerprint", key).update(FINGERPRINT_LABEL).digest("hex").slice(0, 32) };
}

/** A workspace's sealed value opened under another server's key. */
export function openForTenantUnder(other: OtherPlatformKey, tenantId: string, purpose: SealPurpose, sealed: string): string {
  return open(tenantId, purpose, sealed, other.key);
}

/** A partner's sealed value opened under another server's key. */
export function openForPartnerUnder(other: OtherPlatformKey, partnerId: string, purpose: PartnerSealPurpose, sealed: string): string {
  return open(partnerOwner(partnerId), purpose, sealed, other.key);
}

/** Whether signatures can be made and checked here at all. */
export function platformKeyConfigured(): boolean {
  return !!process.env.PLATFORM_MASTER_KEY?.trim();
}

/** "partner-totp": a partner portal user's authenticator secret (src/lib/partners/session.ts). */
/** "ai-account": a Deskzo AI provider account's key (src/lib/ai/accounts.ts). */
/** "bundle-passphrase": a Backup & Restore bundle's passphrase on its way to the worker, seconds long (src/lib/bundle/jobs.ts). */
/** "db-server": a database server's provisioner address (src/lib/platform/db-servers.ts). "whatsapp-connect": a WhatsApp Business app connection (src/lib/inbox/meta-app.ts). */
export type PlatformSealPurpose = "reference-sync-key" | "warm-db-url" | "staff-totp" | "platform-setting" | "cms-totp" | "partner-totp" | "mail-connection" | "ai-account" | "bundle-passphrase" | "db-server" | "whatsapp-connect";

/**
 * Sealing for something that belongs to no workspace — the data.gov.in key that refreshes the shared
 * PIN directory. Same key and format as `sealForTenant`, bound to "platform" and the purpose instead.
 * "platform" is a reserved name (src/lib/tenancy/host.ts), so no workspace's id is ever that, and a
 * workspace's sealed value can never be passed off as one of these or the reverse.
 */
export function sealForPlatform(purpose: PlatformSealPurpose, plainText: string): string {
  return seal("platform", purpose, plainText);
}

export function openForPlatform(purpose: PlatformSealPurpose, sealed: string): string {
  return open("platform", purpose, sealed);
}

/** A partner's bank details on its row, and new ones waiting in a payout request. */
export type PartnerSealPurpose = "partner-payout" | "partner-payout-request";

/**
 * Sealing for one partner of the partner programme — its bank details. Same key and format again,
 * bound to "partner:<its id>" and the purpose: never a workspace's id (no id has a colon) nor
 * "platform", so one partner's details copied onto another partner's row, into a request of the
 * wrong kind, or onto a workspace fail to open rather than opening as theirs.
 */
export function sealForPartner(partnerId: string, purpose: PartnerSealPurpose, plainText: string): string {
  return seal(partnerOwner(partnerId), purpose, plainText);
}

export function openForPartner(partnerId: string, purpose: PartnerSealPurpose, sealed: string): string {
  return open(partnerOwner(partnerId), purpose, sealed);
}

function partnerOwner(partnerId: string): string {
  const id = String(partnerId ?? "").trim();
  if (!id) throw new Error("A partner's seal needs the partner's id.");
  return `partner:${id}`;
}
