/**
 * The platform's own domains: the one its workspaces, site and sign-in live under (the primary), and any
 * others it answers on at the same time — a new domain being brought in, or an old one on its way out
 * (owner, 30 Nov 2026: wroffy.online for testing now, deskzo.com later; staff change it from the console,
 * src/lib/platform/platform-domains.ts).
 *
 *   <slug>.<any platform domain>       a workspace (the same workspace under each domain)
 *   admin. / cms. / partners. / www.   the platform's own addresses, under each domain
 *   links, mail, new addresses         always the primary
 *
 * Held here in memory, per process, from the control plane's `platform.domains` setting (refreshed by
 * src/lib/tenancy/platform-domains.ts at most every 30 s). Until that setting exists — a new installation,
 * or a script — the environment's PLATFORM_DOMAIN is the one domain, and primary.
 *
 * Plain: no database, so the proxy, host classification and client-safe code can all read it.
 */

export type PlatformDomainEntry = {
  domain: string;
  primary: boolean;
  addedAt: string;
  /** A staff id, or "environment" for the one PLATFORM_DOMAIN named before any was added here. */
  addedBy: string;
  /** The last DNS check, and whether it found the domain pointing at this installation. */
  checkedAt: string | null;
  working: boolean;
  /** What the last check said, in words. */
  checkNote: string | null;
};

export const normaliseDomain = (raw: string | null | undefined): string =>
  String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.$/, "");

/** A domain the platform may answer on: two labels or more of letters, digits and hyphens (or localhost). */
export function validPlatformDomain(domain: string): boolean {
  if (domain === "localhost") return true;
  if (domain.length > 200) return false;
  return /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/.test(domain);
}

/** The environment's domain: the primary until the control plane names one. */
export const ENV_PLATFORM_DOMAIN = normaliseDomain(process.env.PLATFORM_DOMAIN ?? "localhost") || "localhost";

type State = { entries: PlatformDomainEntry[] | null; loadedAt: number };
const KEY = Symbol.for("deskzo.platform-domains");
const holder = globalThis as { [KEY]?: State };
const state: State = (holder[KEY] ??= { entries: null, loadedAt: 0 });

function envEntry(): PlatformDomainEntry {
  return { domain: ENV_PLATFORM_DOMAIN, primary: true, addedAt: new Date(0).toISOString(), addedBy: "environment", checkedAt: null, working: true, checkNote: null };
}

/** Every platform domain, the primary first. */
export function platformDomainEntries(): PlatformDomainEntry[] {
  const entries = state.entries?.length ? state.entries : [envEntry()];
  return [...entries].sort((a, b) => Number(b.primary) - Number(a.primary));
}

/** The primary platform domain: where links, mail and new addresses point. */
export function platformDomain(): string {
  return platformDomainEntries()[0]!.domain;
}

/** Every domain the platform answers on, longest first (so a.example.com is matched before example.com). */
export function platformDomains(): string[] {
  return platformDomainEntries()
    .map((e) => e.domain)
    .sort((a, b) => b.length - a.length);
}

/** The setting's text, read as entries — or null when it is missing or not a usable list (one primary, valid names). */
export function parseDomainSetting(text: string | null | undefined): PlatformDomainEntry[] | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as unknown;
    if (!Array.isArray(raw)) return null;
    const entries: PlatformDomainEntry[] = [];
    for (const r of raw) {
      if (!r || typeof r !== "object") continue;
      const v = r as Record<string, unknown>;
      const domain = normaliseDomain(typeof v.domain === "string" ? v.domain : "");
      if (!validPlatformDomain(domain) || entries.some((e) => e.domain === domain)) continue;
      entries.push({
        domain,
        primary: v.primary === true,
        addedAt: typeof v.addedAt === "string" ? v.addedAt : new Date(0).toISOString(),
        addedBy: typeof v.addedBy === "string" ? v.addedBy : "unknown",
        checkedAt: typeof v.checkedAt === "string" ? v.checkedAt : null,
        working: v.working === true,
        checkNote: typeof v.checkNote === "string" ? v.checkNote : null,
      });
    }
    if (entries.filter((e) => e.primary).length !== 1) return null;
    return entries;
  } catch {
    return null;
  }
}

/** Only for src/lib/tenancy/platform-domains.ts, after reading or saving the setting. */
export function setPlatformDomainEntries(entries: PlatformDomainEntry[] | null, at = Date.now()): void {
  state.entries = entries;
  state.loadedAt = at;
}

/** After a failed read: keep the domains, and read again in `retryMs`. */
export function retryPlatformDomainsSoon(retryMs: number, refreshMs: number): void {
  state.loadedAt = Date.now() - refreshMs + retryMs;
}

export function platformDomainsLoadedAt(): number {
  return state.loadedAt;
}
