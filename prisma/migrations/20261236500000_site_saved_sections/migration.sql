-- Sections saved to reuse in the website editor (owner, 6 Dec 2026): src/lib/sites/saved-sections.ts.
-- Written to be safe to run twice.
CREATE TABLE IF NOT EXISTS "site_saved_sections" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "section" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_saved_sections_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "site_saved_sections_createdAt_idx" ON "site_saved_sections"("createdAt");
