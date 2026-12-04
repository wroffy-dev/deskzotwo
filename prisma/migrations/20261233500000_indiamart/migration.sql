-- IndiaMART Lead Manager (owner, 4 Dec 2026 — src/lib/indiamart): the connection, the enquiries brought in, and the lead source.
ALTER TYPE "LeadSource" ADD VALUE IF NOT EXISTS 'INDIAMART';

CREATE TABLE IF NOT EXISTS "indiamart_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "apiKeyEnc" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "pulledThrough" TIMESTAMP(3),
    "lastPulledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastPushAt" TIMESTAMP(3),
    "ownerUserId" TEXT,
    "pushTokenHash" TEXT NOT NULL,
    "pushTokenEnc" TEXT NOT NULL,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "indiamart_connections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "indiamart_connections_pushTokenHash_key" ON "indiamart_connections"("pushTokenHash");

CREATE TABLE IF NOT EXISTS "indiamart_enquiries" (
    "queryId" TEXT NOT NULL,
    "queryType" TEXT NOT NULL,
    "queryTime" TIMESTAMP(3),
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "contactId" TEXT,
    "via" TEXT NOT NULL,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "indiamart_enquiries_pkey" PRIMARY KEY ("queryId")
);
CREATE INDEX IF NOT EXISTS "indiamart_enquiries_receivedAt_idx" ON "indiamart_enquiries"("receivedAt");
