/**
 * check:biometric-refusals — why a terminal is turned away, on screen, and a lockout that no longer shuts out terminals
 * that prove themselves (owner, 30 Nov 2026: Wroffy's four terminals silent since 27 Nov, the only record of why in the
 * server's log; src/lib/hr/device-refusals.ts, src/app/api/biometric/iclock/[[...path]]/route.ts):
 *
 *   · a call from outside its address list: refused, and Biometric says so — the address it came from, offered for
 *     "Accepted from"; a Cloudflare address is not offered, and the hint names TRUST_PROXY_CLOUDFLARE;
 *   · no address known (no TRUST_PROXY): refused, said as the server not seeing addresses;
 *   · an upload with no list, key or "any address": the terminal is seen, its upload refused, and that is said;
 *   · eight unknown serials from an address lock it — and a terminal calling from inside its own list there still gets
 *     through, while one accepted from any address does not;
 *   · a good call later: the refusal no longer shows.
 *
 * Its own terminals (ZZREFUSE…), removed with their refusals. Run against the full local database.
 *
 *   npm run check:biometric-refusals
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
process.env.TRUST_PROXY = "1";
delete process.env.TRUST_PROXY_CLOUDFLARE;

const TAG = "ZZREFUSE";
const HOST = "deskzo.localhost:3000";
const requestHeaders = new Headers({ host: HOST, "user-agent": "check:biometric-refusals", "x-forwarded-for": "198.51.100.72" });
let browserUser: { id: string; name: string; email: string; role: string } | null = null;

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "next/headers") return { headers: async () => requestHeaders, cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set() {}, delete() {} }) };
  if (request === "@/lib/auth") {
    return { auth: async () => (browserUser ? { user: browserUser, expires: "" } : null), signIn: async () => {}, signOut: async () => {}, handlers: {} };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};

async function cleanup() {
  const devices = await db.biometricDevice.findMany({ where: { serialNumber: { startsWith: TAG } }, select: { id: true } });
  await db.biometricDeviceRefusal.deleteMany({ where: { deviceId: { in: devices.map((d) => d.id) } } });
  await db.biometricPunch.deleteMany({ where: { deviceId: { in: devices.map((d) => d.id) } } });
  await db.biometricDevice.deleteMany({ where: { id: { in: devices.map((d) => d.id) } } });
}

async function main() {
  await cleanup();
  const boss = await db.user.findFirst({ where: { isSuperAdmin: true, active: true }, select: { id: true, name: true, email: true, role: true } });
  if (!boss) throw new Error("the workspace has no active super admin to act as HR");
  browserUser = { id: boss.id, name: boss.name, email: boss.email, role: boss.role };

  /* eslint-disable @typescript-eslint/no-require-imports */
  const bio = require("../src/actions/biometric") as typeof import("../src/actions/biometric");
  const iclock = require("../src/app/api/biometric/iclock/[[...path]]/route") as typeof import("../src/app/api/biometric/iclock/[[...path]]/route");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const hello = async (serial: string, from: string | null) =>
    (
      await iclock.GET(new Request(`http://${HOST}/iclock/cdata?SN=${serial}&options=all`, { headers: { host: HOST, ...(from ? { "x-forwarded-for": from } : {}) } }), {
        params: Promise.resolve({ path: ["cdata"] }),
      })
    ).status;
  const upload = async (serial: string, from: string) =>
    (
      await iclock.POST(new Request(`http://${HOST}/iclock/cdata?SN=${serial}&table=ATTLOG`, { method: "POST", headers: { host: HOST, "x-forwarded-for": from }, body: "zz-1\t2026-11-01 09:30:00\t0\t1\t0\t0" }), {
        params: Promise.resolve({ path: ["cdata"] }),
      })
    ).status;
  const shown = async (serial: string) => (await bio.listBiometricDevices()).find((d) => d.serialNumber === serial)?.refusal ?? null;

  try {
    const stamp = Date.now().toString(36).toUpperCase();
    const listed = `${TAG}L${stamp}`;
    const anyAddress = `${TAG}A${stamp}`;
    const bare = `${TAG}B${stamp}`;
    await db.biometricDevice.create({ data: { serialNumber: listed, name: `${TAG} listed`, allowedIps: ["203.0.113.7"] } });
    await db.biometricDevice.create({ data: { serialNumber: anyAddress, name: `${TAG} any`, acceptAnyAddress: true } });
    await db.biometricDevice.create({ data: { serialNumber: bare, name: `${TAG} bare` } });

    // ── The secret address without a hyphen (owner, 30 Nov 2026: a keypad with no "-") ──
    const { readFileSync } = await import("node:fs");
    const config = readFileSync("next.config.ts", "utf8");
    ok("/iclockk/<key>/iclock/… reaches the same handler as /iclock-k/<key>/iclock/…", config.includes('{ source: "/iclockk/:key/iclock/:path*", destination: "/api/biometric/key/:key/iclock/:path*" }') && config.includes('{ source: "/iclock-k/:key/iclock/:path*", destination: "/api/biometric/key/:key/iclock/:path*" }'));
    ok("  and the proxy leaves it alone, as anything starting iclock", /\(\?!iclock\|/.test(readFileSync("src/proxy.ts", "utf8")));
    ok("  the dialog offers it", readFileSync("src/components/hr/biometric-devices.tsx", "utf8").includes('address.replace("/iclock-k/", "/iclockk/")'));

    // ── From outside its list ──
    ok("Outside its list: refused", (await hello(listed, "198.18.40.1")) === 401);
    let r = await shown(listed);
    ok("  Biometric says why, with the address it came from", r?.reason === "ADDRESS" && r.fromAddress === "198.18.40.1" && r.words.includes("198.18.40.1"), r);
    ok("  and offers that address for Accepted from", r?.suggest === "198.18.40.1", r);
    ok("A Cloudflare address: refused, not offered, and the hint names TRUST_PROXY_CLOUDFLARE", (await hello(listed, "104.16.0.10")) === 401 && (await shown(listed))?.suggest === null && /TRUST_PROXY_CLOUDFLARE/.test((await shown(listed))?.hint ?? ""), await shown(listed));

    process.env.TRUST_PROXY = "0";
    const blind = await hello(listed, "198.18.40.2");
    process.env.TRUST_PROXY = "1";
    r = await shown(listed);
    ok("No address known (no TRUST_PROXY): refused, said as the server not seeing addresses", blind === 401 && r?.reason === "NO_ADDRESS" && /TRUST_PROXY/.test(r.hint ?? ""), r);

    // ── Seen, but its upload refused ──
    ok("No list, key or any address: its handshake is answered", (await hello(bare, "198.18.41.1")) === 200);
    ok("  its upload refused", (await upload(bare, "198.18.41.1")) === 403);
    r = await shown(bare);
    ok("  and Biometric says so, offering the address", r?.reason === "UPLOAD_NOT_ALLOWED" && r.suggest === "198.18.41.1", r);

    // ── The lockout ──
    for (let i = 0; i < 9; i++) await hello(`${TAG}X${stamp}${i}`, "203.0.113.7");
    ok("Nine unknown serials from 203.0.113.7: the next unknown one isn't even looked up", (await hello(`${TAG}Y${stamp}`, "203.0.113.7")) === 401);
    ok("  a terminal calling from inside its own list there still gets through", (await hello(listed, "203.0.113.7")) === 200);
    ok("  and its refusal no longer shows", (await shown(listed)) === null, await shown(listed));
    ok("  one accepted from any address, which proves nothing, is held off", (await hello(anyAddress, "203.0.113.7")) === 401);
    r = await shown(anyAddress);
    ok("  and Biometric says why", r?.reason === "LOCKED_OUT" && /too many unknown terminals/.test(r.words), r);
    ok("  from elsewhere it gets through as before", (await hello(anyAddress, "198.18.42.1")) === 200);
  } finally {
    await cleanup();
    await db.$disconnect();
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await cleanup().catch(() => undefined);
  await db.$disconnect();
  process.exit(1);
});
