/**
 * SSL on a database address, for the tools that don't read it the way the CRM does.
 *
 * The CRM itself connects through node-postgres, which reads `sslmode` from the address: a managed database's
 * (src/lib/platform/db-servers.ts `saveManagedDbServer`) says `verify-full` — encrypted, and its certificate checked
 * against the public certificate authorities and its name — and node-postgres does exactly that.
 *
 * pg_dump and pg_restore (libpq) take it from PGSSLMODE, and check a certificate only with a root certificate file on
 * the server; Prisma's command line (migrations) knows only disable, prefer and require. Both are given `require`:
 * encrypted. The CRM's own connections to the same server check its certificate each time.
 */

/** The mode for libpq and Prisma's command line: null when the address asks for none. */
export function sslModeForTools(url: string): string | null {
  let mode: string | null;
  try {
    mode = new URL(url).searchParams.get("sslmode");
  } catch {
    return null;
  }
  if (!mode || mode === "disable") return null;
  return mode === "prefer" ? "prefer" : "require";
}

/** The address as Prisma's command line takes it: its sslmode one it knows. */
export function forPrismaCli(url: string): string {
  const mode = sslModeForTools(url);
  if (!mode) return url;
  const u = new URL(url);
  u.searchParams.set("sslmode", mode);
  u.searchParams.delete("uselibpqcompat");
  return u.toString();
}

/** The SSL settings of an address (sslmode, sslrootcert…), to carry onto another address on the same server. */
export function sslParams(url: string): [string, string][] {
  try {
    return [...new URL(url).searchParams].filter(([k]) => k.startsWith("ssl") || k === "uselibpqcompat");
  } catch {
    return [];
  }
}
