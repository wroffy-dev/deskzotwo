/**
 * check:reservations — Reservations (Phase 0 B, owner 5 Dec 2026 — src/lib/reservations, src/actions/reservations.ts,
 * src/actions/reservations-public.ts): tables and rooms, the pages guests book them on, the desk's day, and covers.
 *
 * The pure part:
 *   · The engine: a party gets the smallest table that holds it, never one it's too small for online; a resource's own
 *     hours over the page's; a time taken (with the gap kept) isn't offered; slots start every `stepMinutes`; nights run
 *     from check-in to check-out and never overlap; covers count the people seated.
 *   · The states: what may follow what, and which moves take the table again.
 *   · The registry: Reservations is a real module now — free in every plan under the suggested split, and waiting to be
 *     installed; no longer "on the way" in the Marketplace, and offered to the booking industries; its triggers carry
 *     the module; the role editor leaves its permissions out where it isn't installed.
 *
 * The rest builds a scratch workspace database beside the real one (`<db>_phase0b`), from the migrations:
 *   · On Deskzo One, not installed: no menu, no Automate trigger offered, no permissions in the role editor, no report
 *     source, no public page.
 *   · Installed: a café adds four tables at once and a page; a guest books on it, a robot doesn't, a phone books three
 *     times a day at most; six guests racing for the last table get one booking between them; the desk sees it on the
 *     day, seats them, finishes them; covers count them, on the day and in Reports.
 *   · The guest's own link moves it to a bigger table and cancels it; the desk is told; Automate hears it.
 *   · The waitlist: nothing free and the page keeps one — waiting, not booked, nothing announced; staff give them a
 *     table off it.
 *   · A no-show, from staff, recorded and announced.
 *   · Rooms by the night: a stay, and an overlapping one refused.
 *   · Phase 0 A's walk-ins and deposits, by stand-ins of the published interface: the guest linked to a customer, a
 *     deposit asked and its link given, paid, then refunded on a cancellation.
 *   · Taken away again, the public page is closed.
 *
 *   npm run check:reservations
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);
/** An action refused: it threw "not open to you" (requireModuleAccess), returned null, or answered `{ ok: false }`. */
const refused = async (call: () => Promise<unknown>): Promise<boolean> => {
  try {
    const out = await call();
    return out === null || (typeof out === "object" && out !== null && "ok" in out && out.ok === false);
  } catch (e) {
    return e instanceof Error && /NoAccess|ModuleNot/.test(`${e.name} ${e.constructor.name}`);
  }
};

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZRESV";
const MAIL = "@zzresv.invalid";

// ── Who the code thinks is calling ──────────────────────────────────────────────────────────────

let browserUser: { id: string; name: string; email: string; role: string } | null = null;

const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const auth = {
  auth: async () => (browserUser ? { user: browserUser, expires: "" } : null),
  signIn: async () => {},
  signOut: async () => {},
  handlers: {},
};
const navigation = {
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/reservations",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzresv.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [], has: () => false }),
};
const email = { sendEmailNotification: async () => {} };
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/navigation", navigation],
  ["next/headers", nextHeaders],
  ["@/lib/auth", auth],
  ["@/lib/email", email],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/navigation"), navigation],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("../src/lib/auth"), auth],
  [load.resolve("../src/lib/email"), email],
]);
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (byName.has(request)) return byName.get(request);
  let resolved: string | null = null;
  try {
    resolved = internals._resolveFilename(request, parent, isMain);
  } catch {
    resolved = null;
  }
  if (resolved !== null && byFile.has(resolved)) return byFile.get(resolved);
  return realLoad.call(this, request, parent, isMain);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const rules = require("../src/lib/reservations/rules") as typeof import("../src/lib/reservations/rules");
const modules = require("../src/lib/modules") as typeof import("../src/lib/modules");
const catalogue = require("../src/lib/marketplace/catalogue") as typeof import("../src/lib/marketplace/catalogue");
const { TRIGGERS } = require("../src/lib/automate/triggers") as typeof import("../src/lib/automate/triggers");
const { waitsToInstall, permissionModules } = require("../src/lib/staff/permission-modules") as typeof import("../src/lib/staff/permission-modules");
const { PERMISSIONS, sectionPermission } = require("../src/lib/permissions") as typeof import("../src/lib/permissions");
const { clockFor } = require("../src/lib/time/zone") as typeof import("../src/lib/time/zone");
const { FACT_SOURCES } = require("../src/lib/analytics/sources") as typeof import("../src/lib/analytics/sources");
/* eslint-enable @typescript-eslint/no-require-imports */

const clock = clockFor("Asia/Kolkata");
const ALL_DAY = { "1": [["00:00", "23:59"]], "2": [["00:00", "23:59"]], "3": [["00:00", "23:59"]], "4": [["00:00", "23:59"]], "5": [["00:00", "23:59"]], "6": [["00:00", "23:59"]], "7": [["00:00", "23:59"]] } as const;
type Hours = import("../src/lib/booking/rules").WeekHours;
const hours = (from: string, to: string): Hours => Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((d) => [d, [[from, to]]])) as Hours;

function pure() {
  section("The engine");
  // Monday 7 Dec 2026, 09:00 in India.
  const now = clock.at(2026, 11, 7, 9, 0);
  const page = { hours: hours("12:00", "15:00"), durationMinutes: 90, stepMinutes: 30, bufferMinutes: 0, minNoticeMinutes: 0, daysAhead: 0 };
  const t = (id: string, capacity: number, extra: Partial<import("../src/lib/reservations/rules").Bookable> = {}) => ({ id, name: id, capacity, minParty: 1, sortOrder: 0, hours: null, ...extra });
  const tables = [t("T6", 6, { minParty: 3 }), t("T2", 2), t("T4", 4)];
  const slots = rules.resourceSlots(page, tables, new Map(), 2, clock, now);
  ok("a party of two is offered the two-seater first, then the four; never the six (three at least)", JSON.stringify(slots.map((s) => s.id)) === JSON.stringify(["T2", "T4"]), slots.map((s) => s.id));
  ok("…at 12:00, 12:30, 13:00 and 13:30 — every half hour that leaves 90 minutes before 15:00", slots[0]!.slots.map((d) => clock.time(d)).join(",") === ["12:00", "12:30", "13:00", "13:30"].map((h) => clock.time(clock.at(2026, 11, 7, Number(h.slice(0, 2)), Number(h.slice(3))))).join(","), slots[0]!.slots.map((d) => clock.time(d)));
  ok("staff may give the six-seater to two", rules.fits(t("T6", 6, { minParty: 3 }), 2, "staff") && !rules.fits(t("T6", 6, { minParty: 3 }), 2, "guest"));
  ok("nobody gets a table too small", !rules.fits(t("T2", 2), 3, "staff"));
  const busy = new Map([["T2", [{ start: clock.at(2026, 11, 7, 12, 30), end: clock.at(2026, 11, 7, 14, 0) }]]]);
  const taken = rules.resourceSlots(page, [t("T2", 2)], busy, 2, clock, now)[0]!.slots.map((d) => clock.time(d));
  ok("a time that runs into a booking isn't offered on that table", taken.length === 0, taken);
  const gap = rules.resourceSlots({ ...page, hours: hours("12:00", "18:00"), bufferMinutes: 30 }, [t("T2", 2)], busy, 2, clock, now)[0]!.slots[0];
  ok("…and the gap to reset the table is kept after it", gap !== undefined && clock.time(gap) === clock.time(clock.at(2026, 11, 7, 14, 30)), gap && clock.time(gap));
  const own = rules.resourceSlots(page, [t("T2", 2, { hours: hours("19:00", "22:00") })], new Map(), 2, clock, now)[0]!.slots;
  ok("a table's own hours win over the page's", own.length > 0 && own.every((d) => clock.parts(d).hour >= 19), own.map((d) => clock.time(d)));
  const quarter = rules.resourceSlots({ ...page, stepMinutes: 15 }, [t("T2", 2)], new Map(), 2, clock, now)[0]!.slots.length;
  ok("a page that starts every 15 minutes offers twice as many", quarter === 7, quarter);
  ok("the time a party gets goes to the smallest table free then", rules.pickResource(slots[0]!.slots[0]!, slots) === "T2");

  section("Nights");
  const stay = rules.stayRange(clock, "2026-12-10", 2, "14:00", "11:00");
  ok("two nights from the 10th: in at 14:00 on the 10th, out at 11:00 on the 12th", !!stay && clock.dateKey(stay.start) === "2026-12-10" && clock.dateKey(stay.end) === "2026-12-12" && clock.parts(stay.start).hour === 14 && clock.parts(stay.end).hour === 11);
  const rooms = [t("R1", 2), t("R2", 3)];
  const held = new Map([["R1", [{ start: stay!.start, end: stay!.end }]]]);
  const next = rules.stayRange(clock, "2026-12-11", 1, "14:00", "11:00")!;
  ok("a stay over a held one isn't given that room", JSON.stringify(rules.freeForStay(rooms, held, next.start, next.end, 2).map((r) => r.id)) === JSON.stringify(["R2"]));
  const after = rules.stayRange(clock, "2026-12-12", 1, "14:00", "11:00")!;
  ok("…but checking in the day another checks out is fine", rules.freeForStay(rooms, held, after.start, after.end, 2)[0]?.id === "R1");
  const days = rules.checkInDays({ checkInTime: "14:00", checkOutTime: "11:00", minNoticeMinutes: 0, daysAhead: 5, maxNights: 14 }, [t("R1", 2)], held, 2, 1, clock, now);
  ok("check-in days leave out the nights it's held", !days.includes("2026-12-10") && !days.includes("2026-12-11") && days.includes("2026-12-12"), days);

  section("States and covers");
  ok("booked → seated, no-show or cancelled", ["SEATED", "NO_SHOW", "CANCELLED"].every((s) => rules.canMove("BOOKED", s as never)) && !rules.canMove("BOOKED", "COMPLETED"));
  ok("seated → completed; a no-show can still arrive", rules.canMove("SEATED", "COMPLETED") && rules.canMove("NO_SHOW", "SEATED"));
  ok("off the waitlist into a table, never straight to completed", rules.canMove("WAITLIST", "BOOKED") && !rules.canMove("WAITLIST", "COMPLETED"));
  ok("rooms say checked in and out", rules.stateLabel("SEATED", "NIGHTS") === "Checked in" && rules.stateLabel("COMPLETED", "NIGHTS") === "Checked out");
  const at = (h: number) => clock.at(2026, 11, 7, h, 0);
  const covers = rules.coversByDay(
    [
      { startsAt: at(13), partySize: 4, status: "COMPLETED" },
      { startsAt: at(20), partySize: 2, status: "SEATED" },
      { startsAt: at(20), partySize: 6, status: "NO_SHOW" },
      { startsAt: at(21), partySize: 3, status: "CANCELLED" },
      { startsAt: at(21), partySize: 5, status: "BOOKED" },
    ],
    clock,
  );
  ok("covers: the people seated, not the no-shows, cancelled or still booked", JSON.stringify(covers) === JSON.stringify([{ day: "2026-12-07", covers: 6, parties: 2 }]), covers);
  ok("a page's address can't be manage, which is the guest's own link", rules.checkReservationPage({ slug: "manage", title: "x", description: "", mode: "SLOT", resourceIds: [], hours: ALL_DAY, durationMinutes: 90, stepMinutes: 30, bufferMinutes: 0, daysAhead: 30, minNoticeMinutes: 60, maxPartySize: 8, checkInTime: "14:00", checkOutTime: "11:00", maxNights: 14, waitlist: true, depositPerPerson: null, policy: "" }) !== null);

  section("The registry");
  const def = modules.getModuleDefinition("reservations");
  ok("Reservations is a module: free in every plan (the suggested split), waiting to be installed", !!def && def.inEveryPlan === true && def.offUntilInstalled === true && !def.soldSeparately, def && { inEveryPlan: def.inEveryPlan, offUntilInstalled: def.offUntilInstalled });
  ok("…its pages under Front desk", def?.navGroup === "Front desk" && def.navItems.map((i) => i.href).join(",") === "/reservations,/reservations/list,/reservations/setup");
  ok("…no longer on the way in the Marketplace", !catalogue.SOON_MODULES.some((m) => (m.key as string) === "reservations"));
  const booking = ["food_hospitality", "beauty_wellness", "travel", "events_creative"];
  ok("…and offered to the booking industries, Food & hospitality first", booking.every((k) => catalogue.MARKETPLACE_INDUSTRIES.find((i) => i.key === k)?.modules.includes("reservations")), booking.filter((k) => !catalogue.MARKETPLACE_INDUSTRIES.find((i) => i.key === k)?.modules.includes("reservations")));
  const triggers = TRIGGERS.filter((tr) => tr.type.startsWith("reservation."));
  ok("its three Automate triggers carry the module", triggers.length === 3 && triggers.every((tr) => tr.module === "reservations"), triggers.map((tr) => tr.type));
  ok("its report source is behind the module", FACT_SOURCES.find((s) => s.key === "reservations")?.moduleKey === "reservations");
  const notInstalled = new Set(["reservations"]);
  const hidden = PERMISSIONS.filter((p) => waitsToInstall(p.key, notInstalled)).map((p) => p.key).sort();
  ok("the role editor leaves out its permissions and its menu section where it isn't installed", JSON.stringify(hidden) === JSON.stringify(["reservations.manage", "reservations.setup", "reservations.view", sectionPermission("reservations")].sort()), hidden);
  ok("…and nothing where every module is installed", PERMISSIONS.every((p) => !waitsToInstall(p.key, new Set())));
  ok("…and never a permission shared with a module that is there", permissionModules("documents.view").length === 2 && !waitsToInstall("documents.view", new Set(["sales_documents"])));
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

const tenantOf = (dbUrl: string) =>
  ({
    id: randomUUID(),
    slug: "zzresv",
    name: "zzresv",
    status: "ACTIVE" as const,
    dbUrl,
    primaryHost: "zzresv.localhost",
    hosts: ["zzresv.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  }) as unknown as Tenant;

async function run(url: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const market = require("../src/actions/marketplace") as typeof import("../src/actions/marketplace");
  const { isModuleEnabled } = require("../src/actions/module") as typeof import("../src/actions/module");
  const { accessContextFor } = require("../src/lib/modules-access") as typeof import("../src/lib/modules-access");
  const { builderCatalog } = require("../src/lib/automate/catalog") as typeof import("../src/lib/automate/catalog");
  const { permissionsWaitingInstall } = require("../src/lib/staff/not-installed") as typeof import("../src/lib/staff/not-installed");
  const staff = require("../src/actions/reservations") as typeof import("../src/actions/reservations");
  const pub = require("../src/actions/reservations-public") as typeof import("../src/actions/reservations-public");
  const server = require("../src/lib/reservations/server") as typeof import("../src/lib/reservations/server");
  const { RESERVATION_HOOKS } = require("../src/lib/reservations/hooks") as typeof import("../src/lib/reservations/hooks");
  const deposits = require("../src/lib/reservations/deposits") as typeof import("../src/lib/reservations/deposits");
  const { linkWaitingGuests } = require("../src/lib/reservations/guests") as typeof import("../src/lib/reservations/guests");
  const { runReservationReminders } = require("../src/lib/reservations/messages") as typeof import("../src/lib/reservations/messages");
  const { reservationsSource } = require("../src/lib/reservations/report") as typeof import("../src/lib/reservations/report");
  /* eslint-enable @typescript-eslint/no-require-imports */
  // Phase 0 A's code is on this branch, so the hooks come filled (check:walk-ins drives them for real): emptied here to
  // prove the side that works without them, and put back after the stand-ins below.
  const wired = { ...RESERVATION_HOOKS };
  Object.assign(RESERVATION_HOOKS, { findOrCreateWalkIn: null, createDeposit: null, depositPayLink: null, confirmDeposit: null, cancelDeposit: null });

  const ONE = tenantOf(url);
  const events = (type: string, recordId: string) => db.automationEvent.count({ where: { type, recordId } });
  const page = (slug: string, extra: Partial<import("../src/lib/reservations/rules").PageInput> = {}) => ({
    slug,
    title: `${TAG} ${slug}`,
    description: "",
    mode: "SLOT",
    resourceIds: [] as string[],
    hours: ALL_DAY,
    durationMinutes: 90,
    stepMinutes: 30,
    bufferMinutes: 0,
    daysAhead: 3,
    minNoticeMinutes: 0,
    maxPartySize: 8,
    checkInTime: "14:00",
    checkOutTime: "11:00",
    maxNights: 14,
    waitlist: true,
    depositPerPerson: null as number | null,
    policy: "",
    ...extra,
  });
  const guest = (n: number, extra: Record<string, unknown> = {}) => ({ name: `${TAG} Guest ${n}`, phone: `98765 ${String(10000 + n).slice(-5)}`, elapsedMs: 5000, ...extra });

  await runAsTenant(ONE, async () => {
    section("Fixture");
    const owner = await db.user.create({ data: { name: `${TAG} Owner`, email: `owner${MAIL}`, passwordHash: "x".repeat(60), role: "ADMIN", isSuperAdmin: true }, select: { id: true, name: true, email: true, role: true } });
    ok("an owner, on Deskzo One", !!owner.id);
    browserUser = owner;

    section("Deskzo One, not installed: nothing shows");
    ok("not in the menu", !(await accessContextFor(owner.id)).openModules.includes("reservations"));
    ok("not open to anybody", !(await isModuleEnabled("reservations")));
    const catalog = await builderCatalog(owner.id);
    ok("its triggers aren't offered in Automate", catalog.triggers.filter((tr) => tr.type.startsWith("reservation.")).every((tr) => tr.offered === false));
    const waiting = await permissionsWaitingInstall();
    ok("its permissions aren't in the role editor", ["reservations.view", "reservations.manage", "reservations.setup", sectionPermission("reservations")].every((k) => waiting.has(k)), [...waiting]);
    // Other install-only modules (loyalty, the digital menu, …) wait too; nothing of a module that is there does.
    const installOnly = modules.MODULE_REGISTRY.filter((m) => m.offUntilInstalled).map((m) => m.key);
    const ofInstallOnly = (k: string) => installOnly.some((m) => k === sectionPermission(m)) || (permissionModules(k).length > 0 && permissionModules(k).every((m) => installOnly.includes(m)));
    ok("…and nothing else is hidden", [...waiting].every(ofInstallOnly), [...waiting]);
    ok("the desk's actions refuse", (await refused(() => staff.reservationDay())) && (await refused(() => staff.takeReservation({ party: 2, name: "x" }))));
    ok("the public actions say it's closed", (await pub.reservationTimes("anything")) === null);

    section("Installed");
    const installed = await market.installModule("reservations");
    ok("the owner installs it from the Marketplace", installed.ok && installed.data.installed.some((m) => m.key === "reservations"), installed);
    ok("in the menu now", (await accessContextFor(owner.id)).openModules.includes("reservations"));
    ok("its triggers offered", (await builderCatalog(owner.id)).triggers.filter((tr) => tr.type.startsWith("reservation.")).every((tr) => tr.offered === undefined));
    ok("its permissions back in the role editor", !(await permissionsWaitingInstall()).has("reservations.view"));

    section("A café sets up");
    const made: string[] = [];
    for (const [name, capacity] of [["T1", 2], ["T2", 2], ["T3", 4], ["T4", 4]] as const) {
      const r = await staff.saveResource(null, { kind: "TABLE", name, mode: "SLOT", capacity, minParty: 1, area: "Indoor", online: true, notes: "", hours: null });
      if (r.ok) made.push(r.data.id);
    }
    ok("four tables", made.length === 4);
    const bad = await staff.saveResource(null, { kind: "TABLE", name: "", mode: "SLOT", capacity: 2, minParty: 1, area: "", online: true, notes: "", hours: null });
    ok("a nameless one is refused", !bad.ok);
    const cafe = await staff.saveReservationPage(null, page("zz-cafe"));
    ok("a page at /reserve/zz-cafe", cafe.ok && cafe.data.slug === "zz-cafe", cafe);
    ok("its address can't be taken twice", !(await staff.saveReservationPage(null, page("zz-cafe"))).ok);
    const [l1] = made;
    const lock = await staff.saveReservationPage(null, page("zz-lock", { resourceIds: [l1!], waitlist: false }));
    ok("and a page with one table, for the race", lock.ok);

    section("A guest books");
    const times = await pub.reservationTimes("zz-cafe", 2);
    ok("times are offered for two", !!times && times.days.length >= 2 && times.what === "table", times && { days: times.days.length, what: times.what });
    const t0 = times!.days[1]!.slots[0]!;
    const booked = await pub.makeReservation("zz-cafe", { start: t0, party: 2, ...guest(1), whatsapp: true });
    ok("booked", booked.ok && booked.data.status === "BOOKED" && /^R-\d+$/.test(booked.data.ref) && booked.data.manage.length >= 20, booked);
    const row = booked.ok ? await db.reservation.findFirst({ where: { guestName: `${TAG} Guest 1` } }) : null;
    ok("…on the smallest table that holds them", row?.resourceId === made[0] || row?.resourceId === made[1], row?.resourceId);
    ok("…the phone kept as one number", row?.guestPhone === "+91 98765 10001", row?.guestPhone);
    const agreed = row?.guestConsent as { whatsapp?: boolean; marketing?: boolean; how?: string } | null | undefined;
    ok("…what they agreed to, as given on the form", agreed?.whatsapp === true && agreed.marketing === false && agreed.how === "FORM", row?.guestConsent);
    ok("…the link kept only as a hash", !!row?.tokenHash && booked.ok && row.tokenHash !== booked.data.manage);
    ok("…and Automate hears it", !!row && (await events("reservation.made", row.id)) === 1);
    const robot = await pub.makeReservation("zz-cafe", { start: t0, party: 2, ...guest(2), website: "http://spam.example" });
    ok("a robot filling the hidden field is thanked, and nothing kept", robot.ok && (await db.reservation.count({ where: { guestName: `${TAG} Guest 2` } })) === 0);
    const hasty = await pub.makeReservation("zz-cafe", { start: t0, party: 2, ...guest(3), elapsedMs: 300 });
    ok("…nor one answered faster than anybody reads", hasty.ok && (await db.reservation.count({ where: { guestName: `${TAG} Guest 3` } })) === 0);
    const big = await pub.makeReservation("zz-cafe", { start: t0, party: 9, ...guest(4) });
    ok("more than the page takes online is refused", !big.ok);

    const phoneOnce = { name: `${TAG} Often`, phone: "98765 55555", elapsedMs: 5000 };
    const often = [];
    for (const i of [2, 4, 8, 10]) often.push(await pub.makeReservation("zz-cafe", { start: times!.days[1]!.slots[i]!, party: 2, ...phoneOnce }));
    ok("one phone books three times a day at most", often.slice(0, 3).every((r) => r.ok) && !often[3]!.ok, often.map((r) => r.ok));

    section("Six guests race for the last table");
    // A time the race's one table is free at: the last offered on its own page, which nothing above has touched.
    const lockTimes = await pub.reservationTimes("zz-lock", 2);
    const raceAt = new Date(lockTimes!.days.at(-1)!.slots[0]!);
    const race = await Promise.all(Array.from({ length: 6 }, (_, i) => server.reserve("zz-lock", { start: raceAt.toISOString(), party: 2, name: `${TAG} Racer ${i}`, phone: `98111 2222${i}` }, `203.0.113.${i + 1}`)));
    const won = race.filter((r) => r.ok && r.status === "BOOKED");
    ok("one of them gets it", won.length === 1, race.map((r) => (r.ok ? r.status : r.error)));
    ok("…the others are told it has gone", race.filter((r) => !r.ok).length === 5);
    ok("…and the table holds one booking then", (await db.reservation.count({ where: { resourceId: l1, startsAt: raceAt, status: "BOOKED" } })) === 1);

    section("The desk's day");
    const day = clock.dateKey(new Date(t0));
    const view = await staff.reservationDay(day);
    const mine = view?.reservations.find((r) => r.guestName === `${TAG} Guest 1`);
    ok("the booking is on the day, on its table", !!mine && mine.resourceId === row?.resourceId && view!.resources.length === 4, view && { n: view.reservations.length });
    ok("…two people still expected among the rest", (view?.covers.expected ?? 0) >= 2);
    const seat = await staff.markReservation(mine!.id, "SEATED");
    ok("seated", seat.ok && (await db.reservation.findUnique({ where: { id: mine!.id } }))?.status === "SEATED", seat);
    const done = await staff.markReservation(mine!.id, "COMPLETED");
    ok("finished", done.ok && !!(await db.reservation.findUnique({ where: { id: mine!.id } }))?.completedAt);
    const wrong = await staff.markReservation(mine!.id, "NO_SHOW");
    ok("a finished party can't be a no-show", !wrong.ok);
    const covered = await staff.reservationCovers(day, day);
    ok("covers count them", covered?.[0]?.covers === 2 && covered[0].parties === 1, covered);
    const from = clock.startOfDay(day)!;
    const rows = await reservationsSource.load({ userId: owner.id, from, to: clock.endOfDay(day)!, dateColumn: "startsAt" });
    const coversMeasure = reservationsSource.measures.find((m) => m.key === "covers")!;
    ok("…and so does Reports' Reservations source", rows.reduce((n, r) => n + coversMeasure.value(r), 0) === 2, rows.length);

    section("A walk-in");
    const walk = await staff.takeReservation({ walkIn: true, party: 3, name: `${TAG} Walk-in` });
    const walked = walk.ok ? await db.reservation.findUnique({ where: { id: walk.data.id } }) : null;
    ok("seated now, on a four", walked?.status === "SEATED" && walked.source === "WALK_IN" && (walked.resourceId === made[2] || walked.resourceId === made[3]), walk);
    ok("…made, as far as Automate is concerned", !!walked && (await events("reservation.made", walked.id)) === 1);

    section("The guest's own link");
    const later = await pub.makeReservation("zz-cafe", { start: times!.days[1]!.slots[12]!, party: 2, ...guest(5) });
    const token = later.ok ? later.data.manage : "";
    const seen = await pub.myReservation(token);
    ok("it opens their reservation, still open to change", !!seen && seen.open && seen.party === 2 && seen.days.length > 0, seen && { open: seen.open, days: seen.days.length });
    ok("a made-up link opens nothing", (await pub.myReservation("x".repeat(32))) === null);
    const bigger = await pub.changeMyReservation(token, { party: 4 });
    const moved = await db.reservation.findFirst({ where: { guestName: `${TAG} Guest 5` } });
    ok("four coming now: moved to a four-seater", bigger.ok && moved?.partySize === 4 && (moved.resourceId === made[2] || moved.resourceId === made[3]), bigger);
    const told = await db.notification.count({ where: { userId: owner.id, title: { contains: "changed their reservation" } } });
    ok("…and the desk told", told >= 1);
    const gone = await pub.cancelMyReservation(token, "Plans changed");
    const cancelled = await db.reservation.findUnique({ where: { id: moved!.id } });
    ok("cancelled by the guest, with their reason", gone.ok && cancelled?.status === "CANCELLED" && cancelled.cancelledBy === "guest" && cancelled.cancelReason === "Plans changed", gone);
    ok("…Automate hears it", (await events("reservation.cancelled", moved!.id)) === 1);
    ok("…and it can't be cancelled twice", !(await pub.cancelMyReservation(token, "")).ok);

    section("The waitlist");
    const at = times!.days[2]!.slots[4]!;
    const full = [];
    for (let i = 0; i < 4; i++) full.push(await staff.takeReservation({ at: clock.input(at), party: 2, name: `${TAG} Full ${i}` }));
    ok("staff fill every table at one time", full.every((r) => r.ok), full.map((r) => (r.ok ? "ok" : r.error)));
    const wait = await pub.makeReservation("zz-cafe", { start: at, party: 2, ...guest(6), waitlist: true });
    const waitRow = await db.reservation.findFirst({ where: { guestName: `${TAG} Guest 6` } });
    ok("nothing free: a guest asking joins the waitlist", wait.ok && wait.data.status === "WAITLIST" && waitRow?.resourceId === null, wait);
    ok("…which isn't a booking to Automate", !!waitRow && (await events("reservation.made", waitRow.id)) === 0);
    const noWait = await pub.makeReservation("zz-cafe", { start: at, party: 2, ...guest(7) });
    ok("…and one not asking is told it's gone", !noWait.ok);
    const freed = full[0]!.ok ? full[0]!.data.id : "";
    await staff.markReservation(freed, "CANCELLED", { reason: "Called to cancel" });
    const freedTable = (await db.reservation.findUnique({ where: { id: freed } }))?.resourceId ?? null;
    const offered = await db.notification.count({ where: { userId: owner.id, title: { contains: "waiting" } } });
    ok("a table freed: the desk is told who is waiting", offered >= 1);
    const noTable = await staff.markReservation(waitRow!.id, "BOOKED");
    ok("off the waitlist needs a table", !noTable.ok);
    const given = await staff.markReservation(waitRow!.id, "BOOKED", { resourceId: freedTable });
    ok("given the freed table", given.ok && (await db.reservation.findUnique({ where: { id: waitRow!.id } }))?.resourceId === freedTable, given);
    ok("…and now it's a booking to Automate", (await events("reservation.made", waitRow!.id)) === 1);

    section("A no-show");
    const noShow = full[1]!.ok ? full[1]!.data.id : "";
    const marked = await staff.markReservation(noShow, "NO_SHOW");
    ok("marked", marked.ok && !!(await db.reservation.findUnique({ where: { id: noShow } }))?.noShowAt);
    ok("…and announced", (await events("reservation.no_show", noShow)) === 1);
    const list = await staff.reservationList({ status: "NO_SHOW" });
    ok("the list finds it by status", !!list?.rows.some((r) => r.id === noShow));
    const byPhone = await staff.reservationList({ q: "10001" });
    ok("…and a guest by the last digits of their phone", !!byPhone?.rows.some((r) => r.guestName === `${TAG} Guest 1`), byPhone?.rows.length);

    section("Rooms by the night");
    const room = await staff.saveResource(null, { kind: "ROOM", name: "R1", mode: "NIGHTS", capacity: 2, minParty: 1, area: "", online: true, notes: "", hours: null });
    const stays = await staff.saveReservationPage(null, page("zz-rooms", { mode: "NIGHTS", daysAhead: 10, maxPartySize: 2 }));
    ok("a room and a page for it", room.ok && stays.ok);
    const nights = await pub.reservationTimes("zz-rooms", 2, 2);
    const inDay = nights?.checkInDays[2];
    const stayed = inDay ? await pub.makeReservation("zz-rooms", { day: inDay, nights: 2, party: 2, ...guest(8) }) : null;
    ok("two nights booked", !!stayed?.ok && stayed.data.status === "BOOKED", stayed);
    const overlap = inDay ? await pub.makeReservation("zz-rooms", { day: inDay, nights: 1, party: 2, ...guest(9) }) : null;
    ok("a night over it can't be had", !!overlap && (!overlap.ok || overlap.data.status === "WAITLIST"), overlap);
    const after = await pub.reservationTimes("zz-rooms", 2, 1);
    ok("…and isn't offered", !!after && !!inDay && !after.checkInDays.includes(inDay), after?.checkInDays);

    section("Phase 0 A's walk-ins and deposits (stand-ins of the published interface)");
    const asked: string[] = [];
    const refunds: { noShow?: boolean; throughGateway?: boolean }[] = [];
    RESERVATION_HOOKS.findOrCreateWalkIn = async (input) => {
      const name = input.name ?? input.phone;
      const company = await db.company.create({ data: { name: `${name} ${randomUUID().slice(0, 6)}`, normalizedName: `${TAG.toLowerCase()} ${randomUUID()}`, createdById: owner.id } });
      const contact = await db.contact.create({ data: { companyId: company.id, name, phone: input.phone } });
      return { ok: true, walkIn: { companyId: company.id, contactId: contact.id, name, phone: input.phone, created: true } };
    };
    RESERVATION_HOOKS.createDeposit = async (input) => {
      asked.push(input.purpose);
      return { ok: true, deposit: { id: `dep-${randomUUID()}`, ref: "DEP-1", amount: input.amount, source: input.source, state: "requested", paidAt: null, link: null } };
    };
    RESERVATION_HOOKS.depositPayLink = async (id) => ({ ok: true, link: { url: `https://pay.example.invalid/${id}`, amount: 0 } });
    RESERVATION_HOOKS.confirmDeposit = async () => null;
    RESERVATION_HOOKS.cancelDeposit = async (input) => {
      refunds.push({ noShow: input.noShow, throughGateway: input.refund?.throughGateway });
      return { ok: true, refunded: 200, kept: 0 };
    };
    try {
      const linked = await linkWaitingGuests();
      const one = await db.reservation.findFirst({ where: { guestName: `${TAG} Guest 1` } });
      ok("guests booked before are linked to a customer, with their contact", linked > 0 && !!one?.companyId && !!one.contactId, linked);
      const dep = await staff.saveReservationPage(null, page("zz-deposit", { depositPerPerson: 100 }));
      ok("a page asking ₹100 a guest", dep.ok);
      const shown = await pub.reservationTimes("zz-deposit", 2);
      ok("…says so before they book", shown?.depositPerPerson === 100);
      const paid = await pub.makeReservation("zz-deposit", { start: shown!.days[2]!.slots[20]!, party: 2, ...guest(10) });
      ok("booked with a ₹200 deposit and a link to pay it", paid.ok && paid.data.deposit === 200 && !!paid.data.payUrl?.startsWith("https://pay.example.invalid/"), paid);
      ok("…asked for the table and the time", asked.length === 1 && /Table for 2/.test(asked[0]!), asked);
      const withDep = await db.reservation.findFirst({ where: { guestName: `${TAG} Guest 10` } });
      ok("…on the guest's customer", !!withDep?.companyId && Number(withDep.depositDue) === 200 && !!withDep.depositRef);
      await deposits.onDepositPaid({ id: withDep!.depositRef!, source: { type: "reservation", id: withDep!.id }, paidAt: new Date().toISOString() });
      ok("paid: the booking says so", !!(await db.reservation.findUnique({ where: { id: withDep!.id } }))?.depositPaidAt);
      await deposits.onDepositPaid({ id: "some-other-deposit", source: { type: "reservation", id: withDep!.id }, paidAt: null });
      ok("…and another deposit's payment changes nothing", (await db.reservation.findUnique({ where: { id: withDep!.id } }))?.depositRef === withDep!.depositRef);
      const off = await staff.markReservation(withDep!.id, "CANCELLED", { reason: "Changed plans" });
      ok("cancelled: the deposit is cancelled, refunded through the gateway", off.ok && refunds.length === 1 && refunds[0]!.throughGateway === true && refunds[0]!.noShow === false, refunds);
    } finally {
      Object.assign(RESERVATION_HOOKS, wired);
    }

    section("Reminders");
    const reminders = await runReservationReminders(new Date());
    ok("reminders run, and send nothing without the message templates (session D's keys)", reminders.sent === 0, reminders);

    section("Taken away");
    const away = await market.uninstallModule("reservations");
    ok("taken away", away.ok, away);
    ok("the public page is closed", (await pub.reservationTimes("zz-cafe")) === null && !(await pub.makeReservation("zz-cafe", { start: t0, party: 2, ...guest(11) })).ok);
    ok("…and every reservation kept", (await db.reservation.count()) > 10);
    browserUser = null;
  });
}

async function main() {
  pure();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  const { directClient } = require("../src/lib/tenancy/direct-client") as typeof import("../src/lib/tenancy/direct-client");
  const name = `${realName}_phase0b`;
  const url = withDatabase(realUrl, name);
  const real = directClient(realUrl, { max: 1 });
  const countRows = () => real.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from "system_modules"`).then((r) => String(r[0]?.n), () => "not migrated");
  const realBefore = await countRows();
  const admin = directClient(withDatabase(realUrl, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url }, timeout: 10 * 60 * 1000 });
    ok("built from the migrations", true);
    process.env.DATABASE_URL = url;
    process.env.CONTROL_DATABASE_URL = "";
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    closeAll = () => db.$disconnect();
    await run(url);
  } finally {
    await closeAll?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${name}'`);
    ok("the scratch database is dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  section("The real workspace was not touched");
  const realAfter = await countRows();
  await real.$disconnect();
  ok("its module switches are as they were", realAfter === realBefore, { realBefore, realAfter });
  console.log(failures === 0 ? `\nAll ${passes} reservations checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
