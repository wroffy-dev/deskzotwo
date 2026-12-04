-- JustDial (owner, 4 Dec 2026 — src/lib/justdial): the lead source, the listing's secret address, and the enquiries
-- brought in.
ALTER TYPE "LeadSource" ADD VALUE IF NOT EXISTS 'JUSTDIAL';

CREATE TABLE IF NOT EXISTS "justdial_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "pushTokenHash" TEXT NOT NULL,
    "pushTokenEnc" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "lastPushAt" TIMESTAMP(3),
    "lastError" TEXT,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "justdial_connections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "justdial_connections_pushTokenHash_key" ON "justdial_connections"("pushTokenHash");

CREATE TABLE IF NOT EXISTS "justdial_enquiries" (
    "jdLeadId" TEXT NOT NULL,
    "category" TEXT,
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "contactId" TEXT,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "justdial_enquiries_pkey" PRIMARY KEY ("jdLeadId")
);
CREATE INDEX IF NOT EXISTS "justdial_enquiries_receivedAt_idx" ON "justdial_enquiries"("receivedAt");
