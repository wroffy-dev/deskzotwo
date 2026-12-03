/**
 * check:asset-import-export — Import and Export on the IT assets register (owner, 30 Nov 2026: "import export it asset
 * option here on screen with permission"; src/components/assets/asset-portability.tsx):
 *
 *   · the keys: assets.export and assets.import in the catalogue, with their default roles;
 *   · Export (src/actions/it-asset.ts exportAssets): refused without the key, and the refusal logged; with it, the
 *     assets the filters hold — search, Whose, Status — in a workbook that opens, with the import's columns and the
 *     cover, never the licence key; someone without "See every IT asset" gets only what they hold;
 *   · Import (Settings' own IT assets import, src/actions/data-import.ts): refused without the key, and with
 *     assets.import but not assets.manage; with both, the preview says what it would add and change and refuses an
 *     unknown person, an unknown company and a bad date in plain words; the import writes it; the template has the
 *     headings; and a file exported from the page goes back in with nothing to change.
 *
 * Its own people, companies and assets (ZZPROBE_ITA…), removed in a finally. Run against the full local database.
 *
 *   npm run check:asset-import-export
 */
import "dotenv/config";
import Module from "node:module";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { db } from "../src/lib/db";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};

const TAG = "ZZPROBE_ITA";
const MAIL = "@zzprobe-ita.invalid";
let actorId = "";
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  const user = async () => ({ id: actorId, name: `${TAG} actor`, email: `actor${MAIL}`, role: "SALES" });
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, requireUser: user, currentUser: user, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/modules-access" || request.endsWith("lib/modules-access")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, requireModuleUser: user, requireModuleAccess: user, moduleAvailableForTenant: async () => true };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const csvFile = (rows: Record<string, unknown>[], filename = "assets.csv") => ({
  area: "assets",
  filename,
  // Every row's headings, not the first row's alone.
  base64: Buffer.from(Papa.unparse({ fields: [...new Set(rows.flatMap((r) => Object.keys(r)))], data: rows })).toString("base64"),
});

async function main() {
  const { exportAssets } = await import("../src/actions/it-asset");
  const { previewImport, commitImport, importTemplate } = await import("../src/actions/data-import");
  const { PERMISSIONS } = await import("../src/lib/permissions");

  const exp = PERMISSIONS.find((p) => p.key === "assets.export");
  const imp = PERMISSIONS.find((p) => p.key === "assets.import");
  ok("assets.export is in the catalogue: Management and Purchase, not Sales", !!exp && exp.defaultRoles.includes("MANAGEMENT") && exp.defaultRoles.includes("PURCHASE") && !exp.defaultRoles.includes("SALES"), exp);
  ok("assets.import is in the catalogue: Purchase, not Sales", !!imp && imp.defaultRoles.includes("PURCHASE") && !imp.defaultRoles.includes("SALES"), imp);

  const users: string[] = [];
  const companies: string[] = [];
  try {
    const person = async (name: string) => {
      const u = await db.user.create({
        data: { name: `${TAG} ${name}`, email: `${name.toLowerCase()}.${Date.now()}${MAIL}`, role: "SALES", passwordHash: "!" } as never,
        select: { id: true, name: true, email: true },
      });
      users.push(u.id);
      return u;
    };
    const grant = (userId: string, permission: string) =>
      db.userPermission.create({ data: { userId, permission, allowed: true, reason: TAG } });

    const it = await person("Ishaan");
    const holder = await person("Meera");
    const client = await db.company.create({
      data: { name: `${TAG} Client Ltd`, normalizedName: `${TAG} client ltd`.toLowerCase(), createdById: it.id, relationshipType: "CLIENT", stage: "CUSTOMER" } as never,
      select: { id: true, name: true },
    });
    companies.push(client.id);

    const asset = (tag: string, data: Record<string, unknown>) =>
      db.asset.create({ data: { assetTag: `${TAG}-${tag}`.toUpperCase(), name: `${TAG} ${tag}`, kind: "LAPTOP", createdById: it.id, ...data } as never, select: { id: true, assetTag: true } });
    await asset("L1", { ownership: "INTERNAL", status: "ASSIGNED", custodianUserId: holder.id, serialNumber: `${TAG}-SN1`.toUpperCase(), warrantyEndsOn: new Date("2027-03-31T00:00:00Z"), licenceKey: "SECRET-KEY-123" });
    await asset("L2", { ownership: "INTERNAL", status: "IN_STOCK" });
    await asset("C1", { ownership: "CLIENT_OWNED", status: "INSTALLED", ownerCompanyId: client.id, siteCompanyId: client.id, amcEndsOn: new Date("2026-12-10T00:00:00Z") });

    // ── Export ──
    actorId = it.id;
    const refused = await exportAssets({ search: TAG });
    ok("Export without the key: refused, saying why", !refused.ok && /permission/i.test(refused.ok ? "" : refused.error), refused);
    const logged = await db.activityLog
      .findFirst({ where: { kind: "PERMISSION_DENIED", summary: { contains: "download IT assets" }, createdAt: { gte: new Date(Date.now() - 60_000) } }, select: { id: true } })
      .catch(() => null);
    ok("  and the refusal is in the activity log", !!logged);

    await grant(it.id, "assets.export");
    await grant(it.id, "assets.viewAll");
    const all = await exportAssets({ search: TAG });
    ok("Export with the key: a workbook", all.ok && all.data.filename.endsWith(".xlsx"), all.ok ? all.data.filename : all);
    if (all.ok) {
      ok("  all three assets the search holds", all.data.rows === 3, all.data.rows);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(all.data.base64, "base64") as never);
      // The register's own sheet, after the cover sheet saying who took it.
      const sheet = wb.getWorksheet("IT assets") ?? wb.worksheets[wb.worksheets.length - 1];
      const text: string[] = [];
      sheet?.eachRow((row) => text.push((row.values as unknown[]).map((v) => String(v ?? "")).join("|")));
      const joined = text.join("\n");
      ok("  it opens, with the import's headings and the cover", /Asset tag/.test(joined) && /Serial number/.test(joined) && /Cover/.test(joined) && /Warranty ends/.test(joined), text.slice(0, 3));
      ok("  the client and the custodian are named", joined.includes(client.name) && joined.includes(holder.name));
      ok("  never the licence key", !joined.includes("SECRET-KEY-123"));
    }
    const clients = await exportAssets({ search: TAG, ownership: "CLIENT_OWNED" });
    ok("Whose = the client's: only the client's machine", clients.ok && clients.data.rows === 1, clients.ok ? clients.data.rows : clients);
    const inStock = await exportAssets({ search: TAG, status: "IN_STOCK" }, "csv");
    ok("Status = In stock, as CSV: only the one in stock", inStock.ok && inStock.data.rows === 1 && inStock.data.filename.endsWith(".csv"), inStock.ok ? inStock.data : inStock);
    const none = await exportAssets({ search: `${TAG}-NOTHING` });
    ok("Nothing matching: refused, saying so", !none.ok, none);

    actorId = holder.id;
    await grant(holder.id, "assets.export");
    const mine = await exportAssets({ search: TAG });
    ok("Without 'See every IT asset': only what they hold", mine.ok && mine.data.rows === 1, mine.ok ? mine.data.rows : mine);

    // ── Import ──
    actorId = holder.id;
    const rows = [
      // An update, matched on its serial: a new model.
      { "Asset tag": "", "Serial number": `${TAG}-SN1`.toLowerCase(), Model: "ThinkPad T14" },
      // A new one.
      { "Asset tag": `${TAG}-N1`, "Serial number": `${TAG}-SN9`, Name: `${TAG} New laptop`, Kind: "LAPTOP", Ownership: "INTERNAL", Custodian: holder.email, "Purchased on": "15/11/2026", "Purchase cost": "72500" },
      // Bad rows.
      { "Asset tag": `${TAG}-B1`, Name: "Bad person", Kind: "LAPTOP", Ownership: "INTERNAL", Custodian: `${TAG} Nobody At All` },
      { "Asset tag": `${TAG}-B2`, Name: "Bad company", Kind: "LAPTOP", Ownership: "CLIENT_OWNED", "Owner company": `${TAG} No Such Company` },
      { "Asset tag": `${TAG}-B3`, Name: "Bad date", Kind: "LAPTOP", Ownership: "INTERNAL", "Warranty ends": "31/31/2026" },
    ];
    const noKey = await previewImport(csvFile(rows));
    ok("Import without the key: refused", !noKey.ok && /can't import/i.test(noKey.ok ? "" : noKey.error), noKey);

    await grant(holder.id, "assets.import");
    const noManage = await previewImport(csvFile(rows));
    ok("Import with assets.import but not Manage IT assets: refused", !noManage.ok, noManage);

    actorId = it.id;
    await grant(it.id, "assets.import");
    await grant(it.id, "assets.manage");
    const template = await importTemplate("assets");
    ok("Template: the headings", template.ok && template.data.csv.replace(/"/g, "").startsWith("Asset tag,Serial number,Name,Kind,Status,Ownership"), template);
    if (template.ok) {
      const lines = template.data.csv.trim().split("\n");
      ok("  and one example row under them", lines.length === 2 && lines[1]!.includes("EXAMPLE-0001"), lines);
      // The template as downloaded, sent straight back: the example is refused, not added.
      const asIs = await previewImport({ area: "assets", filename: "assets-import-template.csv", base64: Buffer.from(template.data.csv).toString("base64") });
      const why = asIs.ok ? asIs.data.rows.map((r) => ("error" in r ? String(r.error) : r.action)) : [];
      ok("  sent back unchanged, the example is refused", asIs.ok && asIs.data.errors === 1 && asIs.data.creates === 0 && /example row/.test(why.join(" ")), asIs.ok ? why : asIs);
      // The same row with a real tag of its own: a good new asset, so the example itself is valid.
      const own = template.data.csv.replace("EXAMPLE-0001", `${TAG}-EX1`);
      const edited = await previewImport({ area: "assets", filename: "assets-import-template.csv", base64: Buffer.from(own).toString("base64") });
      ok("  with its own tag, it previews as one new asset", edited.ok && edited.data.creates === 1 && edited.data.errors === 0, edited.ok ? edited.data.rows : edited);
    }

    const preview = await previewImport(csvFile(rows));
    ok("Preview with both keys", preview.ok, preview);
    if (preview.ok) {
      const p = preview.data;
      ok("  one to add, one to change, three refused", p.creates === 1 && p.updates === 1 && p.errors === 3, { creates: p.creates, updates: p.updates, errors: p.errors });
      const reasons = p.rows.filter((r) => r.action === "error").map((r) => ("error" in r ? String(r.error) : ""));
      ok("  the unknown person, in plain words", reasons.some((e) => /Nobody At All/.test(e)), reasons);
      ok("  the unknown company, in plain words", reasons.some((e) => /No company named/.test(e)), reasons);
      ok("  the bad date, in plain words", reasons.some((e) => /Warranty ends.*(month|date)/i.test(e)), reasons);
      const nothing = await db.asset.count({ where: { assetTag: `${TAG}-N1`.toUpperCase() } });
      ok("  and nothing written yet", nothing === 0);
    }

    const done = await commitImport(csvFile(rows));
    ok("Import: one added, one changed, three failed", done.ok && done.data.created === 1 && done.data.updated === 1 && done.data.failed.length === 3, done);
    const added = await db.asset.findUnique({ where: { assetTag: `${TAG}-N1`.toUpperCase() }, select: { custodianUserId: true, purchaseCost: true, purchasedOn: true, movements: { select: { type: true } } } });
    ok("  the new one, held by Meera, bought 15 Nov for 72,500, with its first movement", !!added && added.custodianUserId === holder.id && Number(added.purchaseCost) === 72500 && added.purchasedOn?.toISOString().slice(0, 10) === "2026-11-15" && added.movements.length === 1, added);
    const changed = await db.asset.findUnique({ where: { assetTag: `${TAG}-L1`.toUpperCase() }, select: { model: true } });
    ok("  the matched one has its new model", changed?.model === "ThinkPad T14", changed);

    // ── Round trip ──
    const back = await exportAssets({ search: TAG }, "csv");
    ok("Round trip: the page's CSV export", back.ok && back.data.rows === 4, back.ok ? back.data.rows : back);
    if (back.ok) {
      const again = await previewImport({ area: "assets", filename: "it-assets.csv", base64: back.data.base64 });
      ok("  goes back in with nothing to change", again.ok && again.data.creates === 0 && again.data.updates === 0 && again.data.errors === 0, again.ok ? { c: again.data.creates, u: again.data.updates, e: again.data.errors, rows: again.data.rows.filter((r) => r.action !== "skip") } : again);
    }
  } finally {
    const assets = await db.asset.findMany({ where: { assetTag: { startsWith: TAG } }, select: { id: true } });
    const ids = assets.map((a) => a.id);
    await db.assetMovement.deleteMany({ where: { assetId: { in: ids } } });
    await db.asset.deleteMany({ where: { id: { in: ids } } });
    await db.userPermission.deleteMany({ where: { reason: TAG } });
    await db.company.deleteMany({ where: { id: { in: companies } } });
    await db.user.deleteMany({ where: { id: { in: users } } }).catch(async () => {
      await db.user.updateMany({ where: { id: { in: users } }, data: { active: false } });
    });
  }

  console.log(`\n${passes} passed, ${failures} failed`);
  await db.$disconnect();
  process.exit(failures ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
