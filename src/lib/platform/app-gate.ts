import { createHmac } from "node:crypto";
import { controlDb } from "@/lib/platform/control-db";
import { dbServersServedBy } from "@/lib/platform/db-servers";
import { CloudflareError, cloudflareCall, cloudflareConfig, type CloudflareConfig } from "@/lib/platform/cloudflare-hostnames";
import { openForPlatform } from "@/lib/platform/kek";
import { platformDomains } from "@/lib/tenancy/domain-state";

/**
 * A database server's own HTTPS proxy, its "gate" (owner, 3 Dec 2026: "main server pe koi farak na pade"): the agent
 * there (1.7+) serves the workspaces whose code runs there itself, so a workspace whose address points at that server
 * never passes through the CRM's. This file points those addresses there on Cloudflare, and back.
 *
 *   · Proof first. The agent asks for work from its public address; the CRM then asks that address over plain HTTP
 *     for `/.well-known/deskzo-gate`, which the gate answers with a code made from the server's Postgres login's
 *     password (`gateProofOf`) — which only that server's root and this CRM hold. Only an address that answers it is
 *     ever put in DNS: a closed firewall or a gate that isn't running moves nothing.
 *   · Then the records: for each workspace the gate says it serves (agent 1.7.1+), an A record per platform domain on
 *     the Cloudflare zone (`<slug>.<domain>` → that address), proxied as the domain's `*.` record is, and tagged in its
 *     comment (`deskzo-gate:<server>:<workspace>`) — the only records this file ever changes or deletes. A name with
 *     a record of somebody else's is left alone and the console says so.
 *   · Back by itself: a gate that hasn't proved itself for five minutes has its records deleted, and so has a workspace
 *     whose code leaves the server; the CRM's own server then serves them again, over the private network. Switching
 *     workspaces' code off on the server deletes them first (`clearGateRecords`), and refuses if Cloudflare can't.
 *
 * Once a minute per server, on the agent's ask (src/app/api/platform/app-servers/work), one process at a time. The
 * zone and its token are the ones Settings › Custom domains already holds; the token also needs Zone › DNS › Edit.
 * Custom domains of a workspace (erp.acme.com) still reach the CRM's server, through Cloudflare's fallback origin.
 */

const CHECK_EVERY_MS = 55_000;
/** A gate that hasn't proved itself for this long has its records deleted. */
export const GATE_FRESH_MS = 5 * 60_000;
const PROBE_TIMEOUT_MS = 5_000;
const TAG = "deskzo-gate:";

export const gateProofOf = (password: string) => createHmac("sha256", password).update("deskzo gate v1").digest("base64url");
const passwordOf = (url: string) => decodeURIComponent(new URL(url).password);

/** An address on the internet: not private, loopback, link-local, shared (CGNAT), multicast or reserved. */
export function publicIpv4(ip: string | null | undefined): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip ?? "");
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((x) => x > 255)) return false;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  return true;
}

/** Whether the gate answers at that address with the code only that server can make. */
export async function gateAnswers(ip: string, password: string): Promise<boolean> {
  if (!publicIpv4(ip)) return false;
  try {
    const res = await fetch(`http://${ip}/.well-known/deskzo-gate`, { redirect: "manual", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), headers: { "user-agent": "deskzo-crm" } });
    return res.ok && (await res.text()).trim() === gateProofOf(password);
  } catch {
    return false;
  }
}

/**
 * What the gate's records are, for the console. `held`: some record may still be on Cloudflare (one was made and not
 * known deleted since), so switching off must reach Cloudflare first.
 */
export type GateDns = { pointed: string[]; note: string | null; at: string; held?: boolean };

export function gateDnsOf(v: unknown): GateDns | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const pointed = Array.isArray(o.pointed) ? o.pointed.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
  return { pointed, note: typeof o.note === "string" ? o.note.slice(0, 400) : null, at: typeof o.at === "string" ? o.at : "", held: o.held === true || pointed.length > 0 };
}

type DnsRecord = { id: string; type: string; name: string; content: string; proxied?: boolean; comment?: string | null };

const zoneNames = new Map<string, string>();
async function zoneName(cfg: CloudflareConfig): Promise<string> {
  const known = zoneNames.get(cfg.zoneId);
  if (known) return known;
  const zone = await cloudflareCall<{ name?: string }>(cfg, "GET", "");
  const name = String(zone?.name ?? "").toLowerCase();
  if (!name) throw new CloudflareError("Cloudflare didn't say which domain the zone is.");
  zoneNames.set(cfg.zoneId, name);
  return name;
}

const named = (cfg: CloudflareConfig, name: string) => cloudflareCall<DnsRecord[]>(cfg, "GET", `/dns_records?name=${encodeURIComponent(name)}&per_page=50`);

/** Cloudflare's refusal in words staff can act on. */
function noteOf(err: unknown, zone: string | null): string {
  if (err instanceof CloudflareError && (err.status === 401 || err.status === 403)) {
    return `Cloudflare refused to change DNS: its token (Settings › Custom domains) needs Zone › DNS › Edit${zone ? ` on ${zone}` : ""}.`;
  }
  return err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300);
}

/**
 * The records for this server's workspaces, as they should be: `ip` and the names the gate serves, or none at all
 * (`ip` null). Changes only records it tagged. What is pointed after, and anything worth saying.
 */
export async function pointGateRecords(serverId: string, ip: string | null, serves: ReadonlySet<string>): Promise<Omit<GateDns, "at" | "held"> & { failed?: boolean }> {
  const cfg = await cloudflareConfig();
  if (!cfg) return { pointed: [], note: ip && serves.size ? "Cloudflare isn't connected (Settings › Custom domains): point the addresses at this server by hand." : null };
  let zone: string | null = null;
  try {
    zone = await zoneName(cfg);
    const z = zone;
    const domains = platformDomains().filter((d) => d === z || d.endsWith(`.${z}`));
    const want = new Map<string, string>();
    if (ip) {
      const rows = await controlDb().tenant.findMany({ where: { appServerId: serverId, dbServerId: { in: await dbServersServedBy(serverId) }, appPort: { not: null }, status: { not: "DEPROVISIONED" } }, select: { id: true, slug: true } });
      for (const t of rows) for (const d of domains) if (serves.has(`${t.slug}.${d}`)) want.set(`${t.slug}.${d}`, t.id);
    }
    const mine = await cloudflareCall<DnsRecord[]>(cfg, "GET", `/dns_records?type=A&per_page=500&comment.startswith=${encodeURIComponent(`${TAG}${serverId}:`)}`);
    const pointed: string[] = [];
    const notes: string[] = [];
    const have = new Set<string>();
    for (const r of mine ?? []) {
      if (!r.comment?.startsWith(`${TAG}${serverId}:`)) continue; // only ours, whatever the filter returned
      const name = r.name.toLowerCase();
      if (!ip || !want.has(name) || have.has(name)) {
        await cloudflareCall(cfg, "DELETE", `/dns_records/${encodeURIComponent(r.id)}`);
        continue;
      }
      have.add(name);
      if (r.content !== ip) await cloudflareCall(cfg, "PATCH", `/dns_records/${encodeURIComponent(r.id)}`, { content: ip });
      pointed.push(name);
    }
    const proxiedOf = new Map<string, boolean>();
    for (const [name, tenantId] of want) {
      if (have.has(name)) continue;
      const others = await named(cfg, name);
      if ((others ?? []).length) {
        notes.push(`${name} already has a DNS record of its own: left as it is.`);
        continue;
      }
      // Proxied as the domain's own *. record is, so the address behaves as it did through the CRM's server.
      const domain = name.slice(name.indexOf(".") + 1);
      if (!proxiedOf.has(domain)) proxiedOf.set(domain, (await named(cfg, `*.${domain}`)).some((r) => r.proxied === true));
      const proxied = proxiedOf.get(domain)!;
      await cloudflareCall(cfg, "POST", "/dns_records", { type: "A", name, content: ip, proxied, ttl: proxied ? 1 : 60, comment: `${TAG}${serverId}:${tenantId}` });
      pointed.push(name);
    }
    return { pointed: pointed.sort(), note: notes.length ? notes.slice(0, 3).join(" ") : null };
  } catch (err) {
    return { pointed: [], note: noteOf(err, zone), failed: true };
  }
}

/**
 * Before workspaces' code is switched off on a server: its records deleted, so nobody is sent to a gate about to go.
 * Throws when Cloudflare can't — the caller then refuses.
 */
export async function clearGateRecords(serverId: string): Promise<void> {
  const s = await controlDb().dbServer.findUnique({ where: { id: serverId }, select: { gateDns: true } });
  const done = await pointGateRecords(serverId, null, new Set());
  // A server none of whose addresses was ever pointed may go whatever Cloudflare says (a token without DNS rights).
  if (done.failed && gateDnsOf(s?.gateDns)?.held) throw new CloudflareError(done.note ?? "Cloudflare couldn't be asked.");
  await controlDb()
    .dbServer.update({ where: { id: serverId }, data: { gateDns: { pointed: [], note: null, at: new Date().toISOString(), held: !!done.failed && !!gateDnsOf(s?.gateDns)?.held } } })
    .catch(() => {});
}

/**
 * One look at a server's gate: proof at the address its agent asked from (`caller`) or the one it proved itself at
 * before, then its records. At most once a minute per server; `force` for a change staff just made.
 */
export async function syncGate(serverId: string, caller: string | null, options: { force?: boolean; now?: number } = {}): Promise<void> {
  const now = options.now ?? Date.now();
  const db = controlDb();
  const took = await db.dbServer.updateMany({
    where: { id: serverId, ...(options.force ? {} : { OR: [{ gateCheckedAt: null }, { gateCheckedAt: { lt: new Date(now - CHECK_EVERY_MS) } }] }) },
    data: { gateCheckedAt: new Date(now) },
  });
  if (!took.count) return;
  const s = await db.dbServer.findUnique({ where: { id: serverId }, select: { appEnabled: true, provisionerCipher: true, appStatus: true, gateIp: true, gateSeenAt: true, gateDns: true } });
  if (!s) return;
  let { gateIp, gateSeenAt } = s;
  const serves = gateHostsOf(s.appStatus);
  if (s.appEnabled && s.provisionerCipher && serves.size) {
    const password = passwordOf(openForPlatform("db-server", s.provisionerCipher));
    for (const ip of [...new Set([caller, s.gateIp].filter((x): x is string => publicIpv4(x)))]) {
      if (await gateAnswers(ip, password)) {
        gateIp = ip;
        gateSeenAt = new Date(now);
        break;
      }
    }
  }
  const ready = s.appEnabled && !!gateIp && !!gateSeenAt && now - gateSeenAt.getTime() < GATE_FRESH_MS;
  const { failed, ...dns } = await pointGateRecords(serverId, ready ? gateIp : null, serves);
  // Cloudflare refused: what was there may still be. Otherwise exactly what is pointed now.
  const held = failed ? !!gateDnsOf(s.gateDns)?.held : dns.pointed.length > 0;
  await db.dbServer.update({ where: { id: serverId }, data: { gateIp, gateSeenAt, gateDns: { ...dns, at: new Date(now).toISOString(), held } } });
}

/** The addresses the gate said it serves, in the status its agent sent (1.7.1+). */
export function gateHostsOf(status: unknown): Set<string> {
  const gate = status && typeof status === "object" ? (status as { gate?: unknown }).gate : null;
  const hosts = gate && typeof gate === "object" ? (gate as { hosts?: unknown }).hosts : null;
  return new Set((Array.isArray(hosts) ? hosts : []).filter((h): h is string => typeof h === "string" && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)).slice(0, 1000));
}
