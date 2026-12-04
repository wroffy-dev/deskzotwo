-- Deskzo Sites: the template catalogue (docs/notes/sites-plan-review.md, src/lib/sites/catalogue.ts).
CREATE TYPE "SiteTemplateTier" AS ENUM ('FREE', 'PREMIUM');
CREATE TYPE "SiteTemplateVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');

CREATE TABLE "site_template_categories" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_template_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "site_template_categories_key_check" CHECK ("key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("key") <= 40)
);
CREATE UNIQUE INDEX "site_template_categories_key_key" ON "site_template_categories"("key");

CREATE TABLE "site_templates" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "categoryId" TEXT NOT NULL,
    "tier" "SiteTemplateTier" NOT NULL DEFAULT 'FREE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "site_templates_key_check" CHECK ("key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("key") <= 60)
);
CREATE UNIQUE INDEX "site_templates_key_key" ON "site_templates"("key");
CREATE INDEX "site_templates_categoryId_active_idx" ON "site_templates"("categoryId", "active");
ALTER TABLE "site_templates" ADD CONSTRAINT "site_templates_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "site_template_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "site_template_versions" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "SiteTemplateVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "spec" JSONB NOT NULL,
    "note" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_template_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "site_template_versions_version_check" CHECK ("version" >= 1)
);
CREATE UNIQUE INDEX "site_template_versions_templateId_version_key" ON "site_template_versions"("templateId", "version");
CREATE INDEX "site_template_versions_templateId_status_idx" ON "site_template_versions"("templateId", "status");
ALTER TABLE "site_template_versions" ADD CONSTRAINT "site_template_versions_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "site_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A published version is frozen: its website can't change, and it can only move on to RETIRED.
CREATE FUNCTION "site_template_versions_frozen"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' AND (NEW."spec" IS DISTINCT FROM OLD."spec" OR NEW."version" <> OLD."version" OR NEW."templateId" <> OLD."templateId") THEN
    RAISE EXCEPTION 'A published template version cannot be changed; make a new version.';
  END IF;
  IF OLD."status" = 'RETIRED' AND NEW."status" <> 'RETIRED' THEN
    RAISE EXCEPTION 'A retired template version cannot be offered again; make a new version.';
  END IF;
  IF OLD."status" = 'PUBLISHED' AND NEW."status" = 'DRAFT' THEN
    RAISE EXCEPTION 'A published template version cannot go back to draft.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "site_template_versions_frozen" BEFORE UPDATE ON "site_template_versions" FOR EACH ROW EXECUTE FUNCTION "site_template_versions_frozen"();
