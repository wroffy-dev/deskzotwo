-- MagicBricks (owner, 4 Dec 2026 — src/lib/magicbricks): the connection, the enquiries brought in, and the lead source.
ALTER TYPE "LeadSource" ADD VALUE IF NOT EXISTS 'MAGICBRICKS';

CREATE TABLE IF NOT EXISTS "magicbricks_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "keyUrlEnc" TEXT NOT NULL DEFAULT '',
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
    CONSTRAINT "magicbricks_connections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "magicbricks_connections_pushTokenHash_key" ON "magicbricks_connections"("pushTokenHash");

CREATE TABLE IF NOT EXISTS "magicbricks_enquiries" (
    "enquiryKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "queryTime" TIMESTAMP(3),
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "contactId" TEXT,
    "via" TEXT NOT NULL,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "magicbricks_enquiries_pkey" PRIMARY KEY ("enquiryKey")
);
CREATE INDEX IF NOT EXISTS "magicbricks_enquiries_receivedAt_idx" ON "magicbricks_enquiries"("receivedAt");
