-- Integration control (owner, 4 Dec 2026): which integrations each plan keeps, staff overrides per workspace, a
-- platform-wide switch, and the health workspaces report. Additive: every plan keeps every integration until staff say.
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "allIntegrations" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "plan_integrations" (
    "planId" TEXT NOT NULL,
    "integrationKey" TEXT NOT NULL,
    CONSTRAINT "plan_integrations_pkey" PRIMARY KEY ("planId","integrationKey")
);

CREATE TABLE IF NOT EXISTS "tenant_integration_overrides" (
    "tenantId" TEXT NOT NULL,
    "integrationKey" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "byStaffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_integration_overrides_pkey" PRIMARY KEY ("tenantId","integrationKey")
);

CREATE TABLE IF NOT EXISTS "platform_integrations" (
    "key" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "byStaffId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_integrations_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "tenant_integration_health" (
    "tenantId" TEXT NOT NULL,
    "integrationKey" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "pausedUntil" TIMESTAMP(3),
    "pauses" INTEGER NOT NULL DEFAULT 0,
    "recoveredAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_integration_health_pkey" PRIMARY KEY ("tenantId","integrationKey")
);

CREATE INDEX IF NOT EXISTS "tenant_integration_health_pausedUntil_idx" ON "tenant_integration_health"("pausedUntil");

DO $$ BEGIN
  ALTER TABLE "plan_integrations" ADD CONSTRAINT "plan_integrations_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "tenant_integration_overrides" ADD CONSTRAINT "tenant_integration_overrides_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "tenant_integration_health" ADD CONSTRAINT "tenant_integration_health_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
