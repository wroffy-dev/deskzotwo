/**
 * check:smart-list-columns — which columns a Smart List's table shows (owner, 30 Nov 2026 — src/lib/smart-lists/columns.ts,
 * src/lib/smart-lists/crm-values.ts, setListColumns in src/actions/smart-list-board.ts).
 *
 *   1. The rules: no setup shows every column; a setup hides and orders them; a column added later still shows; a CRM
 *      column only once picked, and only one this person may be shown; anything unknown dropped.
 *   2. Saving: the plain Table and a saved view keep their own; only whoever may shape the list; "Show every column"
 *      forgets it; deleting the view takes its setup with it.
 *   3. The CRM's values: the company's city, GSTIN, website, caller, stage; its contact person — the primary one, never
 *      somebody who has left — with their designation, phone and email; nothing for a company not asked about.
 *   4. Phase 2: its live orders with us (not cancelled, not ended) — how many, what, the value, the next renewal, the last
 *      order — only for whoever may see orders; what it has installed elsewhere and the next renewal there.
 *
 * Against the local database, as its super admin and one person who can't manage every list; everything made is removed.
 *
 *   npm run check:smart-list-columns
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let actor = { id: "", role: "ADMIN", name: "Zz Columns", email: "zz-columns@example.invalid" };
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/auth") {
    return { auth: async () => ({ user: { ...actor, sid: null } }), signIn: async () => {}, signOut: async () => {}, handlers: {} };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const db = directClient();
  const c = await import("../src/lib/smart-lists/columns");

  section("1. The rules");
  const base = ["where", "owner", "p1", "p2"];
  ok("no setup: every column, as before", same(c.shownColumns(null, base, ["crm:city"]), base));
  ok("a setup hides and orders them", same(c.shownColumns({ order: ["p2", "owner"], hidden: ["where", "p1"] }, base, []), ["p2", "owner"]));
  ok("  a column added since still shows, after the ordered ones", same(c.shownColumns({ order: ["p2", "owner"], hidden: ["where"] }, [...base, "p3"], []), ["p2", "owner", "p1", "p3"]));
  ok("a CRM column only once picked, where it was put", same(c.shownColumns({ order: ["crm:city", "owner"], hidden: ["where", "p1", "p2"] }, base, ["crm:city", "crm:gstin"]), ["crm:city", "owner"]));
  ok("  not one this person may not be shown", same(c.shownColumns({ order: ["crm:contactPhone", "owner"], hidden: ["where", "p1", "p2"] }, base, ["crm:city"]), ["owner"]));
  ok("anything unknown dropped, each key once", same(c.cleanSetup({ order: ["owner", "x", "owner", 5, "crm:city"], hidden: ["where", "nope"] }, new Set([...base, "crm:city"])), { order: ["owner", "crm:city"], hidden: ["where"] }));
  ok("setupFor: shown in order, the rest of the list's hidden", same(c.setupFor(["p2", "crm:city"], base), { order: ["p2", "crm:city"], hidden: ["where", "owner", "p1"] }));

  const admin = await db.user.findFirst({ where: { isSuperAdmin: true, active: true }, select: { id: true, name: true, email: true } });
  if (!admin) throw new Error("No super admin in the local database.");
  const { hasEffectivePermission } = await import("../src/actions/permission");
  const candidates = await db.user.findMany({ where: { active: true, isSuperAdmin: false }, select: { id: true, name: true, email: true }, take: 60 });
  let other: (typeof candidates)[number] | null = null;
  for (const u of candidates) {
    if (!(await hasEffectivePermission(u.id, "workspace.manageAny"))) {
      other = u;
      break;
    }
  }
  const as = (u: { id: string; name: string; email: string | null }) => {
    actor = { id: u.id, role: "ADMIN", name: u.name, email: u.email ?? "zz@example.invalid" };
  };
  as(admin);

  const run = Date.now().toString(36);
  const board = await import("../src/actions/smart-list-board");
  const crm = await import("../src/lib/smart-lists/crm-values");
  const workbook = await db.workbook.create({ data: { name: `Zz columns ${run}`, filters: {}, ownerUserId: admin.id, shared: true }, select: { id: true } });
  const company = await db.company.create({ data: { name: `Zz Columns Co ${run}`, normalizedName: `zz columns co ${run}`, relationshipType: "CLIENT", createdById: admin.id, website: "https://zz-columns.example", assignedToUserId: admin.id }, select: { id: true } });
  const quiet = await db.company.create({ data: { name: `Zz Columns Quiet ${run}`, normalizedName: `zz columns quiet ${run}`, relationshipType: "CLIENT", createdById: admin.id }, select: { id: true } });
  try {
    await db.companyLocation.create({ data: { companyId: company.id, label: "Head office", city: "Pune", state: "Maharashtra", gstNumber: "27AAPFU0939F1ZV", isPrimary: true } });
    const now = Date.now();
    await db.contact.create({ data: { companyId: company.id, name: `Zz Left ${run}`, email: `left-${run}@zz-columns.example`, isPrimary: true, leftAt: new Date(now - 86_400_000), createdAt: new Date(now - 3_000_000) } });
    await db.contact.create({ data: { companyId: company.id, name: `Zz Early ${run}`, email: `early-${run}@zz-columns.example`, createdAt: new Date(now - 2_000_000) } });
    await db.contact.create({ data: { companyId: company.id, name: `Zz Main ${run}`, email: `main-${run}@zz-columns.example`, phone: "+91 98765 00001", isPrimary: true, designation: "CEO", createdAt: new Date(now - 1_000_000) } as never });
    const p1 = (await board.addListProperty({ workbookId: workbook.id, name: "Next step", kind: "TEXT" })) as { ok: true; data: { id: string } };
    const p2 = (await board.addListProperty({ workbookId: workbook.id, name: "Priority", kind: "NUMBER" })) as { ok: true; data: { id: string } };
    const view = (await board.addListView({ workbookId: workbook.id, name: "Calls", kind: "TABLE" })) as { ok: true; data: { id: string } };

    section("2. Saving");
    const saved = await board.setListColumns({ workbookId: workbook.id, viewId: null, shown: ["crm:contact", "owner", p2.data.id, "crm:city", "bogus"] });
    const setups = await board.listColumnSetups(workbook.id);
    ok("the plain Table: shown in order, the rest hidden, nothing unknown kept", saved.ok && same(setups[""], { order: ["crm:contact", "owner", p2.data.id, "crm:city"], hidden: ["where", p1.data.id] }), setups);
    await board.setListColumns({ workbookId: workbook.id, viewId: view.data.id, shown: [p1.data.id, "crm:contactPhone"] });
    const both = await board.listColumnSetups(workbook.id);
    ok("  a saved view keeps its own beside it", same(both[view.data.id]?.order, [p1.data.id, "crm:contactPhone"]) && same(both[""]?.order, setups[""]?.order), both);
    const offered = await crm.crmColumnsFor(admin.id);
    ok("  what the page shows from it", same(c.shownColumns(both[""] ?? null, ["where", "owner", p1.data.id, p2.data.id], offered), ["crm:contact", "owner", p2.data.id, "crm:city"]));
    if (other) {
      as(other);
      const refused = await board.setListColumns({ workbookId: workbook.id, viewId: null, shown: ["owner"] });
      ok("only whoever may shape the list", !refused.ok, refused);
      as(admin);
    }
    await board.deleteListView(view.data.id);
    ok("deleting the view takes its setup with it", (await db.workbookColumnSetup.count({ where: { workbookId: workbook.id } })) === 1);
    await board.setListColumns({ workbookId: workbook.id, viewId: null, shown: null });
    ok("\"Show every column\": forgotten", (await db.workbookColumnSetup.count({ where: { workbookId: workbook.id } })) === 0);

    section("3. The CRM's values");
    const keys = c.CRM_COLUMNS.map((x) => x.key);
    const values = await crm.crmValues(admin.id, [company.id, quiet.id], keys);
    const v = values[company.id] ?? {};
    ok("the company: city, state, GSTIN, website, caller, type, stage, since", v["crm:city"] === "Pune" && v["crm:state"] === "Maharashtra" && v["crm:gstin"] === "27AAPFU0939F1ZV" && v["crm:website"] === "https://zz-columns.example" && v["crm:caller"] === admin.name && !!v["crm:type"] && v["crm:stage"] === "Prospect" && !!v["crm:since"], v);
    ok("the contact person: the primary one still there — not the one who left, not the first added", v["crm:contact"] === `Zz Main ${run}`, v);
    ok("  with their designation, phone and email", !!v["crm:contactDesignation"] && v["crm:contactPhone"] === "+91 98765 00001" && v["crm:contactEmail"] === `main-${run}@zz-columns.example`, v);
    ok("a company with none of it: nothing made up", Object.keys(values[quiet.id] ?? {}).every((k) => ["crm:type", "crm:stage", "crm:since"].includes(k)), values[quiet.id]);
    ok("only the columns asked for", same(Object.keys((await crm.crmValues(admin.id, [company.id], ["crm:city"]))[company.id] ?? {}), ["crm:city"]));
    ok("nothing for a key that isn't a CRM column", Object.keys((await crm.crmValues(admin.id, [company.id], ["owner", "x"]))).length === 0);
    const { can } = await import("../src/lib/authz/resolve");
    const noContacts = candidates.find((u) => u.id !== admin.id);
    if (noContacts && !(await can(noContacts.id, "contacts.view"))) {
      const theirs = await crm.crmColumnsFor(noContacts.id);
      ok("without contacts.view: no contact phone or email offered", !theirs.includes("crm:contactPhone") && !theirs.includes("crm:contactEmail") && theirs.includes("crm:contact"));
    }

    section("4. Orders and installed elsewhere (phase 2)");
    const item = await db.item.findFirst({ select: { id: true, name: true } });
    const location = await db.companyLocation.findFirstOrThrow({ where: { companyId: company.id }, select: { id: true } });
    if (item) {
      const day = (n: number) => new Date(Date.now() + n * 86_400_000);
      const order = (data: Record<string, unknown>) => db.companyProduct.create({ data: { companyId: company.id, locationId: location.id, itemId: item.id, addedByUserId: admin.id, ...data } as never, select: { id: true } });
      await order({ quantity: 2, unitPrice: 1000, endDate: day(40), bookedAt: day(-20) });
      await order({ quantity: 1, unitPrice: 500, endDate: day(200), bookedAt: day(-5) });
      await order({ quantity: 9, unitPrice: 9999, orderStatus: "CANCELLED", endDate: day(10), bookedAt: day(-1) });
      await order({ quantity: 1, unitPrice: 300, endDate: day(-30), bookedAt: day(-400) });
      const o = (await crm.crmValues(admin.id, [company.id], c.CRM_COLUMNS.map((x) => x.key)))[company.id] ?? {};
      ok("orders: the live ones counted — not cancelled, not ended", o["crm:activeOrders"] === "2", o);
      ok("  what they are, and their value (2 × 1,000 + 500)", o["crm:products"] === item.name && /2,500/.test(o["crm:orderValue"] ?? ""), o);
      ok("  the next renewal is the soonest live one; the last order the newest not cancelled", (o["crm:nextRenewal"] ?? "").endsWith(item.name) && !!o["crm:lastOrder"], o);
    } else ok("orders: no item in the database to order — skipped", true);
    await db.installedElsewhere.create({ data: { companyId: company.id, productName: "XGS 136", category: "SECURITY", renewsOn: new Date(`${new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`), yearlyValue: 40000 } });
    await db.installedElsewhere.create({ data: { companyId: company.id, productName: "Google Workspace", category: "PRODUCTIVITY", renewsOn: new Date("2020-01-01T00:00:00Z"), yearlyValue: 10000 } });
    const e = (await crm.crmValues(admin.id, [company.id], ["crm:elsewhere", "crm:elsewhereCategory", "crm:elsewhereRenewal", "crm:elsewhereValue"]))[company.id] ?? {};
    ok("installed elsewhere: what, its categories and what it costs a year", (e["crm:elsewhere"] ?? "").includes("XGS 136") && (e["crm:elsewhere"] ?? "").includes("Google Workspace") && ["Productivity, Security", "Security, Productivity"].includes(e["crm:elsewhereCategory"] ?? "") && /50,000/.test(e["crm:elsewhereValue"] ?? ""), e);
    ok("  the next renewal from today — not one already past", (e["crm:elsewhereRenewal"] ?? "").endsWith("XGS 136"), e);
    const noOrders = candidates.find((u) => u.id !== admin.id);
    if (noOrders && !(await can(noOrders.id, "orders.view"))) {
      const theirs = await crm.crmColumnsFor(noOrders.id);
      ok("without orders.view: no order columns offered — installed elsewhere still", !theirs.includes("crm:activeOrders") && theirs.includes("crm:elsewhere"));
      ok("  and none read for them", !(await crm.crmValues(noOrders.id, [company.id], ["crm:activeOrders"]))[company.id]?.["crm:activeOrders"]);
    }
  } finally {
    await db.companyProduct.deleteMany({ where: { companyId: { in: [company.id, quiet.id] } } });
    await db.installedElsewhere.deleteMany({ where: { companyId: { in: [company.id, quiet.id] } } });
    await db.contact.deleteMany({ where: { companyId: { in: [company.id, quiet.id] } } });
    await db.workbook.delete({ where: { id: workbook.id } });
    await db.company.deleteMany({ where: { id: { in: [company.id, quiet.id] } } });
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main();
