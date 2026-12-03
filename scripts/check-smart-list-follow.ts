/**
 * check:smart-list-follow — Smart Lists that keep up with their filters, or stay fixed (owner, 30 Nov 2026: "can smart
 * list be auto updating? like any new companies added in companies with particular tag, lead of a product, or brand …
 * let the admin decide while creating the smart list"; src/lib/smart-lists/follow.ts):
 *
 *   · lead filters: a company with a lead for a brand, a product family or a product — and only open ones, when asked;
 *   · a live list takes a company that comes to match; a fixed one keeps what matched when it was saved;
 *   · "tell me": switching it on remembers who is in, so the first morning tells only of later arrivals — once a day,
 *     and a company that leaves and comes back is told again;
 *   · a calling activity that keeps adding: new matches join the callers' queues, to whoever has fewest left, at the end
 *     of the queue, the callers told — and nothing after the finish-by date;
 *   · startCallingActivity: a fixed list is called through what it holds, and can't keep adding;
 *   · the heartbeat, the catalogue and the editor carry it.
 *
 * Its own people, companies, products and lists (ZZPROBE_SLF…), removed in a finally. Run against the full local database.
 *
 *   npm run check:smart-list-follow
 */
import "dotenv/config";
import Module from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../src/lib/db";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

let actorId = "";
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  const user = async () => ({ id: actorId, name: "Probe", email: "probe@zzprobe-slf.invalid", role: "SALES" });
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

const TAG = "ZZPROBE_SLF";

async function main() {
  const follow = await import("../src/lib/smart-lists/follow");
  const { listMembersWhere } = await import("../src/lib/smart-lists/membership");
  const { buildWhere, describeFilters } = await import("../src/lib/workspace/filters");
  const { workspaceClock } = await import("../src/lib/time/workspace");
  const { startCallingActivity } = await import("../src/actions/calling-activity");
  const clock = await workspaceClock();

  // ── Where it's wired ──
  ok("the heartbeat runs it", read("src/lib/marketing/heartbeat.ts").includes("await runSmartListFollow()"));
  ok("the bell's catalogue names the new kind", read("src/lib/notifications/catalogue.ts").includes('type: "SMART_LIST_NEW_MATCHES"'));
  ok("the editor asks live or fixed, and tell me", /Live — follows the filters/.test(read("src/components/workspace/workbook-editor.tsx")) && /Tell me each morning/.test(read("src/components/workspace/workbook-editor.tsx")));
  ok("starting a calling activity asks keep adding", /Keep adding new matches/.test(read("src/components/workspace/start-activity.tsx")));
  ok("the lead filters are on the builder", /Lead for brand/.test(read("src/components/workspace/filter-builder.tsx")) && /leadItemId/.test(read("src/components/workspace/filter-builder.tsx")));
  ok("the name filters are on the builder", /Name has/.test(read("src/components/workspace/filter-builder.tsx")) && /nameExcludes/.test(read("src/components/workspace/filter-builder.tsx")));

  const users: string[] = [];
  const companies: string[] = [];
  const workbooks: string[] = [];
  const items: string[] = [];
  let brandId = "";
  let familyId = "";
  try {
    const person = async (name: string) => {
      const u = await db.user.create({ data: { name: `${TAG} ${name}`, email: `${name.toLowerCase()}.${Date.now()}@zzprobe-slf.invalid`, role: "SALES", passwordHash: "!" } as never, select: { id: true } });
      users.push(u.id);
      return u.id;
    };
    const owner = await person("Owner");
    const callerA = await person("Asha");
    const callerB = await person("Bilal");
    actorId = owner;
    const company = async (name: string, tags: string[] = []) => {
      const c = await db.company.create({
        data: { name: `${TAG} ${name}`, normalizedName: `${TAG} ${name}`.toLowerCase(), relationshipType: "CLIENT", stage: "CUSTOMER", createdById: owner, ownerUserId: owner, tags } as never,
        select: { id: true, name: true },
      });
      companies.push(c.id);
      return c;
    };

    // ── Lead filters ──
    const brand = await db.brand.create({ data: { name: `${TAG} Autodesk ${Date.now()}` }, select: { id: true } });
    brandId = brand.id;
    const family = await db.productFamily.create({ data: { name: `${TAG} AutoCAD ${Date.now()}`, brandId } as never, select: { id: true } });
    familyId = family.id;
    const autocad = await db.item.create({ data: { name: `${TAG} AutoCAD LT`, sku: `${TAG}-ACAD-${Date.now()}`, type: "SUBSCRIPTION", sellingPrice: 100, createdById: owner, brandId, productFamilyId: familyId } as never, select: { id: true } });
    const other = await db.item.create({ data: { name: `${TAG} Something else`, sku: `${TAG}-OTH-${Date.now()}`, type: "SUBSCRIPTION", sellingPrice: 100, createdById: owner } as never, select: { id: true } });
    items.push(autocad.id, other.id);
    const lead = async (companyId: string, itemId: string, status = "NEW") => {
      const l = await db.lead.create({ data: { companyId, title: `${TAG} lead`, ownerUserId: owner, status } as never, select: { id: true } });
      await db.leadRequirement.create({ data: { leadId: l.id, itemId } });
      return l;
    };
    const wantsCad = await company("Wants AutoCAD");
    await lead(wantsCad.id, autocad.id);
    const wonCad = await company("Bought AutoCAD");
    await lead(wonCad.id, autocad.id, "WON");
    const wantsOther = await company("Wants something else");
    await lead(wantsOther.id, other.id);

    const ids = async (filters: Record<string, unknown>) =>
      (await db.company.findMany({ where: { AND: [buildWhere(filters, clock), { name: { startsWith: TAG } }] }, select: { id: true } })).map((c) => c.id).sort();
    const two = [wantsCad.id, wonCad.id].sort();
    ok("Lead for brand: both companies with an Autodesk lead, not the other", JSON.stringify(await ids({ leadBrandId: [brandId] })) === JSON.stringify(two));
    ok("Lead for product family: the same two", JSON.stringify(await ids({ leadProductFamilyId: [familyId] })) === JSON.stringify(two));
    ok("Lead for product: the same two", JSON.stringify(await ids({ leadItemId: [autocad.id] })) === JSON.stringify(two));
    ok("  only open leads: just the one still open", JSON.stringify(await ids({ leadBrandId: [brandId], leadForOpenOnly: true })) === JSON.stringify([wantsCad.id]));
    const described = describeFilters({ leadBrandId: [brandId] }, { brands: [{ id: brandId, name: "Autodesk" }] });
    ok("  described in words, by name", described[0]?.label === "Lead for brand" && described[0]?.value === "Autodesk", described);

    // ── Words in the name (owner, 30 Nov 2026: "any company having Hospital in its name") ──
    const hospital = await company("City HOSPITAL Trust");
    const clinic = await company("Care Clinic");
    const pharmacy = await company("Hospital Pharmacy");
    ok("Name has Hospital: both with it, whatever the case", JSON.stringify(await ids({ nameContains: ["hospital"] })) === JSON.stringify([hospital.id, pharmacy.id].sort()));
    ok("  Hospital or Clinic: all three", JSON.stringify(await ids({ nameContains: ["Hospital", " Clinic", ""] })) === JSON.stringify([hospital.id, clinic.id, pharmacy.id].sort()));
    ok("  but not Pharmacy: the hospital alone", JSON.stringify(await ids({ nameContains: ["Hospital"], nameExcludes: ["pharmacy"] })) === JSON.stringify([hospital.id]));
    ok("  blank words narrow nothing", (await ids({ nameContains: ["", " "] })).length === (await ids({})).length);
    const named = describeFilters({ nameContains: ["Hospital", "Clinic"] });
    ok("  described as Name has: Hospital, Clinic", named[0]?.label === "Name has" && named[0]?.value === "Hospital, Clinic", named);
    await db.company.deleteMany({ where: { id: { in: [hospital.id, clinic.id, pharmacy.id] } } });

    // ── Live and fixed ──
    const tag = `${TAG.toLowerCase()}-vip-${Date.now()}`;
    await company("Tagged first", [tag]);
    const filters = { tags: [tag] };
    const list = async (name: string) => {
      const wb = await db.workbook.create({ data: { name: `${TAG} ${name}`, filters, ownerUserId: owner }, select: { id: true } });
      workbooks.push(wb.id);
      return wb.id;
    };
    const live = await list("Live");
    const fixed = await list("Fixed");
    const saved = await follow.saveFollow(fixed, { fixed: true, notifyNew: false }, owner, filters);
    ok("Fixed: saved, pinning the one that matches now", saved.ok && saved.pinned === 1, saved);
    const later = await company("Tagged later", [tag]);
    const count = async (wb: string) => db.company.count({ where: await listMembersWhere(owner, wb, filters) });
    ok("A company tagged later joins the live list by itself", (await count(live)) === 2);
    ok("  and not the fixed one", (await count(fixed)) === 1);
    ok("  saving the fixed list again takes what matches then", (await follow.saveFollow(fixed, { fixed: true, notifyNew: false }, owner, filters)).ok && (await count(fixed)) === 2);
    ok("  made live again, it follows its filters", (await follow.saveFollow(fixed, { fixed: false, notifyNew: false }, owner, filters)).ok && !(await follow.isFixedList(fixed)));
    ok("Nothing to refuse for an ordinary list", (await follow.followRefusal(owner, { fixed: true, notifyNew: true }, filters)) === null);

    // ── Tell me ──
    const told = () => db.notification.findMany({ where: { userId: owner, type: "SMART_LIST_NEW_MATCHES" }, select: { title: true, message: true } });
    await follow.saveFollow(live, { fixed: false, notifyNew: true }, owner, filters);
    const morning = clock.at(clock.parts(new Date()).year, clock.parts(new Date()).month, clock.parts(new Date()).day, 10, 0);
    await follow.tellNewMatches(morning);
    ok("Tell me: the first morning tells nothing of the two already in", (await told()).length === 0);
    await db.workbookFollow.update({ where: { workbookId: live }, data: { notifiedOn: null } });
    const newcomer = await company("Joined overnight", [tag]);
    await follow.tellNewMatches(morning);
    const first = await told();
    ok("  a company tagged since: the builder is told its name", first.length === 1 && first[0]!.title.includes("1 company joined") && first[0]!.message?.includes(newcomer.name) === true, first);
    await follow.tellNewMatches(morning);
    ok("  told once a day only", (await told()).length === 1);
    await db.company.update({ where: { id: later.id }, data: { tags: [] } });
    await db.workbookFollow.update({ where: { workbookId: live }, data: { notifiedOn: null } });
    await follow.tellNewMatches(morning);
    await db.company.update({ where: { id: later.id }, data: { tags: [tag] } });
    await db.workbookFollow.update({ where: { workbookId: live }, data: { notifiedOn: null } });
    await db.notification.deleteMany({ where: { userId: owner, type: "SMART_LIST_NEW_MATCHES" } });
    await follow.tellNewMatches(morning);
    const back = await told();
    ok("  a company that left and came back is told again", back.length === 1 && back[0]!.message?.includes(later.name) === true, back);
    await db.workbookFollow.update({ where: { workbookId: live }, data: { notifiedOn: null } });
    await db.notification.deleteMany({ where: { userId: owner, type: "SMART_LIST_NEW_MATCHES" } });
    await follow.tellNewMatches(clock.at(clock.parts(new Date()).year, clock.parts(new Date()).month, clock.parts(new Date()).day, 6, 0));
    ok("  not before the morning", (await told()).length === 0);

    // ── A calling activity that keeps adding ──
    const calling = await list("Calling");
    const started = await startCallingActivity({ workbookId: calling, callerIds: [callerA, callerB], method: "ROUND_ROBIN", keepAdding: true });
    ok("Calling activity started with Keep adding", started.ok && started.data.records === 3 && (await follow.followOf(calling)).keepCalling, started);
    await db.workbookRecord.updateMany({ where: { workbookId: calling, assignedToUserId: callerA }, data: { status: "DONE" } });
    const fresh1 = await company("New to call 1", [tag]);
    const fresh2 = await company("New to call 2", [tag]);
    const added = await follow.topUpOne(calling);
    const records = await db.workbookRecord.findMany({ where: { workbookId: calling, companyId: { in: [fresh1.id, fresh2.id] } }, select: { assignedToUserId: true, sortOrder: true } });
    ok("  two new matches join, to Asha — she has none left to call", added === 2 && records.length === 2 && records.every((r) => r.assignedToUserId === callerA), records);
    ok("  at the end of her queue", records.every((r) => r.sortOrder >= 2), records);
    const callerTold = await db.notification.findFirst({ where: { userId: callerA, type: "TASK_ASSIGNED", title: { contains: "more to call" } }, select: { title: true } });
    ok("  and she is told", !!callerTold, callerTold);
    ok("  nothing twice", (await follow.topUpOne(calling)) === 0);
    await db.workbook.update({ where: { id: calling }, data: { dueAt: new Date(Date.now() - 3 * 86_400_000) } });
    await company("After the deadline", [tag]);
    ok("  past the finish-by date, nothing more joins", (await follow.topUpOne(calling)) === 0);

    const fixedCalling = await list("Fixed calling");
    await follow.saveFollow(fixedCalling, { fixed: true, notifyNew: false }, owner, filters);
    const refused = await startCallingActivity({ workbookId: fixedCalling, callerIds: [callerA], method: "ROUND_ROBIN", keepAdding: true });
    ok("A fixed list can't keep adding", !refused.ok && /fixed/i.test(refused.ok ? "" : refused.error), refused);
    await company("Tagged after fixing", [tag]);
    const fromFixed = await startCallingActivity({ workbookId: fixedCalling, callerIds: [callerA], method: "ROUND_ROBIN" });
    const pinnedCount = await db.workbookPinnedRow.count({ where: { workbookId: fixedCalling } });
    ok("  it is called through what it holds, not its filters", fromFixed.ok && fromFixed.data.records === pinnedCount, { fromFixed, pinnedCount });
  } finally {
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.task.deleteMany({ where: { assignedToUserId: { in: users } } });
    await db.workbookMemberSeen.deleteMany({ where: { workbookId: { in: workbooks } } });
    await db.workbookFollow.deleteMany({ where: { workbookId: { in: workbooks } } });
    await db.workbook.deleteMany({ where: { id: { in: workbooks } } });
    await db.leadRequirement.deleteMany({ where: { itemId: { in: items } } });
    await db.lead.deleteMany({ where: { companyId: { in: companies } } });
    await db.company.deleteMany({ where: { id: { in: companies } } });
    await db.item.deleteMany({ where: { id: { in: items } } });
    if (familyId) await db.productFamily.deleteMany({ where: { id: familyId } });
    if (brandId) await db.brand.deleteMany({ where: { id: brandId } });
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
