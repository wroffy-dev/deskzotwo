/**
 * check:email-contact-companies — a suggested contact goes to the company Deskzo already has, never a second one (owner,
 * 30 Nov 2026 — src/lib/email-contacts/company-match.ts, src/actions/email-contacts.ts).
 *
 *   1. Found by the domain its contacts write from — even a contact added after the suggestion was read (L&T at ltts.com).
 *   2. Found by a company's website on the domain (manjeet@vlccgroup.com and www.vlccgroup.com); not when two companies
 *      share it, nor a free mail service's.
 *   3. Add re-checks: the contact joins that company — no duplicate made.
 *   3b. Two companies on one domain (two L&Ts at ltts.com): both offered to pick from, Add refuses a third.
 *   4. "Add to existing company": any company picked; the others from that domain then find it.
 *
 * Against the local database, as its super admin; everything made is removed.
 *
 *   npm run check:email-contact-companies
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let actor = { id: "", role: "ADMIN", name: "Zz", email: "zz@example.invalid" };
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);

async function main() {
  const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true, active: true }, select: { id: true, name: true, email: true } });
  actor = { id: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
  const run = Date.now().toString(36);
  const d = (w: string) => `${w}-${run}.example`;
  const companies: string[] = [];
  const suggestions: string[] = [];
  const mkCompany = async (name: string, website: string | null) => {
    const c = await db.company.create({ data: { name: `Zz ${name} ${run}`, normalizedName: `zz ${name.toLowerCase()} ${run}`, relationshipType: "CLIENT", createdById: admin.id, website }, select: { id: true, companySeq: true, name: true } });
    companies.push(c.id);
    return c;
  };
  const suggest = async (email: string, company: string | null = null) => {
    const now = new Date();
    const s = await db.emailContactSuggestion.create({ data: { email, fullName: `Zz ${email.split("@")[0]}`, company, typeKey: email.split("@")[1]!, seenBy: [admin.id], firstSeenAt: now, lastSeenAt: now }, select: { id: true } });
    suggestions.push(s.id);
    return s.id;
  };
  const match = await import("../src/lib/email-contacts/company-match");
  const actions = await import("../src/actions/email-contacts");
  try {
    const lt = await mkCompany("Lt Tech", null);
    const vlcc = await mkCompany("Vlcc", `https://www.${d("vlccgroup")}/about-us`);
    await mkCompany("Twin A", `www.${d("twin")}`);
    await mkCompany("Twin B", `https://${d("twin")}`);

    section("1. By the domain its contacts write from");
    const late = await suggest(`shubham@${d("ltts")}`, "ENGINEERING THE CHANGE");
    await db.contact.create({ data: { companyId: lt.id, name: "Zz Bhavik", email: `Bhavik.Shah@${d("Ltts")}` } });
    const list = await actions.listEmailSuggestions();
    const row = list?.rows.find((r) => r.id === late);
    ok("a contact added after it was read: now found there, by the domain", row?.existing?.id === lt.id && row.matchedBy === "domain", row);

    section("2. By a company's website");
    const viaSite = await match.companyForSender(`manjeet@${d("vlccgroup")}`);
    ok("www and a page on the site count — the website's domain", viaSite?.id === vlcc.id && viaSite.by === "website", viaSite);
    ok("  a mail subdomain counts too", (await match.companyForSender(`it@mail.${d("vlccgroup")}`))?.id === vlcc.id);
    ok("  two companies on one website: a person chooses", (await match.companyForSender(`x@${d("twin")}`)) === null);
    ok("  never a free mail service", (await match.companyForSender("someone@gmail.com")) === null);
    const vlccSuggestion = await suggest(`manjeet@${d("vlccgroup")}`);
    const vListed = (await actions.listEmailSuggestions())?.rows.find((r) => r.id === vlccSuggestion);
    ok("  on the list: at that company, found by its website", vListed?.existing?.id === vlcc.id && vListed.matchedBy === "website", vListed);

    section("3. Add re-checks — no duplicate");
    const before = await db.company.count({ where: { name: { contains: run } } });
    const added = await actions.addEmailSuggestion(vlccSuggestion, "CLIENT");
    ok("Add: the contact joins the company with that website — none made", added.ok && added.data.companyId === vlcc.id && (await db.company.count({ where: { name: { contains: run } } })) === before, added);
    ok("  the contact is there", (await db.contact.count({ where: { companyId: vlcc.id, email: `manjeet@${d("vlccgroup")}` } })) === 1);

    section("3b. Two companies on the domain — offered, never a third");
    const lt2 = await mkCompany("Lt Tech Limited", null);
    await db.contact.create({ data: { companyId: lt2.id, name: "Zz Dhivagar", email: `m.dhivagar@${d("ltts")}` } });
    const third = await suggest(`shubham2@${d("ltts")}`, "ENGINEERING THE CHANGE");
    const both = (await actions.listEmailSuggestions())?.rows.find((r) => r.id === third);
    ok("both offered to pick from, none chosen for them", !both?.existing && both?.candidates.length === 2 && both.candidates.every((c) => c.by === "domain") && [lt.id, lt2.id].every((id) => both.candidates.some((c) => c.id === id)), both);
    const counted = await db.company.count({ where: { name: { contains: run } } });
    const refused = await actions.addEmailSuggestion(third, "CLIENT");
    ok("  Add company and contact refused — no third company made", !refused.ok && /2 companies/.test(refused.ok ? "" : refused.error) && (await db.company.count({ where: { name: { contains: run } } })) === counted, refused);
    const chosen = await actions.addEmailSuggestionTo(third, lt2.id);
    ok("  one of them picked: added there", chosen.ok && (await db.contact.count({ where: { companyId: lt2.id, email: `shubham2@${d("ltts")}` } })) === 1, chosen);

    section("4. Add to existing company");
    const nowhere = await suggest(`priya@${d("nowhere")}`);
    const sibling = await suggest(`arun@${d("nowhere")}`);
    const picked = await actions.addEmailSuggestionTo(nowhere, lt.id);
    ok("added to the company picked", picked.ok && picked.data.companyId === lt.id && (await db.contact.count({ where: { companyId: lt.id, email: `priya@${d("nowhere")}` } })) === 1, picked);
    ok("  the others from that domain now find it", (await db.emailContactSuggestion.findUnique({ where: { id: sibling }, select: { companyId: true } }))?.companyId === lt.id);
    ok("  not twice", !(await actions.addEmailSuggestionTo(nowhere, lt.id)).ok);
    ok("  a company that isn't there: refused", !(await actions.addEmailSuggestionTo(sibling, "nope")).ok);
  } finally {
    await db.emailContactSuggestion.deleteMany({ where: { id: { in: suggestions } } });
    await db.contact.deleteMany({ where: { companyId: { in: companies } } });
    await db.company.deleteMany({ where: { id: { in: companies } } });
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main();
