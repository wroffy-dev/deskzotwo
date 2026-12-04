/**
 * check:app-servers — workspaces' code on a database server of ours (src/lib/platform/app-servers.ts).
 *
 *   · who may ask what to run there: only that server, signed, its clock right; what it is told, and what never leaves;
 *   · a workspace's code put there and brought back, its port, what is refused; off brings everything back;
 *   · what the HTTPS proxy is told: there only while the server was heard from, whole, and its container healthy;
 *   · a restore refused while its code is there; the relay lets in its own list and nobody else.
 *
 * On a scratch control plane in DATABASE_URL's local Postgres, dropped at the end.
 *
 *   DATABASE_URL=postgresql://postgres:…@127.0.0.1:5432/postgres PLATFORM_MASTER_KEY=… npx tsx scripts/check-app-servers.ts
 */
import "dotenv/config";
import { execSync } from "node:child_process";
import net from "node:net";
import { directClient } from "../src/lib/tenancy/direct-client";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
process.env.REFERENCE_DATABASE_URL = "";
for (const k of ["STORAGE_AZURE_CONNECTION_STRING", "STORAGE_AZURE_CONTAINER_URL", "STORAGE_AZURE_SAS", "STORAGE_DIR", "RECORDINGS_DIR"]) delete process.env[k];

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
const refusal = (work: () => Promise<unknown>) =>
  work().then(
    () => "",
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );
const CONTROL = "dzchk_app_control";
const PASSWORD = "Pr0visioner-Password_" + "x".repeat(20);

async function main() {
  const first = process.env.DATABASE_URL;
  if (!first || !process.env.PLATFORM_MASTER_KEY) throw new Error("DATABASE_URL (a local Postgres superuser's) and PLATFORM_MASTER_KEY are needed.");
  if (!["127.0.0.1", "localhost"].includes(new URL(first).hostname)) throw new Error("A local Postgres only: its scratch database is made and dropped.");
  const at = (name: string) => {
    const u = new URL(first);
    u.pathname = `/${name}`;
    u.search = "";
    return u.toString();
  };
  const admin = directClient(at("postgres"), { max: 1 });
  let close: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${CONTROL}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: at(CONTROL) }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = at(CONTROL);
    process.env.PLATFORM_PROVISIONER_URL = at("postgres");
    const { controlDb, closeControlDb } = await import("../src/lib/platform/control-db");
    close = closeControlDb;
    const { sealForPlatform, sealForTenant } = await import("../src/lib/platform/kek");
    const apps = await import("../src/lib/platform/app-servers");
    const { workspaceHosts, appServersForAgent } = await import("../src/lib/platform/workspace-hosts");
    const { forgetRegistry } = await import("../src/lib/tenancy/registry");
    const { setPlatformDomainEntries } = await import("../src/lib/tenancy/domain-state");
    const control = controlDb();
    setPlatformDomainEntries([{ domain: "deskzo.example", primary: true, addedAt: new Date(0).toISOString(), addedBy: "check", checkedAt: null, working: true, checkNote: null }]);

    const server = (name: string, host: string, password: string) =>
      control.dbServer.create({
        // Each on a server of ours, its agent enrolled: a managed database (no adminServerId) never runs code.
        data: { name, adminServerId: `srv-${host}`, host, port: 5432, status: "READY", enrolledAt: new Date(), provisionerCipher: sealForPlatform("db-server", `postgresql://p:${encodeURIComponent(password)}@${host}:5432/postgres`) },
        select: { id: true },
      });
    const us = (await server("US DB", "10.2.0.4", PASSWORD)).id;
    const uk = (await server("UK DB", "10.3.0.4", PASSWORD + "other")).id;
    const tenant = async (slug: string, dbServerId: string | null, extra: object = {}) => {
      const id = `chk-${slug}`;
      const dbUrlCipher = sealForTenant(id, "db-url", `postgresql://w:w@10.2.0.4:5432/w_${slug}`);
      await control.tenant.create({ data: { id, slug, name: slug, status: "ACTIVE", dbName: `w_${slug}`, dbRole: `w_${slug}`, dbUrlCipher, keyBundleCipher: "x", dbServerId, ...extra } });
      return id;
    };
    const acme = await tenant("acme", us);
    const beta = await tenant("beta", us);
    const own = await tenant("own", null);
    const held = await tenant("held", us, { status: "SUSPENDED" });
    const root = await tenant("root", us, { isDefault: true });
    const row = (id: string) => control.tenant.findUniqueOrThrow({ where: { id }, select: { appServerId: true, appPort: true } });
    const ask = (over: { host?: string; at?: string; password?: string; body?: string; signed?: string; sign?: string } = {}, now = Date.now()) => {
      const host = over.host ?? "10.2.0.4";
      const when = over.at ?? String(Math.floor(now / 1000));
      const body = over.body ?? JSON.stringify({ status: null });
      return apps.appWork({ host, at: when, sign: over.sign ?? apps.signWork(over.password ?? PASSWORD, when, host, over.signed ?? body), body }, now);
    };
    const IMAGE = "0123456789ab";
    const status = (over: object = {}) => ({ image: IMAGE, relay: true, error: null, workspaces: [], ...over });
    const say = (s: object, now = Date.now()) => ask({ body: JSON.stringify({ status: s }) }, now);

    section("Who may ask");
    const before = Date.now();
    ok("a server not switched on is told nothing", JSON.stringify(await ask()) === JSON.stringify({ enabled: false, workspaces: [], env: {}, databaseNames: [], mainOnly: [] }));
    ok("nor remembered as heard from", (await control.dbServer.findUniqueOrThrow({ where: { id: us } })).appSeenAt === null);
    ok("switched on before the storage box is set up (nothing goes there yet)", (await refusal(() => apps.setAppServer(us, true))) === "");
    await apps.setAppServer(us, false);
    const BOX = `DefaultEndpointsProtocol=https;AccountName=check;AccountKey=${Buffer.alloc(32, 1).toString("base64")};EndpointSuffix=core.windows.net`;
    process.env.STORAGE_AZURE_CONNECTION_STRING = BOX;
    await control.dbServer.update({ where: { id: us }, data: { status: "UNREACHABLE" } });
    ok("nor one that isn't READY", /isn't ready/.test(await refusal(() => apps.setAppServer(us, true))));
    await control.dbServer.update({ where: { id: us }, data: { status: "READY" } });
    await apps.setAppServer(us, true);
    for (const [label, over] of [
      ["a wrong password", { password: "wrong" }],
      ["another server's password", { password: PASSWORD + "other" }],
      ["another server's address", { host: "10.3.0.4" }],
      ["a public address", { host: "4.213.32.104" }],
      ["a body other than the one signed", { signed: "{}" }],
      ["no signature", { sign: "" }],
      ["a clock that isn't a number", { at: "soon" }],
    ] as const)
      ok(`${label} is refused`, /Not a server of ours/.test(await refusal(() => ask(over))));
    ok("one signed ten minutes ago is refused", /clock/.test(await refusal(() => ask({ at: String(Math.floor(before / 1000) - 600) }))));
    ok("one signed right, not JSON, is refused", /JSON/.test(await refusal(() => ask({ body: "hello" }))));

    section("What it is told");
    Object.assign(process.env, {
      PLATFORM_PROVISIONER_URL: "postgresql://p:secret@postgres:5432/postgres",
      DESKZO_INTERNAL_API_SECRET: "s1",
      MARKETING_TICK_SECRET: "s2",
      TLS_ASK_SECRET: "s3",
      POSTGRES_PASSWORD: "s4",
      TENANCY_POOLER_URL: "postgresql://p@pooler:6432/x",
      DESKZO_WORKER: "in-app",
      ZZ_KEPT: "yes",
      ZZ_LINES: "a\nb",
    });
    const told = await say(status());
    ok("the settings a container needs", told.enabled && told.env.ZZ_KEPT === "yes" && told.env.PLATFORM_MASTER_KEY === process.env.PLATFORM_MASTER_KEY && told.env.CONTROL_DATABASE_URL === at(CONTROL));
    const never = ["PLATFORM_PROVISIONER_URL", "DESKZO_INTERNAL_API_SECRET", "MARKETING_TICK_SECRET", "TLS_ASK_SECRET", "POSTGRES_PASSWORD", "TENANCY_POOLER_URL", "DESKZO_WORKER", "PATH", "NODE_OPTIONS", "ZZ_LINES"];
    ok("and never the provisioner's, the ticks', the internal API's", never.every((k) => !(k in told.env)), never.filter((k) => k in told.env));
    ok("the names its containers find at the relay", apps.databaseNames({ DATABASE_URL: "postgresql://a@postgres:5432/x", CONTROL_DATABASE_URL: "postgresql://a@db.example.com:5432/x", REFERENCE_DATABASE_URL: "postgresql://a@localhost:5432/x" }).join() === "postgres");
    ok("nothing to run yet", told.workspaces.length === 0);
    process.env.PLATFORM_PROVISIONER_URL = at("postgres");

    section("A workspace's code put there");
    ok("not one whose database is elsewhere", /move it to another server first/.test(await refusal(() => apps.setWorkspaceApp(own, true))));
    ok("not the first workspace", /stays on the CRM's server/.test(await refusal(() => apps.setWorkspaceApp(root, true))));
    await say(status({ error: "The CRM's Postgres doesn't answer." }));
    ok("not while its server has a problem", /doesn't answer/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    await say(status({ image: null }));
    ok("not before its server has the image", /hasn't got the app's image/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    await say(status({ relay: false }));
    ok("not before it reaches the CRM's Postgres", /can't reach the CRM's Postgres/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    await say(status());
    delete process.env.STORAGE_AZURE_CONNECTION_STRING;
    ok("not without a storage box", /storage box/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    const gone = await tenant("gone", us);
    const noBox = await apps.placeNewWorkspaceApp(gone);
    ok("a new one without a storage box stays here, and says why", !!noBox && "skipped" in noBox && /storage box/.test(noBox.skipped) && (await row(gone)).appServerId === null, noBox);
    await control.tenant.update({ where: { id: gone }, data: { status: "DEPROVISIONED" } });
    process.env.STORAGE_DIR = process.cwd();
    ok("nor with one on this server's disk", /can't be read from another server/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    delete process.env.STORAGE_DIR;
    process.env.STORAGE_AZURE_CONNECTION_STRING = BOX;
    process.env.RECORDINGS_DIR = "/data/rec";
    ok("nor with recordings on this server's disk", /RECORDINGS_DIR/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    delete process.env.RECORDINGS_DIR;
    ok("the console offers it", (await apps.readyAppServers()).has(us) && (await apps.workspaceAppView(acme)).can);
    const both = await Promise.allSettled([apps.setWorkspaceApp(acme, true), apps.setWorkspaceApp(beta, true)]);
    const [a, b] = [await row(acme), await row(beta)];
    ok("two at once get a port each", both.every((r) => r.status === "fulfilled") && a.appServerId === us && b.appServerId === us && a.appPort !== b.appPort && [a.appPort, b.appPort].sort().join() === "3100,3101", { both, a, b });
    ok("not twice", /runs there already/.test(await refusal(() => apps.setWorkspaceApp(acme, true))));
    await control.tenant.update({ where: { id: held }, data: { appServerId: us, appPort: 3200 } });
    const work = await say(status());
    ok("the server is told those, and not one that is suspended", work.workspaces.map((w) => `${w.slug}:${w.port}`).sort().join() === [`acme:${a.appPort}`, `beta:${b.appPort}`].join(), work.workspaces);
    const acmeWork = work.workspaces.find((w) => w.slug === "acme");
    ok("with every address that reaches each, for its own HTTPS proxy", !!acmeWork && acmeWork.hosts.includes("acme.deskzo.example") && acmeWork.hosts.every((h) => /^[a-z0-9.-]+$/.test(h)), acmeWork);
    ok("and the paths that stay on the CRM's server", work.mainOnly.includes("/api/backups/*") && work.mainOnly.includes("/api/platform/*"), work.mainOnly);
    ok("another server is told nothing of them", !(await ask({ host: "10.3.0.4", password: PASSWORD + "other" })).enabled);

    section("What the HTTPS proxy is told");
    const remote = async (now = Date.now()) => (await apps.appRoutes(now)).byTenant.get(acme);
    ok("not ready before its container says it is up", (await remote())?.ready === false && (await remote())?.host === "10.2.0.4");
    const up = (over: object = {}) => status({ workspaces: [{ id: acme, port: a.appPort, image: IMAGE, healthy: true, state: "running", ...over }] });
    await say(up());
    ok("ready, on its image", (await remote())?.ready === true && (await remote())?.image === IMAGE && (await apps.workspaceAppView(acme)).serving, await remote());
    ok("the other one isn't", (await apps.appRoutes()).byTenant.get(beta)?.ready === false);
    ok("not once unhealthy", (await say(up({ healthy: false })), (await remote())?.ready === false));
    ok("not on another port than its own", (await say(up({ port: 3999 })), (await remote())?.ready === false));
    ok("not while its server has a problem", (await say({ ...up(), error: "x" }), (await remote())?.ready === false));
    await say(up());
    ok("not once its server hasn't been heard from for three minutes", (await remote(Date.now() + 4 * 60_000))?.ready === false && (await remote())?.ready === true);
    forgetRegistry();
    const hosts = await workspaceHosts();
    const agent = await appServersForAgent();
    ok("the CRM server's agent gets it with its addresses", hosts.find((h) => h.id === acme)?.remote?.port === a.appPort && hosts.find((h) => h.id === own)?.remote === null && hosts.find((h) => h.id === acme)?.hosts.includes("acme.deskzo.example") === true, hosts);
    ok("and the servers, each with its own token", agent.appServers.length === 1 && agent.appServers[0]!.host === "10.2.0.4" && agent.appServers[0]!.token === apps.imageTokenOf(PASSWORD) && agent.mainOnly.includes("/api/backups/*"), agent);
    // As the agent makes them (src/agent/agent.py `app_mac`), checked there against the same two.
    ok("signed the way the agent signs", apps.imageTokenOf("check") === "bkzGxl-d0LeF8MyacTKHB77_FncYUJfdaoHAksShUQ0" && apps.signWork("check", "1764600000", "10.2.0.4", '{"status": null}') === "KRpG04ncdK9h7JcuL2OMhp2yUeKK97QE3D50_ljnes8");

    section("Redeploying one workspace's container");
    ok("not one whose code runs in the CRM's own app", /redeploying the CRM is what updates it/.test(await refusal(() => apps.redeployWorkspaceApp(own))));
    ok("none asked for yet: none shown, none told", (await apps.workspaceAppView(acme)).redeploy === null && (await say(up())).workspaces.every((w) => !("redeploy" in w)));
    await say({ ...up(), error: "The CRM's Postgres doesn't answer." });
    ok("not while its server has a problem", /doesn't answer/.test(await refusal(() => apps.redeployWorkspaceApp(acme))));
    await say(up());
    const asked = new Date();
    const token = String(asked.getTime());
    ok("asked for: says on which server", (await apps.redeployWorkspaceApp(acme, asked)).name === "US DB");
    const toldAgain = await say(up());
    ok("its agent is told, for that workspace only", toldAgain.workspaces.find((w) => w.id === acme)?.redeploy === token && toldAgain.workspaces.find((w) => w.id === beta)?.redeploy === undefined, toldAgain.workspaces);
    ok("shown as under way until its container says it was made for it", (await apps.workspaceAppView(acme)).redeploy?.done === false);
    ok("not again within two minutes", /under two minutes ago/.test(await refusal(() => apps.redeployWorkspaceApp(acme, new Date(asked.getTime() + 60_000)))));
    await say(up({ redeploy: "12345" }));
    ok("a container made for an older one isn't it", (await apps.workspaceAppView(acme)).redeploy?.done === false);
    await say(up({ redeploy: token, healthy: false }));
    ok("nor one not healthy yet", (await apps.workspaceAppView(acme)).redeploy?.done === false);
    await say(up({ redeploy: "1; rm -rf /" }));
    ok("a malformed one said back is not believed", (await apps.workspaceAppView(acme)).redeploy?.done === false);
    await say(up({ redeploy: token }));
    const redone = await apps.workspaceAppView(acme);
    ok("done once it says so, healthy, and still serving", redone.redeploy?.done === true && redone.serving && redone.redeploy.at.getTime() === asked.getTime(), redone);
    const later = new Date(asked.getTime() + 150_000);
    await apps.redeployWorkspaceApp(acme, later);
    ok("another after two minutes: the agent is told the new one", (await say(up({ redeploy: token }))).workspaces.find((w) => w.id === acme)?.redeploy === String(later.getTime()));
    await control.tenant.update({ where: { id: beta }, data: { appServerId: null, appPort: null } });
    ok("not once its code has come back", /redeploying the CRM/.test(await refusal(() => apps.redeployWorkspaceApp(beta))));
    await control.tenant.update({ where: { id: beta }, data: { appServerId: us, appPort: b.appPort } });

    section("Restores, and back");
    ok("a restore of it is refused", /code runs on another server/.test((await apps.appElsewhere(acme)) ?? ""));
    ok("and one of everything", /code runs on another server/.test((await apps.appElsewhere(null)) ?? ""));
    ok("not of one that is here", (await apps.appElsewhere(own)) === null);
    await apps.setWorkspaceApp(acme, false);
    ok("brought back", (await row(acme)).appServerId === null && (await remote()) === undefined && (await apps.appElsewhere(acme)) === null);
    ok("its last redeploy forgotten with it", (await control.tenant.findUniqueOrThrow({ where: { id: acme }, select: { appRedeployAt: true } })).appRedeployAt === null);
    ok("not twice", /already/.test(await refusal(() => apps.setWorkspaceApp(acme, false))));
    await apps.setWorkspaceApp(acme, true);
    ok("its port is given again", (await row(acme)).appPort === a.appPort);
    const off = await apps.setAppServer(us, false);
    ok("switched off: everything is back", off.back === 3 && (await row(acme)).appServerId === null && (await row(beta)).appPort === null && (await apps.appRoutes()).servers.length === 0, off);
    ok("and its agent is told to stop", !(await say(up())).enabled);
    ok("nothing is ready there", !(await apps.readyAppServers()).has(us) && /isn't set to run/.test((await apps.workspaceAppView(acme)).blocked ?? ""));
    ok("a database server nobody asked about is as it was", (await control.dbServer.findUniqueOrThrow({ where: { id: uk } })).appEnabled === false);

    section("A new workspace on such a server");
    const gamma = await tenant("gamma", us);
    ok("its server doesn't run workspaces' code: nothing", (await apps.placeNewWorkspaceApp(gamma)) === null && (await row(gamma)).appServerId === null);
    ok("its database on the CRM's own: nothing", (await apps.placeNewWorkspaceApp(own)) === null);
    await apps.setAppServer(us, true);
    await say(status({ image: null }));
    const early = await apps.placeNewWorkspaceApp(gamma);
    ok("its server not ready: stays here, and says why", !!early && "skipped" in early && /image/.test(early.skipped) && (await row(gamma)).appServerId === null, early);
    await say(status());
    const placed = await apps.placeNewWorkspaceApp(gamma);
    ok("ready: its code goes there, on a port of its own", !!placed && "placed" in placed && placed.placed === "US DB" && (await row(gamma)).appServerId === us && (await row(gamma)).appPort === 3100, { placed, row: await row(gamma) });
    ok("asked again: nothing", (await apps.placeNewWorkspaceApp(gamma)) === null);
    ok("never the first workspace", (await apps.placeNewWorkspaceApp(root)) === null && (await row(root)).appServerId === null);

    section("A managed database, its code on a server of ours (paired)");
    const dbs = await import("../src/lib/platform/db-servers");
    const AZ = "deskzo-in.postgres.database.azure.com";
    const azure = (await control.dbServer.create({ data: { name: "Azure India", host: AZ, port: 5432, status: "READY", enrolledAt: new Date(), provisionerCipher: sealForPlatform("db-server", `postgresql://a:${encodeURIComponent(PASSWORD)}@${AZ}:5432/postgres?sslmode=verify-full`) }, select: { id: true } })).id;
    const zeta = await tenant("zeta", azure);
    ok("unpaired: its workspace's code stays on the CRM's server, saying how", /pair it with a server of ours/.test(await refusal(() => apps.setWorkspaceApp(zeta, true))) && /pair it/.test((await apps.workspaceAppView(zeta)).blocked ?? "") && !(await apps.readyAppServers()).has(azure));
    ok("it runs no code itself", /Pair it with a server of ours/.test(await refusal(() => apps.setAppServer(azure, true))));
    ok("not paired with a managed database", /server of ours/.test(await refusal(() => apps.setDbCodeServer(azure, azure))));
    ok("a server of ours isn't paired", /is a server of ours/.test(await refusal(() => apps.setDbCodeServer(us, uk))));
    ok("not with one that doesn't run workspaces' code", /isn't set to run/.test(await refusal(() => apps.setDbCodeServer(azure, uk))));
    ok("not with one gone", /server of ours/.test(await refusal(() => apps.setDbCodeServer(azure, "nope"))));
    const paired = await apps.setDbCodeServer(azure, us);
    ok("paired", paired.partner === "US DB" && paired.back === 0 && (await control.dbServer.findUniqueOrThrow({ where: { id: azure } })).codeServerId === us, paired);
    ok("asked again: nothing changes", (await apps.setDbCodeServer(azure, us)).back === 0);
    ok("the console offers its code there, naming where it runs", (await apps.readyAppServers()).get(azure) === "US DB" && (await apps.workspaceAppView(zeta)).can);
    await apps.setWorkspaceApp(zeta, true);
    const z = await row(zeta);
    ok("its code goes to the partner, on a port of its own", z.appServerId === us && z.appPort !== null && z.appPort !== (await row(gamma)).appPort, z);
    ok("not twice", /runs there already/.test(await refusal(() => apps.setWorkspaceApp(zeta, true))));
    ok("the partner's agent is told to run it", (await say(status())).workspaces.some((w) => w.id === zeta && w.port === z.appPort));
    await say(status({ workspaces: [{ id: zeta, port: z.appPort, image: IMAGE, healthy: true, state: "running" }] }));
    const zr = (await apps.appRoutes()).byTenant.get(zeta);
    ok("the HTTPS proxy sends it there once healthy", zr?.host === "10.2.0.4" && zr.port === z.appPort && zr.ready === true, zr);
    const zv = await apps.workspaceAppView(zeta);
    ok("shown as served there", zv.serving && zv.here?.name === "US DB", zv);
    ok("its container can be made again there", (await apps.redeployWorkspaceApp(zeta)).name === "US DB");
    const eta = await tenant("eta", azure);
    const etaPlaced = await apps.placeNewWorkspaceApp(eta);
    ok("a new workspace there: its code goes to the partner by itself", !!etaPlaced && "placed" in etaPlaced && etaPlaced.placed === "US DB" && (await row(eta)).appServerId === us, etaPlaced);
    const sg = (await server("SG DB", "10.4.0.4", PASSWORD + "sg")).id;
    await control.dbServer.update({ where: { id: sg }, data: { appEnabled: true } });
    const moved = await apps.setDbCodeServer(azure, sg);
    ok("paired with another: its workspaces' code comes back first", moved.back === 2 && moved.partner === "SG DB" && (await row(zeta)).appServerId === null && (await row(eta)).appPort === null, moved);
    ok("the old partner runs none of them now", !(await say(status())).workspaces.some((w) => w.id === zeta || w.id === eta) && !(await apps.appRoutes()).byTenant.has(zeta));
    ok("nor says it serves them", (await apps.workspaceAppView(zeta)).here === null);
    await control.tenant.update({ where: { id: zeta }, data: { appServerId: sg, appPort: 3100 } });
    ok("a server running a paired workspace's code can't be removed", /code runs on SG DB/.test(await refusal(() => dbs.removeDbServer(sg))));
    await control.tenant.update({ where: { id: zeta }, data: { appServerId: null, appPort: null } });
    await dbs.removeDbServer(sg);
    ok("removed: the managed database is unpaired, nothing else", (await control.dbServer.findUniqueOrThrow({ where: { id: azure } })).codeServerId === null && /pair it/.test((await apps.workspaceAppView(zeta)).blocked ?? ""));
    await apps.setDbCodeServer(azure, us);
    await apps.setWorkspaceApp(zeta, true);
    const unpaired = await apps.setDbCodeServer(azure, null);
    ok("unpaired: its code comes back", unpaired.back === 1 && unpaired.partner === null && (await row(zeta)).appServerId === null, unpaired);
    ok("its own server's workspaces untouched by all that", (await row(gamma)).appServerId === us);

    section("Its own HTTPS proxy, on Cloudflare (app-gate)");
    const gate = await import("../src/lib/platform/app-gate");
    const { setSetting, setSecret } = await import("../src/lib/platform/settings");
    // As the agent makes it (src/agent/agent.py: app_mac(password, "deskzo gate v1")).
    ok("its proof made the way the agent makes it", gate.gateProofOf("check") === "vt3c4GSMMczkGqfSZForuZCutUC9_IQjYtPgWEECD-c");
    ok("only an address on the internet is probed", gate.publicIpv4("4.213.32.104") && !["10.0.1.4", "172.16.0.4", "192.168.1.1", "127.0.0.1", "100.64.0.1", "169.254.1.1", "0.0.0.0", "224.0.0.1", "300.1.1.1", "", null].some((x) => gate.publicIpv4(x)));
    // A Cloudflare zone and a gate, in this process: fetch answers for both.
    type Rec = { id: string; type: string; name: string; content: string; proxied?: boolean; ttl?: number; comment?: string | null };
    let records: Rec[] = [];
    let nextId = 1;
    const answering = new Map<string, string>(); // address → what its gate says
    const calls: string[] = [];
    let cfRefuse = 0;
    const realFetch = globalThis.fetch;
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.protocol === "http:" && url.pathname === "/.well-known/deskzo-gate") {
        const said = answering.get(url.hostname);
        if (said === undefined) throw new TypeError("fetch failed");
        return new Response(said, { status: 200 });
      }
      if (url.hostname !== "api.cloudflare.com") return realFetch(input, init);
      calls.push(`${method} ${url.pathname.replace(/^\/client\/v4\/zones\/[^/]+/, "")}`);
      if (cfRefuse) return reply(cfRefuse, { success: false, errors: [{ code: 10000, message: "Authentication error" }] });
      const path = url.pathname.replace(/^\/client\/v4\/zones\/[^/]+/, "");
      if (path === "" && method === "GET") return reply(200, { success: true, result: { name: "deskzo.example" } });
      if (path === "/dns_records" && method === "GET") {
        const name = url.searchParams.get("name");
        const starts = url.searchParams.get("comment.startswith");
        return reply(200, { success: true, result: records.filter((r) => (!name || r.name === name) && (!starts || (r.comment ?? "").startsWith(starts))) });
      }
      if (path === "/dns_records" && method === "POST") {
        const r = { id: `r${nextId++}`, ...(JSON.parse(String(init?.body)) as Omit<Rec, "id">) };
        records.push(r);
        return reply(200, { success: true, result: r });
      }
      const id = /^\/dns_records\/(.+)$/.exec(path)?.[1];
      if (id && method === "PATCH") {
        records = records.map((r) => (r.id === id ? { ...r, ...(JSON.parse(String(init?.body)) as Partial<Rec>) } : r));
        return reply(200, { success: true, result: records.find((r) => r.id === id) });
      }
      if (id && method === "DELETE") {
        records = records.filter((r) => r.id !== id);
        return reply(200, { success: true, result: { id } });
      }
      return reply(404, { success: false, errors: [{ message: "no such call" }] });
    }) as typeof fetch;
    const IP = "4.213.32.104";
    const proof = gate.gateProofOf(PASSWORD);
    const mine = () => records.filter((r) => (r.comment ?? "").startsWith("deskzo-gate:"));
    const gateRow = async () => (await apps.listAppServers()).find((r) => r.id === us)!.gate;
    let clock = Date.now();
    const sync = (caller: string | null, force = true) => gate.syncGate(us, caller, { force, now: clock });
    try {
      // The other workspace's address already has a record of somebody else's; a third isn't served by the gate.
      await tenant("delta", us, { appServerId: us, appPort: 3101 });
      await tenant("omega", us, { appServerId: us, appPort: 3102 });
      records.push({ id: "wild", type: "A", name: "*.deskzo.example", content: "98.70.54.242", proxied: true, comment: null });
      records.push({ id: "theirs", type: "CNAME", name: "delta.deskzo.example", content: "elsewhere.example", proxied: false, comment: null });
      await say(status({ gate: { hosts: ["gamma.deskzo.example", "delta.deskzo.example", "Bad Host!", "stranger.deskzo.example"] } }));

      answering.set(IP, proof);
      await sync(IP);
      ok("Cloudflare not connected: nothing changes, and the console says so", mine().length === 0 && /isn't connected/.test((await gateRow()).note ?? ""), await gateRow());
      answering.delete(IP);
      await control.dbServer.update({ where: { id: us }, data: { gateIp: null, gateSeenAt: null } });
      await setSetting("cloudflare.zoneId", "zone-1", "check");
      await setSecret("cloudflare.apiToken", "cf-token", "check");

      await sync(IP);
      ok("its gate doesn't answer: no record", mine().length === 0 && (await gateRow()).ready === false && (await gateRow()).ip === null, await gateRow());
      answering.set(IP, "somebody else's page");
      await sync(IP);
      ok("an answer without its proof: no record", mine().length === 0 && (await gateRow()).ready === false);
      answering.set(IP, proof);
      await sync("10.0.1.4");
      ok("a private caller address is never probed", mine().length === 0 && (await gateRow()).ready === false);
      await sync(IP);
      const g = mine();
      ok(
        "it answers with its proof: an A record per workspace it serves, to that address",
        g.length === 1 && g[0]!.name === "gamma.deskzo.example" && g[0]!.content === IP && g[0]!.type === "A" && g[0]!.comment === `deskzo-gate:${us}:${gamma}`,
        records,
      );
      ok("proxied as the domain's *. record is", g[0]!.proxied === true && g[0]!.ttl === 1, g[0]);
      ok("never a name the gate doesn't serve, nor one of somebody else's", !records.some((r) => r.name === "omega.deskzo.example" || r.name === "stranger.deskzo.example") && records.find((r) => r.id === "theirs")?.content === "elsewhere.example");
      const shown = await gateRow();
      ok("the console sees it, and why the other is left", shown.ready && shown.ip === IP && shown.pointed.join() === "gamma.deskzo.example" && /delta\.deskzo\.example already has a DNS record/.test(shown.note ?? ""), shown);

      const before = calls.length;
      await sync(IP, false);
      ok("asked again within the minute: nothing asked of Cloudflare", calls.length === before);
      clock += 60_000;
      await sync(IP, false);
      ok("a minute later: looks again, changes nothing", calls.length > before && mine().length === 1 && records.length === 3);

      const NEW = "4.213.32.105";
      answering.set(NEW, proof);
      await sync(NEW);
      ok("a new address that answers: the record follows it", mine().length === 1 && mine()[0]!.content === NEW && mine()[0]!.id === g[0]!.id, mine());
      answering.delete(NEW);
      clock += 60_000;
      await sync(IP);
      ok("asked from an address that answers, the old one gone: back to it", mine()[0]?.content === IP, mine());

      records.push({ ...mine()[0]!, id: "dup" });
      await sync(IP);
      ok("a second record of its own for one name is deleted", mine().length === 1, mine());

      answering.delete(IP);
      clock += 2 * 60_000;
      await sync(IP);
      ok("stops answering: kept for five minutes", mine().length === 1 && (await gateRow()).ready);
      clock += 4 * 60_000;
      await sync(IP);
      ok("then its records are deleted: the CRM's server serves them again", mine().length === 0 && (await gateRow()).pointed.length === 0, await gateRow());
      ok("and nobody else's is touched", records.some((r) => r.id === "wild") && records.some((r) => r.id === "theirs"));

      answering.set(IP, proof);
      await sync(IP);
      await say(status({ gate: { hosts: ["delta.deskzo.example"] } }));
      await sync(IP);
      ok("a workspace the gate no longer serves: its record goes", !mine().some((r) => r.name === "gamma.deskzo.example"), mine());
      await say(status({ gate: { hosts: ["gamma.deskzo.example"] } }));
      await sync(IP);
      ok("and comes back", mine().some((r) => r.name === "gamma.deskzo.example"));

      cfRefuse = 403;
      clock += 60_000;
      await sync(IP);
      ok("a token without DNS rights: said in words staff can act on", /Zone › DNS › Edit on deskzo\.example/.test((await gateRow()).note ?? ""), await gateRow());
      ok("switching the server off then is refused, so nobody is sent to a gate about to go", /couldn't be pointed back/.test(await refusal(() => apps.setAppServer(us, false))) && (await control.dbServer.findUniqueOrThrow({ where: { id: us } })).appEnabled);
      cfRefuse = 0;
      await sync(IP);
      ok("working again: pointed again", mine().length === 1);
      await control.dbServer.update({ where: { id: uk }, data: { gateDns: { pointed: [], note: null, at: "" } } });
      cfRefuse = 403;
      ok("a server none of whose addresses was ever pointed is switched off whatever Cloudflare says", (await refusal(() => apps.setAppServer(uk, false))) === "");
      cfRefuse = 0;

      // Its code back on the CRM's server: its record goes at once, not at the next look.
      await apps.setWorkspaceApp(gamma, false);
      for (let i = 0; i < 50 && mine().length; i++) await new Promise((r) => setTimeout(r, 50));
      ok("a workspace brought back: its record goes at once", mine().length === 0, mine());
      await apps.setWorkspaceApp(gamma, true);
      await say(status({ gate: { hosts: ["gamma.deskzo.example"] } }));
      clock = Date.now();
      await sync(IP);
      ok("put there again: pointed again", mine().length === 1);

      // The agent's ask carries where it asked from.
      await control.dbServer.update({ where: { id: us }, data: { gateCheckedAt: null, gateIp: null, gateSeenAt: null } });
      records = records.filter((r) => !(r.comment ?? "").startsWith("deskzo-gate:"));
      const when = String(Math.floor(Date.now() / 1000));
      const body = JSON.stringify({ status: status({ gate: { hosts: ["gamma.deskzo.example"] } }) });
      await apps.appWork({ host: "10.2.0.4", at: when, sign: apps.signWork(PASSWORD, when, "10.2.0.4", body), body, caller: IP });
      for (let i = 0; i < 50 && !mine().length; i++) await new Promise((r) => setTimeout(r, 50));
      ok("the agent's ask points them, from the address it asked from", mine().length === 1 && mine()[0]!.content === IP, mine());

      await apps.setAppServer(us, false);
      ok("switched off: its records go first", mine().length === 0 && records.length === 2, records);
    } finally {
      globalThis.fetch = realFetch;
    }

    section("The relay");
    const relayFile = "../deploy/db-relay.mjs";
    const { relay } = (await import(relayFile)) as { relay(o: { allow: string[]; target: { host: string; port: number }; log?: (s: string) => void }): net.Server };
    const echo = net.createServer((s) => s.pipe(s)).listen(0, "127.0.0.1");
    await new Promise((r) => echo.once("listening", r));
    const target = { host: "127.0.0.1", port: (echo.address() as net.AddressInfo).port };
    const through = async (allow: string[]) => {
      const r = relay({ allow, target, log: () => {} }).listen(0, "127.0.0.1");
      await new Promise((x) => r.once("listening", x));
      const said = await new Promise<string>((done) => {
        const c = net.connect((r.address() as net.AddressInfo).port, "127.0.0.1", () => c.write("hello"));
        c.on("data", (d) => (done(String(d)), c.destroy()));
        c.on("close", () => done(""));
        c.on("error", () => done(""));
      });
      r.close();
      return said;
    };
    ok("passes an address on its list to Postgres", (await through(["127.0.0.1"])) === "hello");
    ok("drops any other", (await through(["10.9.9.9"])) === "");
    echo.close();
  } finally {
    if (close) await close().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`).catch(() => {});
    await admin.$disconnect();
  }
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
