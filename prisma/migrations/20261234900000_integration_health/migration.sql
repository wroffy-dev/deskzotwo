-- How each integration has been going in this workspace (src/lib/integrations/health.ts). Additive.
CREATE TABLE IF NOT EXISTS "integration_health" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "pausedUntil" TIMESTAMP(3),
    "pauses" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "integration_health_pkey" PRIMARY KEY ("key")
);

-- Whoever manages settings is told when one pauses itself.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'INTEGRATION_PAUSED';
