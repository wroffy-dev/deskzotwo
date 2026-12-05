/**
 * npm run sites:seed — puts Deskzo's own Sites designs in the catalogue: "nova-dental" (version 1, free) and the
 * three version-2 designs (src/lib/sites/templates/studio.ts: "atelier-skincare", "clarity-dental",
 * "hearth-bakery", premium), each with its category and version 1 published. A version-2 design's version carries
 * its sample business data.
 *
 * Safe to run again: what exists is left as it is. A category or template staff have changed keeps its
 * changes, and once a version is published a new one is never added from here — a change to the design is
 * a new version, made by staff (src/lib/sites/catalogue.ts).
 *
 *   npm run sites:seed              apply
 *   npm run sites:seed -- --dry     say what it would do, write nothing
 */
import { controlDb } from "@/lib/platform/control-db";
import { addDraftVersion, publishVersion } from "@/lib/sites/catalogue";
import { NOVA_DENTAL } from "@/lib/sites/templates/nova-dental";
import { STUDIO_CATEGORY_ORDER, STUDIO_TEMPLATES } from "@/lib/sites/templates/studio";

const dry = process.argv.includes("--dry");

const say = (line: string) => console.log(`${dry ? "[dry] " : ""}${line}`);

type Seeded = { key: string; name: string; summary: string; tier: "FREE" | "PREMIUM"; sortOrder: number; category: { key: string; name: string; sortOrder: number }; spec: unknown; data?: unknown };

async function seedDesign(d: Seeded): Promise<void> {
  const control = controlDb();
  let category = await control.siteTemplateCategory.findUnique({ where: { key: d.category.key } });
  if (!category) {
    say(`category ${d.category.key}: adding`);
    if (!dry) category = await control.siteTemplateCategory.create({ data: { key: d.category.key, name: d.category.name, sortOrder: d.category.sortOrder } });
  } else say(`category ${d.category.key}: exists, left as it is`);

  let template = await control.siteTemplate.findUnique({ where: { key: d.key } });
  if (!template) {
    say(`template ${d.key}: adding`);
    if (!dry && category) template = await control.siteTemplate.create({ data: { key: d.key, name: d.name, summary: d.summary, categoryId: category.id, tier: d.tier, sortOrder: d.sortOrder } });
  } else say(`template ${d.key}: exists, left as it is`);

  if (!template) return;
  const published = await control.siteTemplateVersion.findFirst({ where: { templateId: template.id, status: { in: ["PUBLISHED", "RETIRED"] } }, select: { version: true } });
  if (published) {
    say(`template ${d.key}: version ${published.version} already published, nothing added`);
    return;
  }
  const draft = await control.siteTemplateVersion.findFirst({ where: { templateId: template.id, status: "DRAFT" }, orderBy: { version: "desc" }, select: { id: true, version: true } });
  let versionId = draft?.id;
  if (!versionId) {
    say(`template ${d.key}: adding version 1`);
    if (dry) return;
    const added = await addDraftVersion(control, template.id, d.spec, "script:sites-seed", "First version", d.data);
    if (!added.ok) throw new Error(`${d.key}: ${added.error} ${JSON.stringify(added.issues ?? [])}`);
    versionId = added.versionId;
  }
  say(`template ${d.key}: publishing version ${draft?.version ?? 1}`);
  if (dry) return;
  const out = await publishVersion(control, versionId);
  if (!out.ok) throw new Error(`${d.key}: ${out.error} ${JSON.stringify(out.issues ?? [])}`);
}

async function main(): Promise<void> {
  await seedDesign({ key: "nova-dental", name: "Nova Dental Studio", summary: "Family practice with online booking and a kids corner.", tier: "FREE", sortOrder: 10, category: { key: "dental", name: "Dental clinics", sortOrder: 10 }, spec: NOVA_DENTAL });
  for (const [i, t] of STUDIO_TEMPLATES.entries()) {
    await seedDesign({ key: t.key, name: t.name, summary: t.summary, tier: t.tier, sortOrder: 5 + i, category: { ...t.category, sortOrder: STUDIO_CATEGORY_ORDER[t.category.key] ?? 50 }, spec: t.doc, data: t.data });
  }
}

main()
  .then(() => controlDb().$disconnect())
  .catch(async (err) => {
    console.error(err instanceof Error ? err.message : err);
    await controlDb().$disconnect();
    process.exit(1);
  });
