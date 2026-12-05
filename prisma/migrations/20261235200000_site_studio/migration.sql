-- Deskzo Sites, version-2 designs (src/lib/sites/studio): the business's own data kept apart from the pages, the
-- draft's history, and what publishing still needs. Additive: version-1 sites are untouched.

-- What publishing waits for, if anything: "plan" for a premium design started before it was bought.
ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "publishNeeds" TEXT;

-- Products, treatments, team, opening hours, booking and pickup rules. Saved on their own, so publishing,
-- rolling back or restoring the pages never changes a price, stock or a booking rule.
CREATE TABLE IF NOT EXISTS "site_data" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "site_data_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_data_siteId_key" ON "site_data"("siteId");
ALTER TABLE "site_data" ADD CONSTRAINT "site_data_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Copies of the draft as it was: kept now and then while editing and before every AI change, for the editor's
-- History. Never published by themselves.
CREATE TABLE IF NOT EXISTS "site_draft_snapshots" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "draftVersion" INTEGER NOT NULL,
    "doc" JSONB NOT NULL,
    "label" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_draft_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "site_draft_snapshots_siteId_createdAt_idx" ON "site_draft_snapshots"("siteId", "createdAt");
ALTER TABLE "site_draft_snapshots" ADD CONSTRAINT "site_draft_snapshots_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
