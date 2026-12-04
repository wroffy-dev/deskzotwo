-- Housing.com (owner, 4 Dec 2026 — src/lib/housing): the connection, the enquiries brought in, and the lead source.
ALTER TYPE "LeadSource" ADD VALUE IF NOT EXISTS 'HOUSING';

CREATE TABLE IF NOT EXISTS "housing_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "profileId" TEXT NOT NULL DEFAULT '',
    "apiKeyEnc" TEXT NOT NULL DEFAULT '',
    "pushEnabled" BOOLEAN NOT NULL DEFAULT false,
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
    CONSTRAINT "housing_connections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "housing_connections_pushTokenHash_key" ON "housing_connections"("pushTokenHash");

CREATE TABLE IF NOT EXISTS "housing_enquiries" (
    "enquiryKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "queryTime" TIMESTAMP(3),
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "contactId" TEXT,
    "via" TEXT NOT NULL,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "housing_enquiries_pkey" PRIMARY KEY ("enquiryKey")
);
CREATE INDEX IF NOT EXISTS "housing_enquiries_receivedAt_idx" ON "housing_enquiries"("receivedAt");
