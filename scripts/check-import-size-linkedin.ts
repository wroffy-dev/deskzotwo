/**
 * check:import-size-linkedin — the companies and contacts imports read Deskzo's own Employees and LinkedIn fields (owner,
 * 3 Dec 2026: "Headcount is already there as no of employees, company linkedin url is already there! contact linkedin is
 * already there"; src/lib/portability/importers/companies.ts, contacts.ts):
 *
 *   · Employees: a count as it is; a band ("201-500", "1,001–5,000", "10001+") as its lower bound; anything else left out
 *     with a word on the preview, the row still brought;
 *   · LinkedIn URL on a company and on a contact: a LinkedIn address, "linkedin.com/…" taken as https; anything else left
 *     out on a company, refused on a contact;
 *   · the import writes them, and the export writes them back;
 *   · a contact with no email is found again by name at its company: the same file twice adds nobody twice;
 *   · a contact's Designation as a title: found on the workspace's list or added to it, its type guessed; a type still works;
 *   · "Account manager if none": fills a new company, one with nobody or with somebody who has left — never replaces one.
 *
 * Its own companies and contacts (ZZPROBE_ISL…), removed in a finally. Run against the full local database.
 *
 *   npm run check:import-size-linkedin
 */
import "dotenv/config";
import { db } from "../src/lib/db";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};

const TAG = "ZZPROBE_ISL";

async function main() {
  const { employeesOf, linkedinOf } = await import("../src/lib/portability/importers/companies");
  const { plan, apply } = await import("../src/lib/portability/import");
  const { companiesExporter, contactsExporter } = await import("../src/lib/portability/exporters/crm");

  ok("Employees: a count as it is", employeesOf("53636") === 53636 && employeesOf("53,636") === 53636);
  ok("  a band as its lower bound", employeesOf("201-500") === 201 && employeesOf("1,001–5,000") === 1001 && employeesOf("10001+") === 10001 && employeesOf("50 - 249") === 50);
  ok("  anything else, nothing", employeesOf("lots") === undefined && employeesOf("0") === undefined && employeesOf("") === undefined);
  ok("LinkedIn: an address on linkedin.com, https added", linkedinOf("linkedin.com/company/acme") === "https://linkedin.com/company/acme" && linkedinOf("https://in.linkedin.com/in/priya") === "https://in.linkedin.com/in/priya");
  ok("  anything else, nothing", linkedinOf("https://acme.com") === undefined && linkedinOf("not a link") === undefined && linkedinOf("https://evil.com/linkedin.com") === undefined);

  const boss = await db.user.findFirst({ where: { isSuperAdmin: true, active: true }, select: { id: true } });
  if (!boss) throw new Error("the workspace has no active super admin");
  const names = [`${TAG} Infra Ltd`, `${TAG} Design Studio`, `${TAG} Odd Size`];
  const probeUsers: string[] = [];
  const probeTitles: string[] = [];
  try {
    const companies = [
      { Name: names[0], Stage: "PROSPECT", Employees: "1,001-5,000", "LinkedIn URL": "linkedin.com/company/zzprobe-infra", Tags: "AEC" },
      { Name: names[1], Stage: "PROSPECT", Employees: "57", "LinkedIn URL": "https://in.linkedin.com/company/zzprobe-design", Tags: "AEC" },
      { Name: names[2], Stage: "PROSPECT", Employees: "about forty", "LinkedIn URL": "https://zzprobe.example/about", Tags: "AEC" },
    ];
    const cp = await plan("companies", companies, boss.id);
    ok("Companies preview: three new, none refused", cp.creates === 3 && cp.errors === 0, cp);
    ok("  the odd size and the non-LinkedIn page are said, not refused", !!cp.rows[2]?.notice && /Employees/.test(cp.rows[2].notice) && /LinkedIn/.test(cp.rows[2].notice), cp.rows[2]);
    const done = await apply("companies", companies, boss.id);
    ok("Imported", done.created === 3 && done.failed.length === 0, done);
    const saved = await db.company.findMany({ where: { name: { in: names } }, select: { name: true, employeeCount: true, linkedinUrl: true }, orderBy: { name: "asc" } });
    const byName = new Map(saved.map((c) => [c.name, c]));
    ok("  Employees stored: the band's lower bound, the count as it is", byName.get(names[0])?.employeeCount === 1001 && byName.get(names[1])?.employeeCount === 57 && byName.get(names[2])?.employeeCount === null, saved);
    ok("  LinkedIn stored, https added; the other page left out", byName.get(names[0])?.linkedinUrl === "https://linkedin.com/company/zzprobe-infra" && byName.get(names[2])?.linkedinUrl === null, saved);
    const again = await plan("companies", [{ ...companies[0], Employees: "1200" }], boss.id);
    ok("  the same band again is no change", again.skips === 1 || (again.updates === 1 && !again.rows[0]!.changes.some((c: { field: string }) => c.field === "Employees")), again.rows[0]);

    const contacts = [
      { Name: `${TAG} Priya`, Company: names[0], Designation: "IT_MANAGER", "LinkedIn URL": "https://in.linkedin.com/in/zzprobe-priya" },
      { Name: "Public Details", Company: names[0], Designation: "OTHER", Email: "info@zzprobe-infra.invalid", Phone: "+91 124 643 5000" },
    ];
    const kp = await plan("contacts", contacts, boss.id);
    ok("Contacts preview: two new", kp.creates === 2 && kp.errors === 0, kp);
    await apply("contacts", contacts, boss.id);
    const people = await db.contact.findMany({ where: { company: { name: names[0] } }, select: { name: true, linkedinUrl: true, email: true } });
    ok("  LinkedIn stored on the contact", people.some((p) => p.name === `${TAG} Priya` && p.linkedinUrl === "https://in.linkedin.com/in/zzprobe-priya"), people);
    const twice = await plan("contacts", contacts, boss.id);
    ok("  the same file again adds nobody: the person with no email is found by name", twice.creates === 0 && twice.errors === 0, { creates: twice.creates, rows: twice.rows.map((r: { action: string }) => r.action) });
    const bad = await plan("contacts", [{ ...contacts[0], Name: `${TAG} Ravi`, "LinkedIn URL": "https://zzprobe.example/ravi" }], boss.id);
    ok("  a LinkedIn URL that isn't one refuses the contact's row, saying so", bad.errors === 1 && /LinkedIn/.test(String(bad.rows[0]?.error)), bad.rows[0]);

    // ── Titles onto the designation list (owner, 3 Dec 2026: "make import fill the designation list") ──
    const title = `${TAG} Chief Technology Officer`;
    probeTitles.push(title);
    const titled = [
      { Name: `${TAG} Arjun`, Company: names[1], Designation: title },
      { Name: `${TAG} Meera`, Company: names[1], Designation: title.toUpperCase() },
      { Name: `${TAG} Kabir`, Company: names[1], Designation: "PURCHASE_MANAGER" },
    ];
    const tp = await plan("contacts", titled, boss.id);
    ok("A title the list hasn't: the preview says it will be added", tp.errors === 0 && tp.rows[0]?.changes.some((c: { field: string; to: unknown }) => c.field === "Designation" && String(c.to).includes("new on the list")), tp.rows[0]);
    await apply("contacts", titled, boss.id);
    const onList = await db.designation.findMany({ where: { name: { equals: title, mode: "insensitive" } }, select: { id: true, kind: true } });
    ok("  added once — the other capitals are the same title — typed as the words say (CIO)", onList.length === 1 && onList[0]!.kind === "CIO", onList);
    const withTitle = await db.contact.findMany({ where: { name: { in: [`${TAG} Arjun`, `${TAG} Meera`, `${TAG} Kabir`] } }, select: { name: true, designation: true, designationId: true } });
    const t = new Map(withTitle.map((c) => [c.name, c]));
    ok("  both people have it, their type in step", t.get(`${TAG} Arjun`)?.designationId === onList[0]?.id && t.get(`${TAG} Meera`)?.designationId === onList[0]?.id && t.get(`${TAG} Arjun`)?.designation === "CIO", withTitle);
    ok("  a type as before still reads as one: Purchase Manager", t.get(`${TAG} Kabir`)?.designation === "PURCHASE_MANAGER", withTitle);
    const again2 = await plan("contacts", titled, boss.id);
    ok("  the same file again changes nothing", again2.creates === 0 && again2.rows.every((r: { changes: { field: string }[] }) => !r.changes.some((c) => c.field === "Designation")), again2.rows.map((r: { changes: unknown }) => r.changes));
    const out = await contactsExporter({ userId: boss.id, ownerUserIds: null } as never);
    ok("  the export writes the title back", out.some((r) => r.Name === `${TAG} Arjun` && r.Designation === title), out.find((r) => r.Name === `${TAG} Arjun`));

    // ── "Account manager if none" (owner, 3 Dec 2026: "if account manager is present skip updating the account manager") ──
    const am = await db.user.create({ data: { name: `${TAG} Shikha`, email: `shikha.${Date.now()}@zzprobe-isl.invalid`, role: "SALES", passwordHash: "!" } as never, select: { id: true } });
    const gone = await db.user.create({ data: { name: `${TAG} Left`, email: `left.${Date.now()}@zzprobe-isl.invalid`, role: "SALES", passwordHash: "!", active: false } as never, select: { id: true } });
    probeUsers.push(am.id, gone.id);
    await db.company.update({ where: { normalizedName: (await db.company.findFirstOrThrow({ where: { name: names[1] }, select: { normalizedName: true } })).normalizedName }, data: { ownerUserId: gone.id } });
    const fill = [
      { Name: names[0], "Account manager if none": `${TAG} Shikha` },
      { Name: names[1], "Account manager if none": `${TAG} Shikha` },
      { Name: `${TAG} Brand New`, "Account manager if none": `${TAG} Shikha` },
    ];
    names.push(`${TAG} Brand New`);
    const fp = await plan("companies", fill, boss.id);
    ok("If none: a company with an account manager keeps them, and the preview says so", fp.rows[0]?.changes.every((c: { field: string }) => c.field !== "Account manager") && /left as/.test(String(fp.rows[0]?.notice)), fp.rows[0]);
    ok("  one whose account manager has left gets the new one", fp.rows[1]?.changes.some((c: { field: string; to: unknown }) => c.field === "Account manager" && c.to === `${TAG} Shikha`), fp.rows[1]);
    ok("  a new company gets them", fp.rows[2]?.action === "create" && fp.rows[2]?.changes.some((c: { field: string; to: unknown }) => c.field === "Account manager" && c.to === `${TAG} Shikha`), fp.rows[2]);
    await apply("companies", fill, boss.id);
    const owners = new Map((await db.company.findMany({ where: { name: { in: names } }, select: { name: true, ownerUserId: true } })).map((c) => [c.name, c.ownerUserId]));
    ok("  written so: kept, filled, filled", owners.get(names[0]) === boss.id && owners.get(names[1]) === am.id && owners.get(`${TAG} Brand New`) === am.id, Object.fromEntries(owners));
    const plain = await plan("companies", [{ Name: names[0], "Account manager": `${TAG} Shikha` }], boss.id);
    ok("  while Account manager itself still reassigns", plain.rows[0]?.changes.some((c: { field: string }) => c.field === "Account manager"), plain.rows[0]);

    const exported = await companiesExporter({ userId: boss.id, ownerUserIds: null } as never);
    const row = exported.find((r) => r.Name === names[0]);
    ok("Export writes Employees and LinkedIn URL back", row?.Employees === 1001 && row?.["LinkedIn URL"] === "https://linkedin.com/company/zzprobe-infra", row);
    const people2 = await contactsExporter({ userId: boss.id, ownerUserIds: null } as never);
    ok("  and the contact's LinkedIn URL", people2.some((r) => r.Name === `${TAG} Priya` && r["LinkedIn URL"] === "https://in.linkedin.com/in/zzprobe-priya"));
  } finally {
    const ids = (await db.company.findMany({ where: { name: { in: names } }, select: { id: true } })).map((c) => c.id);
    await db.contact.deleteMany({ where: { companyId: { in: ids } } });
    await db.companyLocation.deleteMany({ where: { companyId: { in: ids } } });
    await db.company.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: probeUsers } } }).catch(() => undefined);
    for (const title of probeTitles) await db.designation.deleteMany({ where: { name: { equals: title, mode: "insensitive" } } });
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
