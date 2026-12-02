-- Workspaces' code on a database server of ours, beside their databases (src/lib/platform/app-servers.ts).
ALTER TABLE "db_servers" ADD COLUMN "appEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "appSeenAt" TIMESTAMP(3),
ADD COLUMN "appStatus" JSONB;

ALTER TABLE "tenants" ADD COLUMN "appServerId" TEXT,
ADD COLUMN "appPort" INTEGER;

ALTER TABLE "workspace_moves" ADD COLUMN "withApp" BOOLEAN NOT NULL DEFAULT false;

-- Each workspace's container there has a port of its own.
CREATE UNIQUE INDEX "tenants_appServerId_appPort_key" ON "tenants"("appServerId", "appPort");
