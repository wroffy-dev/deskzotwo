-- Workspaces on our database servers (src/lib/platform/db-servers.ts): which one each is on, which countries go where,
-- and a warm pool per server.
ALTER TABLE "tenants" ADD COLUMN "dbServerId" TEXT;
CREATE INDEX "tenants_dbServerId_idx" ON "tenants"("dbServerId");

ALTER TABLE "db_servers" ADD COLUMN "placeCountries" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "warm_databases" ADD COLUMN "dbServerId" TEXT;
CREATE INDEX "warm_databases_dbServerId_claimedAt_idx" ON "warm_databases"("dbServerId", "claimedAt");
