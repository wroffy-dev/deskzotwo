import { lookup } from "node:dns/promises";
import { platformKeyFingerprint } from "@/lib/platform/kek";
import { ConsoleRefused } from "@/lib/platform/refused";
import { normaliseDomain, platformDomainEntries, validPlatformDomain, type PlatformDomainEntry } from "@/lib/tenancy/domain-state";
import { protocolFor } from "@/lib/tenancy/host";
import { refreshPlatformDomains, savePlatformDomains } from "@/lib/tenancy/platform-domains";
import { forgetRegistry } from "@/lib/tenancy/registry";

/**
 * Settings › Domains (owner, 30 Nov 2026): the domains the platform answers on, and which is primary.
 *
 *   · There is always exactly one primary. It can't be removed; another domain becomes primary first.
 *   · A domain becomes primary only once a check has found it working: www.<domain> answers as this
 *     installation (its platform-key fingerprint, /api/platform/domain-check), and a made-up name under it
 *     (deskzo-check.<domain>) resolves to the same address — the wildcard every workspace needs.
 *   · Every domain on the list is served at once: <slug>.<domain> is that workspace, under each domain. Links,
 *     mail and new addresses use the primary. Taking a domain off stops it answering.
 *
 * Changes reach every server within 30 s (src/lib/tenancy/platform-domains.ts) — no restart.
 */

export type PlatformDomainRow = PlatformDomainEntry & { records: { name: string; type: "A"; note: string }[] };

/** The page: every domain, the primary first, with the records each needs. */
export async function platformDomainsList(): Promise<PlatformDomainRow[]> {
  await refreshPlatformDomains({ force: true });
  return platformDomainEntries().map((e) => ({
    ...e,
    records: [
      { name: e.domain, type: "A" as const, note: "the public site and signup (and www.)" },
      { name: `*.${e.domain}`, type: "A" as const, note: "every workspace, admin., cms., partners." },
    ],
  }));
}

function current(): PlatformDomainEntry[] {
  return platformDomainEntries().map((e) => ({ ...e }));
}

export async function addPlatformDomain(input: string, by: string): Promise<PlatformDomainEntry> {
  await refreshPlatformDomains({ force: true });
  const domain = normaliseDomain(input);
  if (!validPlatformDomain(domain) || domain === "localhost") throw new ConsoleRefused("Enter a domain like deskzo.com or deskzo.example.com — no https:// and no path.");
  const list = current();
  if (list.some((e) => e.domain === domain)) throw new ConsoleRefused(`${domain} is on the list already.`);
  if (list.length >= 5) throw new ConsoleRefused("Five domains at most. Take an old one off first.");
  const entry: PlatformDomainEntry = { domain, primary: false, addedAt: new Date().toISOString(), addedBy: by, checkedAt: null, working: false, checkNote: null };
  await savePlatformDomains([...list, entry], by);
  forgetRegistry();
  return entry;
}

async function ipsOf(name: string): Promise<string[]> {
  try {
    // The system's resolver, as a browser would reach the name (hosts file included).
    return [...new Set((await lookup(name, { all: true, family: 4 })).map((a) => a.address))].sort();
  } catch {
    return [];
  }
}

/** What www.<domain> says it is: this installation's fingerprint, or why not. */
async function answersAsUs(domain: string): Promise<{ ok: boolean; note: string }> {
  const ours = platformKeyFingerprint();
  const port = process.env.PLATFORM_PORT?.trim() ? `:${process.env.PLATFORM_PORT.trim()}` : "";
  const host = `www.${domain}${port}`;
  const url = `${protocolFor(host)}://${host}/api/platform/domain-check`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "manual", cache: "no-store" });
    if (!res.ok) return { ok: false, note: `www.${domain} answered ${res.status}, not as this installation.` };
    const body = (await res.json().catch(() => null)) as { fingerprint?: unknown } | null;
    if (!ours || body?.fingerprint !== ours) return { ok: false, note: `www.${domain} answers, but it is another server.` };
    return { ok: true, note: `www.${domain} answers as this installation.` };
  } catch (err) {
    const why = err instanceof Error && err.name === "TimeoutError" ? "did not answer in 20 seconds" : "could not be reached";
    return { ok: false, note: `www.${domain} ${why} — check its DNS record points at this server, and that ports 80 and 443 are open.` };
  }
}

/** Checks a domain now and records the result: working only when both the site and the wildcard reach this server. */
export async function checkPlatformDomain(input: string, by: string): Promise<PlatformDomainEntry> {
  await refreshPlatformDomains({ force: true });
  const domain = normaliseDomain(input);
  const list = current();
  const entry = list.find((e) => e.domain === domain);
  if (!entry) throw new ConsoleRefused("That domain is not on the list.");
  const site = await answersAsUs(domain);
  let working = site.ok;
  let note = site.note;
  if (site.ok && domain !== "localhost") {
    const [www, wildcard] = await Promise.all([ipsOf(`www.${domain}`), ipsOf(`deskzo-check.${domain}`)]);
    if (!wildcard.length) {
      working = false;
      note = `The site works, but *.${domain} has no DNS record yet — workspaces would not be found.`;
    } else if (www.length && wildcard.join() !== www.join()) {
      working = false;
      note = `*.${domain} points at ${wildcard.join(", ")}, not at this server (${www.join(", ")}).`;
    } else {
      note = `Working: the site and every workspace address under ${domain} reach this server.`;
    }
  }
  entry.working = working;
  entry.checkedAt = new Date().toISOString();
  entry.checkNote = note;
  await savePlatformDomains(list, by);
  return entry;
}

/** Makes a working domain the primary. The old primary stays on the list, answering, until taken off. */
export async function makePlatformDomainPrimary(input: string, by: string): Promise<void> {
  await refreshPlatformDomains({ force: true });
  const domain = normaliseDomain(input);
  const list = current();
  const entry = list.find((e) => e.domain === domain);
  if (!entry) throw new ConsoleRefused("That domain is not on the list.");
  if (entry.primary) throw new ConsoleRefused(`${domain} is the primary already.`);
  const fresh = entry.checkedAt && Date.now() - new Date(entry.checkedAt).getTime() < 24 * 3600_000;
  if (!entry.working || !fresh) throw new ConsoleRefused(`Check ${domain} first — it becomes primary only once a check in the last day found it working.`);
  for (const e of list) e.primary = e.domain === domain;
  await savePlatformDomains(list, by);
  forgetRegistry();
}

/** Takes a domain off the list: it stops answering. Never the primary, never the last. */
export async function removePlatformDomain(input: string, by: string): Promise<void> {
  await refreshPlatformDomains({ force: true });
  const domain = normaliseDomain(input);
  const list = current();
  const entry = list.find((e) => e.domain === domain);
  if (!entry) throw new ConsoleRefused("That domain is not on the list.");
  if (entry.primary) throw new ConsoleRefused(`${domain} is the primary. Make another working domain primary first, then take this one off.`);
  await savePlatformDomains(
    list.filter((e) => e.domain !== domain),
    by,
  );
  forgetRegistry();
}
