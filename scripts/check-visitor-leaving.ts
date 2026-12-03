/**
 * Visitors signing themselves out (owner, 30 Nov 2026: "Leaving? Sign out" on the reception tablet, and the welcome
 * email with a sign-out link; src/lib/visitors/leaving.ts, src/lib/visitors/welcome-mail.ts).
 *
 *   1. Finding today's visit: by badge number or the phone signed in with; only today's, only still in; several
 *      matches are no match. What "is this you?" shows: first name and initial, never the phone or email.
 *   2. Signing out: once, marked as the tablet's, nobody's name on it, the host told.
 *   3. The welcome email: to the address given, with the badge and a one-time link kept only as its hash.
 *   4. The link: opens without changing anything, signs out once, then says so; a made-up link and an earlier day's
 *      say it has run out.
 *   5. The tablet's actions: the desk's lock on wrong numbers, the number asked again before signing out; the email
 *      sent after the tablet has its answer; the visitor book says how it was signed out.
 *
 * Nothing is emailed (a stand-in takes the mail). On the local database, every row named ZZPROBE_LEAVE, removed in a
 * finally.
 *
 *   npm run check:visitor-leaving
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const TAG = "ZZPROBE_LEAVE";
const MAIL = "@zzprobe-leave.invalid";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function cleanup() {
  await db.visitorEntry.deleteMany({ where: { name: { startsWith: TAG } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MAIL } }, select: { id: true } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const leaving = require("../src/lib/visitors/leaving") as typeof import("../src/lib/visitors/leaving");
  const welcome = require("../src/lib/visitors/welcome-mail") as typeof import("../src/lib/visitors/welcome-mail");
  /* eslint-enable @typescript-eslint/no-require-imports */

  ok("a short name is the first name and an initial", leaving.shortName("Rohit Kumar Bhardwaj") === "Rohit B." && leaving.shortName("Kundan") === "Kundan");

  await cleanup();
  const mails: { to: string; subject: string; text: string; link: string }[] = [];
  welcome.setWelcomeTestMailer(async (m) => {
    mails.push(m);
  });
  try {
    const host = await db.user.create({ data: { name: "Zzprobe Anamika Singh", email: `host${MAIL}`, role: "SUPPORT", active: true, passwordHash: "!zzprobe-no-sign-in" }, select: { id: true } });
    const now = new Date();
    const visit = (data: Record<string, unknown>) => db.visitorEntry.create({ data: { name: `${TAG} Rohit Bhardwaj`, phone: "+91 99000 09901", hostUserId: host.id, checkedInAt: now, badgeNo: 9901 % 1000, email: `rohit${MAIL}`, company: "Zzprobe Co", ...data } as never, select: { id: true } });
    const rohit = await visit({});
    const twin = await visit({ name: `${TAG} Twin`, phone: "+91 99000 09902", badgeNo: 902 });
    await visit({ name: `${TAG} Twin two`, phone: "+91 99000 09903", badgeNo: 902 });
    const yesterday = await visit({ name: `${TAG} Yesterday`, phone: "+91 99000 09904", badgeNo: 904, checkedInAt: new Date(now.getTime() - 30 * 3_600_000) });

    console.log("\n1. Finding today's visit");
    ok("by badge number", (await leaving.matchLeaving("901")) === rohit.id);
    ok("by the phone signed in with, however it's typed", (await leaving.matchLeaving("9900009901")) === rohit.id && (await leaving.matchLeaving("+91 99000 09901")) === rohit.id);
    ok("two visitors with one badge number: no match", (await leaving.matchLeaving("902")) === "many");
    ok("a visit from an earlier day isn't found here", (await leaving.matchLeaving("+91 99000 09904")) === null);
    ok("five or six digits match nothing (neither a badge nor a phone)", (await leaving.matchLeaving("99000")) === null);
    const view = await leaving.leavingView(rohit.id);
    ok("'is this you?' shows the short name and the host's, not the phone or email", view?.shortName.startsWith("ZZPROBE_LEAVE") === true && view.hostShort === "Zzprobe S." && !JSON.stringify(view).includes("99000") && !JSON.stringify(view).includes(MAIL), view);

    console.log("\n2. The welcome email");
    const sent = await welcome.emailVisitorWelcome(rohit.id);
    const mail = mails[0];
    ok("goes to the address given, with the badge", sent.sent && mail?.to === `rohit${MAIL}` && /badge #901/i.test(mail.subject), { sent, subject: mail?.subject });
    const token = mail?.link.split("/kiosk/leave/")[1] ?? "";
    ok("carries a sign-out link on the workspace's address", /\/kiosk\/leave\/[\w-]{20,}$/.test(mail?.link ?? "") && (mail?.text ?? "").includes(mail!.link));
    const exit = await db.visitorExit.findUnique({ where: { entryId: rohit.id }, select: { tokenHash: true, emailedAt: true } });
    ok("the link is kept only as its hash", !!exit?.tokenHash && exit.tokenHash !== token && exit.tokenHash.length === 64 && !!exit.emailedAt);
    await db.visitorEntry.update({ where: { id: twin.id }, data: { email: null } });
    ok("no address, no email", !(await welcome.emailVisitorWelcome(twin.id)).sent && mails.length === 1);

    console.log("\n3. The link");
    const opened = await leaving.visitForLink(token);
    ok("opening it changes nothing", opened.state === "open" && (await db.visitorEntry.findUnique({ where: { id: rohit.id }, select: { status: true } }))?.status === "IN");
    ok("a made-up link has run out", (await leaving.visitForLink("x".repeat(32))).state === "gone");
    const out = await leaving.signOutByLink(token);
    const after = await db.visitorEntry.findUnique({ where: { id: rohit.id }, select: { status: true, checkedOutAt: true, closedById: true, exit: { select: { via: true, tokenHash: true } } } });
    ok("pressing it signs them out, nobody's name on it, marked as the link's", out.ok && after?.status === "OUT" && !!after.checkedOutAt && after.closedById === null && after.exit?.via === "LINK", after);
    ok("  the host is told they've left", (await db.notification.count({ where: { userId: host.id, title: { contains: "has left" } } })) === 1);
    ok("  opened again, the link says they're signed out, and can't sign out twice", (await leaving.visitForLink(token)).state === "done" && !(await leaving.signOutByLink(token)).ok);
    const yLink = await leaving.issueLeaveLink(yesterday.id);
    ok("an earlier day's link has run out", (await leaving.visitForLink(yLink!)).state === "gone");

    console.log("\n4. At the tablet");
    const second = await visit({ name: `${TAG} Second`, phone: "+91 99000 09905", badgeNo: 905 });
    const atTablet = await leaving.signVisitOut(second.id, "TABLET");
    ok("signed out at the tablet, marked so", atTablet.ok && (await db.visitorExit.findUnique({ where: { entryId: second.id }, select: { via: true } }))?.via === "TABLET");
    ok("a second press says they're already out", !(await leaving.signVisitOut(second.id, "TABLET")).ok);
    ok("the visitor book reads how each was signed out", (await leaving.exitsOf([rohit.id, second.id])).get(rohit.id) === "LINK" && (await leaving.exitsOf([second.id])).get(second.id) === "TABLET");
  } finally {
    welcome.setWelcomeTestMailer(null);
    await cleanup();
    ok("everything named for this check is gone", (await db.visitorEntry.count({ where: { name: { startsWith: TAG } } })) === 0);
  }

  console.log("\n5. The tablet's actions and pages");
  const src = (p: string) => readFileSync(p, "utf8");
  const pub = src("src/actions/visitor-public.ts");
  const find = pub.slice(pub.indexOf("export async function kioskFindLeaving"), pub.indexOf("export async function kioskSignOut"));
  ok("wrong numbers count against the desk's lock", /lookupThrottle\(kiosk, now\)/.test(find) && /failedLookups: throttle\.nextCount/.test(find));
  ok("the number is asked again before signing out", /matchLeaving\(capped\(query, 30\)\)/.test(pub.slice(pub.indexOf("export async function kioskSignOut"))));
  ok("the welcome email goes after the tablet has its answer, from both sign-ins", (pub.match(/await tenantAfter\(\(\) => emailVisitorWelcome\(entry\.id\)\)/g) ?? []).length === 2);
  ok("the link's page only signs out on a press", !/signOutByLink|signOutWithLink/.test(src("src/app/(public)/kiosk/leave/[token]/page.tsx")) && /signOutWithLink\(token\)/.test(src("src/components/visitors/leave-by-link.tsx")));
  ok("the tablet's start screen offers it", /Leaving\? Sign out/.test(src("src/components/visitors/kiosk-form.tsx")));
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll visitor sign-out checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => undefined);
    process.exit(1);
  });
