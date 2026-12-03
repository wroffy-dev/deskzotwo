-- A database server's own HTTPS proxy, the gate (src/lib/platform/app-gate.ts): the public address it was found to
-- answer at, when it last proved itself there, when it was last checked, and its workspaces' DNS records.
ALTER TABLE "db_servers" ADD COLUMN "gateIp" TEXT,
ADD COLUMN "gateSeenAt" TIMESTAMP(3),
ADD COLUMN "gateCheckedAt" TIMESTAMP(3),
ADD COLUMN "gateDns" JSONB;
