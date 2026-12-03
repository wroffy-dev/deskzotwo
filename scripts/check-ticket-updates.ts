/**
 * Who may change a ticket's status, priority and type (owner, 30 Nov 2026: "it should be updated by the agent assigned on
 * it only or super admin"; src/lib/tickets/who-updates.ts).
 *
 *   1. The rule: the agent it's assigned to may; anybody else may not; the super admin may, but not while viewing as
 *      somebody; an unassigned ticket is assigned first.
 *   2. Every action that changes them asks — status, priority, Kabir's accepted priority and type — and the bulk bar
 *      and the public API go through those actions.
 *   3. The ticket page locks the controls for everybody else and says why.
 *
 * On the local database, two people named ZZPROBE_TKUPD, removed in a finally.
 *
 *   npm run check:ticket-updates
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let viewingAs = false;
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "@/lib/session" || request.endsWith("lib/session")) return { viewAsContext: async () => (viewingAs ? { viewedUserId: "x" } : null) };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const MAIL = "@zzprobe-tkupd.invalid";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MAIL } } });
}

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rule = require("../src/lib/tickets/who-updates") as typeof import("../src/lib/tickets/who-updates");

  console.log("\n1. The rule");
  await cleanup();
  try {
    const made = (name: string) => db.user.create({ data: { name, email: `${name.toLowerCase()}${MAIL}`, role: "SUPPORT", active: true, passwordHash: "!zzprobe-no-sign-in" }, select: { id: true } });
    const [agent, other] = [await made("Zzagent"), await made("Zzother")];
    const superAdmin = await db.user.findFirst({ where: { isSuperAdmin: true, active: true }, select: { id: true } });
    const theirs = { assignedToUserId: agent.id };
    ok("the agent it's assigned to may change it", await rule.mayUpdateTicket(agent.id, theirs));
    ok("another agent may not, and is told whose it is", !(await rule.mayUpdateTicket(other.id, theirs)) && (await rule.ticketUpdateRefusal(other.id, theirs)) === rule.NOT_THE_AGENT);
    ok("an unassigned ticket: nobody but the super admin, told to assign it first", (await rule.ticketUpdateRefusal(agent.id, { assignedToUserId: null })) === rule.NOT_ASSIGNED_YET);
    if (superAdmin) {
      ok("the super admin may change anybody's", await rule.mayUpdateTicket(superAdmin.id, theirs));
      ok("  and an unassigned one", await rule.mayUpdateTicket(superAdmin.id, { assignedToUserId: null }));
      viewingAs = true;
      ok("  but not while viewing as somebody", !(await rule.mayUpdateTicket(superAdmin.id, theirs)));
      viewingAs = false;
    } else console.log("  (no super admin in this workspace — those lines skipped)");
  } finally {
    await cleanup();
    ok("everybody named for this check is gone", (await db.user.count({ where: { email: { endsWith: MAIL } } })) === 0);
  }

  console.log("\n2. Every action that changes them asks");
  const src = (p: string) => readFileSync(p, "utf8");
  const tickets = src("src/actions/ticket.ts");
  const body = (name: string) => tickets.slice(tickets.indexOf(`export async function ${name}(`), tickets.indexOf("\nexport async function", tickets.indexOf(`export async function ${name}(`) + 10));
  ok("status", /ticketUpdateRefusal\(user\.id, ticket\)/.test(body("updateTicketStatus")));
  ok("priority", /ticketUpdateRefusal\(user\.id, ticket\)/.test(body("updateTicketPriority")));
  ok("Kabir's priority and type", /ticketUpdateRefusal\(user\.id,/.test(src("src/actions/ticket-kabir.ts")));
  ok("the bulk bar goes through those two", /await updateTicketStatus\(\{ ticketId, status \}\)/.test(body("bulkUpdateTickets")) && /await updateTicketPriority\(\{ ticketId, priority \}\)/.test(body("bulkUpdateTickets")));
  ok("the public API too", /updateTicketPriority, updateTicketStatus \} from "@\/actions\/ticket"/.test(src("src/lib/api/v1/work.ts")));

  console.log("\n3. The ticket page");
  const page = src("src/components/tickets/ticket-detail.tsx");
  ok("works out who may, and locks every status and priority control for the rest", /const updateLocked = /.test(page) && (page.match(/locked=\{updateLocked\}/g) ?? []).length === 4);
  ok("and says why", /\{updateLocked && <p/.test(page));
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll ticket update checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => undefined);
    process.exit(1);
  });
