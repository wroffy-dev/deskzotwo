/**
 * npm run sites:seed — puts the first Deskzo Sites design in the catalogue: category "dental", template
 * "nova-dental" (free), version 1 published (src/lib/sites/templates/nova-dental.ts).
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

const dry = process.argv.includes("--dry");

async function main(): Promise<void> {
  const control = controlDb();
  const say = (line: string) => console.log(`${dry ? "[dry] " : ""}${line}`);

  let category = await control.siteTemplateCategory.findUnique({ where: { key: "dental" } });
  if (!category) {
    say("category dental: adding");
    if (!dry) category = await control.siteTemplateCategory.create({ data: { key: "dental", name: "Dental clinics", sortOrder: 10 } });
  } else say("category dental: exists, left as it is");

  let template = await control.siteTemplate.findUnique({ where: { key: "nova-dental" } });
  if (!template) {
    say("template nova-dental: adding");
    if (!dry && category) {
      template = await control.siteTemplate.create({
        data: { key: "nova-dental", name: "Nova Dental Studio", summary: "Family practice with online booking and a kids corner.", categoryId: category.id, tier: "FREE", sortOrder: 10 },
      });
    }
  } else say("template nova-dental: exists, left as it is");

  if (!template) return;
  const published = await control.siteTemplateVersion.findFirst({ where: { templateId: template.id, status: { in: ["PUBLISHED", "RETIRED"] } }, select: { version: true } });
  if (published) {
    say(`template nova-dental: version ${published.version} already published, nothing added`);
    return;
  }
  const draft = await control.siteTemplateVersion.findFirst({ where: { templateId: template.id, status: "DRAFT" }, orderBy: { version: "desc" }, select: { id: true, version: true } });
  let versionId = draft?.id;
  if (!versionId) {
    say("template nova-dental: adding version 1");
    if (dry) return;
    const added = await addDraftVersion(control, template.id, NOVA_DENTAL, "script:sites-seed", "First version");
    if (!added.ok) throw new Error(`${added.error} ${JSON.stringify(added.issues ?? [])}`);
    versionId = added.versionId;
  }
  say(`template nova-dental: publishing version ${draft?.version ?? 1}`);
  if (dry) return;
  const out = await publishVersion(control, versionId);
  if (!out.ok) throw new Error(`${out.error} ${JSON.stringify(out.issues ?? [])}`);
}

main()
  .then(() => controlDb().$disconnect())
  .catch(async (err) => {
    console.error(err instanceof Error ? err.message : err);
    await controlDb().$disconnect();
    process.exit(1);
  });
