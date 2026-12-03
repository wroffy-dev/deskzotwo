-- How a visit can end and how it did: the welcome email's one-time sign-out link, and whether the visitor signed
-- themselves out at the tablet or by the link (owner, 30 Nov 2026 — src/lib/visitors/leaving.ts). A new table only.
CREATE TABLE "visitor_exits" (
    "entryId" TEXT NOT NULL,
    "tokenHash" TEXT,
    "via" TEXT,
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitor_exits_pkey" PRIMARY KEY ("entryId")
);

CREATE UNIQUE INDEX "visitor_exits_tokenHash_key" ON "visitor_exits"("tokenHash");

ALTER TABLE "visitor_exits" ADD CONSTRAINT "visitor_exits_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "visitor_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
