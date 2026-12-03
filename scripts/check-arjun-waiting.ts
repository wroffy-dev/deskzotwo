/**
 * check:arjun-waiting — Arjun's books work in "Waiting for you" (owner, 27 Nov 2026; src/lib/ai/waiting.ts `arjunBooks`).
 *
 *   · A vendor bill he read and nobody made the draft of: there, for whoever uploaded it, opening the reading.
 *   · A draft bill made from his reading, not issued yet: there, opening the bill; issued, gone.
 *   · Bank money-in lines he placed, not confirmed: one line for whoever records receipts, counted; matched, gone.
 *   · Nobody else sees the bills; somebody without "Record payments" doesn't see the bank.
 *
 * Counted against the workspace's own data before and after, so other records don't matter. Its records are made here
 * and removed.
 *
 *   npm run check:arjun-waiting
 */
import "dotenv/config";
import Module from "node:module";
import { randomUUID } from "node:crypto";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

async function main() {
  process.env.DESKZO_TENANCY_FALLBACK ??= "legacy";
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { waitingForYou } = require("../src/lib/ai/waiting") as typeof import("../src/lib/ai/waiting");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const admin = await db.user.findFirstOrThrow({ where: { active: true, isSuperAdmin: true }, select: { id: true } });
  const tag = randomUUID().slice(0, 6);
  const ROLE = "ZZPROBE_AWAIT";
  const arjunsOf = async (userId: string) => (await waitingForYou(userId, 500)).items.filter((i) => i.teammate === "arjun");
  const mine = (items: { title: string; href: string }[], needle: string) => items.filter((i) => i.title.includes(needle) || i.href.includes(needle));

  await db.role.create({ data: { key: ROLE, name: "Zzprobe await" } });
  const nobody = await db.user.create({ data: { name: `Zz Await ${tag}`, email: `await-${tag}@zzprobe-await.invalid`, role: ROLE, passwordHash: "x".repeat(60) }, select: { id: true } });
  const vendor = await db.company.create({ data: { name: `Zz Await ${tag} Supplies Pvt Ltd`, normalizedName: `zz await ${tag} supplies`, relationshipType: "VENDOR", createdById: admin.id }, select: { id: true } });
  const made: { readings: string[]; doc: string | null; line: string | null } = { readings: [], doc: null, line: null };
  try {
    console.log("\n— Bills —\n");
    const before = await waitingForYou(admin.id, 500);
    const reading = await db.billReading.create({
      data: { createdById: admin.id, fileName: `zz-${tag}.pdf`, contentType: "application/pdf", fileDataUrl: "data:,", bytes: 1, status: "READ", read: { vendorName: `Zz ${tag} Vendor` } },
      select: { id: true },
    });
    made.readings.push(reading.id);
    const read = mine(await arjunsOf(admin.id), reading.id);
    ok("a bill Arjun read, with no draft yet, is waiting for whoever uploaded it", read.length === 1 && read[0]!.title.includes(`Zz ${tag} Vendor`) && read[0]!.href === `/purchase/bills/read?reading=${reading.id}`, read);
    ok("  counted", (await waitingForYou(admin.id, 500)).total === before.total + 1);
    ok("  and nobody else sees it", mine(await arjunsOf(nobody.id), reading.id).length === 0);

    const doc = await db.tradeDocument.create({
      data: { docNumber: `ZZ-AWAIT-${tag}`, docType: "BILL", direction: "PURCHASE", status: "DRAFT", companyId: vendor.id, createdById: admin.id } as never,
      select: { id: true },
    });
    made.doc = doc.id;
    await db.billReading.update({ where: { id: reading.id }, data: { status: "USED", documentId: doc.id } });
    const drafted = await arjunsOf(admin.id);
    ok("once the draft is made, the reading isn't waiting — the draft bill is", mine(drafted, reading.id).length === 0 && mine(drafted, `/documents/${doc.id}`).length === 1, mine(drafted, doc.id));
    await db.tradeDocument.update({ where: { id: doc.id }, data: { status: "ISSUED" } });
    ok("  issued, it's gone", mine(await arjunsOf(admin.id), doc.id).length === 0);

    console.log("\n— Bank —\n");
    const account = await db.bankAccount.findFirst({ select: { id: true } });
    if (!account) console.log("  ..   no bank account here — the bank part needs one");
    else {
      const bankBefore = (await arjunsOf(admin.id)).find((i) => i.href === "/accounting/banking");
      const countOf = (t: string | undefined) => Number(/placed ([\d,]+)/.exec(t ?? "")?.[1]?.replace(/,/g, "") ?? 0);
      const line = await db.bankStatementLine.create({ data: { bankAccountId: account.id, date: new Date("2026-11-20"), narration: `ZZ AWAIT ${tag} NEFT`, amount: 1234, fingerprint: `zz-await-${tag}` } as never, select: { id: true } });
      made.line = line.id;
      await db.bankLineGuess.create({ data: { statementLineId: line.id, companyId: vendor.id, documentIds: [], why: "zz probe", createdById: admin.id } });
      const bank = (await arjunsOf(admin.id)).find((i) => i.href === "/accounting/banking");
      ok("a money-in line Arjun placed waits as one line, counted", !!bank && countOf(bank.title) === countOf(bankBefore?.title) + 1, bank);
      ok("  not for somebody who doesn't record receipts", !(await arjunsOf(nobody.id)).some((i) => i.href === "/accounting/banking"));
      await db.bankLineGuess.update({ where: { statementLineId: line.id }, data: { companyId: null } });
      const unplaced = (await arjunsOf(admin.id)).find((i) => i.href === "/accounting/banking");
      ok("  one he couldn't place isn't waiting", countOf(unplaced?.title) === countOf(bankBefore?.title));
    }
  } finally {
    if (made.line) await db.bankStatementLine.delete({ where: { id: made.line } }).catch(() => {});
    await db.billReading.deleteMany({ where: { id: { in: made.readings } } });
    if (made.doc) await db.tradeDocument.delete({ where: { id: made.doc } }).catch(() => {});
    await db.company.delete({ where: { id: vendor.id } }).catch(() => {});
    await db.user.delete({ where: { id: nobody.id } });
    await db.role.delete({ where: { key: ROLE } });
  }

  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

void main();
