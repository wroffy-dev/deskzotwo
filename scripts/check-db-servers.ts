/**
 * Database servers of ours for workspaces' databases (src/lib/platform/db-servers.ts): which addresses are taken, where
 * the agent enrolls, and — with CHECK_PG_URL, a superuser's address on a scratch Postgres — connecting as a
 * provisioner: one that may, one that may not create databases and roles, a wrong password, nobody there.
 *
 *   npx tsx scripts/check-db-servers.ts
 *   CHECK_PG_URL=postgresql://postgres:…@127.0.0.1:55432/postgres npx tsx scripts/check-db-servers.ts
 */
import { directClient } from "../src/lib/tenancy/direct-client";
import { enrollUrl, privateIpv4, probeDbServer } from "../src/lib/platform/db-servers";
import { setPlatformDomainEntries } from "../src/lib/tenancy/domain-state";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok || detail === undefined ? "" : ` — got ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

async function refusal(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

async function main() {
  console.log("Private addresses only");
  for (const ip of ["10.0.1.4", "172.16.0.4", "172.31.255.1", "192.168.3.9"]) check(`${ip} taken`, privateIpv4(ip));
  for (const ip of ["4.213.32.104", "172.32.0.1", "172.15.0.1", "192.169.0.1", "127.0.0.1", "10.0.0.256", "db.example.com", "10.0.0", ""]) check(`${ip || "(empty)"} refused`, !privateIpv4(ip));

  console.log("Where the agent enrolls");
  // The primary domain as the CRM keeps it (Settings › Domains), not the environment's, which is read at start.
  const primary = (domain: string) =>
    setPlatformDomainEntries([{ domain, primary: true, addedAt: new Date(0).toISOString(), addedBy: "check", checkedAt: null, working: true, checkNote: null }]);
  delete process.env.PLATFORM_PORT;
  primary("deskzo.example");
  check("www. on the public site's domain, over HTTPS", enrollUrl() === "https://www.deskzo.example/api/platform/db-servers/enroll", enrollUrl());
  primary("www.deskzo.example");
  check("a www. domain kept as it is", enrollUrl() === "https://www.deskzo.example/api/platform/db-servers/enroll", enrollUrl());

  const superUrl = process.env.CHECK_PG_URL?.trim();
  if (!superUrl) {
    console.log("Connecting: skipped (set CHECK_PG_URL to a scratch Postgres's superuser address)");
  } else {
    console.log("Connecting as the provisioner");
    const admin = directClient(superUrl, { max: 1 });
    const pass = "Chk_" + Math.random().toString(36).slice(2) + "abcdefghijklmnop";
    try {
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS chk_provisioner`);
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS chk_plain`);
      await admin.$executeRawUnsafe(`CREATE ROLE chk_provisioner LOGIN CREATEDB CREATEROLE PASSWORD '${pass}'`);
      await admin.$executeRawUnsafe(`CREATE ROLE chk_plain LOGIN PASSWORD '${pass}'`);
      const base = new URL(superUrl);
      const as = (user: string, password: string, port = base.port) => `postgresql://${user}:${password}@${base.hostname}:${port}/postgres`;

      const ok = await probeDbServer(as("chk_provisioner", pass)).then((v) => v, (e: Error) => e);
      check("a provisioner that may create databases and roles is READY", !(ok instanceof Error) && /^\d+/.test(ok.version), ok instanceof Error ? ok.message : ok);
      const plain = await refusal(() => probeDbServer(as("chk_plain", pass)));
      check("a login that may not is refused, saying so", /may not create databases and roles/.test(plain), plain);
      const wrong = await refusal(() => probeDbServer(as("chk_provisioner", pass + "x")));
      check("a wrong password says to enroll again", /refused the login/.test(wrong), wrong);
      const nobody = await refusal(() => probeDbServer(as("chk_provisioner", pass, "1")));
      check("nobody there names the private network and the firewall", /VNet peering/.test(nobody) && /firewall/.test(nobody), nobody);
    } finally {
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS chk_provisioner`).catch(() => {});
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS chk_plain`).catch(() => {});
      await admin.$disconnect();
    }
  }

  console.log(failed ? `\n${failed} failed` : "\nAll passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
