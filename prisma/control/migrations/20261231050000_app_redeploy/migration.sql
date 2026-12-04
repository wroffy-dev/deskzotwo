-- A workspace's container on another server, made again on staff's word (src/lib/platform/app-servers.ts,
-- redeployWorkspaceApp): when it was last asked for.
ALTER TABLE "tenants" ADD COLUMN "appRedeployAt" TIMESTAMP(3);
