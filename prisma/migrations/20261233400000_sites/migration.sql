-- Deskzo Sites: the workspace's public website (docs/notes/sites-plan-review.md, src/lib/sites/content.ts).
CREATE TABLE IF NOT EXISTS "sites" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'site',
    "templateVersionId" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "draft" JSONB NOT NULL,
    "draftVersion" INTEGER NOT NULL DEFAULT 1,
    "draftSavedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "draftSavedById" TEXT,
    "liveRevisionId" TEXT,
    "previousRevisionId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sites_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sites_key_check" CHECK ("key" = 'site')
);
CREATE UNIQUE INDEX IF NOT EXISTS "sites_key_key" ON "sites"("key");
CREATE UNIQUE INDEX IF NOT EXISTS "sites_liveRevisionId_key" ON "sites"("liveRevisionId");

CREATE TABLE IF NOT EXISTS "site_revisions" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "spec" JSONB NOT NULL,
    "note" TEXT,
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "site_revisions_number_check" CHECK ("number" >= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_revisions_siteId_number_key" ON "site_revisions"("siteId", "number");
ALTER TABLE "site_revisions" ADD CONSTRAINT "site_revisions_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A published revision is frozen.
CREATE OR REPLACE FUNCTION "site_revisions_frozen"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A published revision cannot be changed.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "site_revisions_frozen" ON "site_revisions";
CREATE TRIGGER "site_revisions_frozen" BEFORE UPDATE ON "site_revisions" FOR EACH ROW EXECUTE FUNCTION "site_revisions_frozen"();
