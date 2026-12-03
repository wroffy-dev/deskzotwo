-- Smart Lists that keep up with their filters, or stay fixed (owner, 30 Nov 2026 — src/lib/smart-lists/follow.ts).
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SMART_LIST_NEW_MATCHES';

CREATE TABLE "workbook_follows" (
    "workbookId" TEXT NOT NULL,
    "fixed" BOOLEAN NOT NULL DEFAULT false,
    "fixedAt" TIMESTAMP(3),
    "keepCalling" BOOLEAN NOT NULL DEFAULT false,
    "notifyNew" BOOLEAN NOT NULL DEFAULT false,
    "calledAt" TIMESTAMP(3),
    "notifiedOn" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workbook_follows_pkey" PRIMARY KEY ("workbookId")
);

CREATE TABLE "workbook_members_seen" (
    "workbookId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workbook_members_seen_pkey" PRIMARY KEY ("workbookId","companyId")
);
