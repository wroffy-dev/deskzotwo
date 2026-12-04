-- 99acres (owner, 4 Dec 2026 — src/lib/99acres): the connection, the enquiries brought in, and the lead source.
ALTER TYPE "LeadSource" ADD VALUE IF NOT EXISTS 'NINETY_NINE_ACRES';

CREATE TABLE IF NOT EXISTS "ninety_nine_acres_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "userName" TEXT NOT NULL,
    "passwordEnc" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "pulledThrough" TIMESTAMP(3),
    "lastPulledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "ownerUserId" TEXT,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ninety_nine_acres_connections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ninety_nine_acres_enquiries" (
    "queryId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "queryTime" TIMESTAMP(3),
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "contactId" TEXT,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ninety_nine_acres_enquiries_pkey" PRIMARY KEY ("queryId")
);
CREATE INDEX IF NOT EXISTS "ninety_nine_acres_enquiries_receivedAt_idx" ON "ninety_nine_acres_enquiries"("receivedAt");
