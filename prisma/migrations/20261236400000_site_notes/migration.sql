-- Notes on the canvas (owner, 6 Dec 2026 — src/lib/sites/notes.ts): the team's notes on a website's draft, pinned to a
-- section of a page or to the page, with replies ("parentId"), open or resolved. No foreign keys: a reply goes with
-- its note when the note is deleted, and an author who leaves keeps their notes.
CREATE TABLE IF NOT EXISTS "site_notes" (
    "id" TEXT NOT NULL,
    "siteKey" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "sectionId" TEXT,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "parentId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "site_notes_siteKey_resolvedAt_idx" ON "site_notes"("siteKey", "resolvedAt");
CREATE INDEX IF NOT EXISTS "site_notes_parentId_idx" ON "site_notes"("parentId");
