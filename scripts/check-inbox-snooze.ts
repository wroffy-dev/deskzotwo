/**
 * Snoozing a conversation (owner, 27 Nov 2026 — Deskzo Inbox phase 1; src/lib/inbox/server.ts `snoozeConversation`):
 * out of Mine, Unassigned and All open and into Snoozed until its time, woken by the customer writing, by closing, or by
 * hand; refused for a closed one, a time gone by, or longer than 30 days.
 *
 * On the local database, every row named ZZPROBE_SNOOZE, removed in a finally.
 *
 *   npm run check:inbox-snooze
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const TAG = "ZZPROBE_SNOOZE";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function cleanup() {
  const channels = await db.inboxChannel.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
  await db.conversation.deleteMany({ where: { channelId: { in: channels.map((c) => c.id) } } });
  await db.inboxChannel.deleteMany({ where: { id: { in: channels.map((c) => c.id) } } });
}

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const server = require("../src/lib/inbox/server") as typeof import("../src/lib/inbox/server");
  await cleanup();
  try {
    const someone = await db.user.findFirstOrThrow({ where: { active: true }, select: { id: true } });
    const viewer = { id: someone.id, viewAll: true };
    const channel = await db.inboxChannel.create({ data: { kind: "WEB", name: `${TAG} site`, publicKey: `zzsnooze-${Date.now()}` } });
    const c = await db.conversation.create({ data: { channelId: channel.id, kind: "WEB", customerName: `${TAG} visitor`, lastCustomerAt: new Date() } });
    const listed = async (view: import("../src/lib/inbox/server").InboxView) => (await server.listConversations(viewer, { view, channelId: channel.id })).find((r) => r.id === c.id);

    ok("an open conversation is in All open", !!(await listed("open")));
    ok("a time gone by is refused", !(await server.snoozeConversation(viewer, c.id, new Date(Date.now() - 60_000))).ok);
    ok("longer than 30 days is refused", !(await server.snoozeConversation(viewer, c.id, new Date(Date.now() + server.SNOOZE_MAX_MS + 3_600_000))).ok);
    const until = new Date(Date.now() + 4 * 3_600_000);
    ok("snoozed for 4 hours", (await server.snoozeConversation(viewer, c.id, until)).ok);
    ok("  out of All open and Unassigned, in Snoozed with its time", !(await listed("open")) && !(await listed("unassigned")) && (await listed("snoozed"))?.snoozedUntil === until.toISOString());
    ok("  kept once, on its own row", (await db.conversationSnooze.count({ where: { conversationId: c.id } })) === 1);
    ok("woken by hand: back in All open", (await server.snoozeConversation(viewer, c.id, null)).ok && !!(await listed("open")) && !(await listed("snoozed")));

    await server.snoozeConversation(viewer, c.id, until);
    await server.setConversationStatus(viewer, c.id, "CLOSED");
    ok("closing wakes it", (await db.conversationSnooze.count({ where: { conversationId: c.id } })) === 0);
    ok("a closed one can't be snoozed", !(await server.snoozeConversation(viewer, c.id, until)).ok);
  } finally {
    await cleanup();
    ok("everything named for this check is gone", (await db.inboxChannel.count({ where: { name: { startsWith: TAG } } })) === 0);
  }

  const src = (await import("node:fs")).readFileSync("src/lib/inbox/server.ts", "utf8");
  ok("a customer's message wakes it", /lastCustomerAt: at, status: "OPEN", closedAt: null \} \}\);\s*await wake\(conversationId\);/.test(src));
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll snooze checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => undefined);
    process.exit(1);
  });
