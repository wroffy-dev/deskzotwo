-- A workspace's database moved to another server (src/lib/platform/workspace-move.ts).
ALTER TABLE "tenants" ADD COLUMN "movingAt" TIMESTAMP(3);

CREATE TABLE "workspace_moves" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fromServerId" TEXT,
    "toServerId" TEXT,
    "fromName" TEXT NOT NULL,
    "toName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "step" TEXT NOT NULL DEFAULT 'Waiting to start',
    "token" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "cancelRequestedAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "oldDbName" TEXT NOT NULL,
    "oldDbRole" TEXT NOT NULL,
    "newDbName" TEXT,
    "newDbRole" TEXT,
    "sizeBytes" BIGINT,
    "tables" INTEGER,
    "rows" BIGINT,
    "error" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "cleanedAt" TIMESTAMP(3),
    "dropDbName" TEXT,
    "dropDbRole" TEXT,
    "dropServerId" TEXT,
    "dropAfter" TIMESTAMP(3),
    "droppedAt" TIMESTAMP(3),

    CONSTRAINT "workspace_moves_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_moves_status_check" CHECK ("status" IN ('WAITING', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED'))
);

CREATE INDEX "workspace_moves_tenantId_createdAt_idx" ON "workspace_moves"("tenantId", "createdAt");
CREATE INDEX "workspace_moves_status_idx" ON "workspace_moves"("status");
-- One move of a workspace at a time, and one under way at a time.
CREATE UNIQUE INDEX "workspace_moves_one_open" ON "workspace_moves"("tenantId") WHERE "status" IN ('WAITING', 'RUNNING');
CREATE UNIQUE INDEX "workspace_moves_one_running" ON "workspace_moves"("status") WHERE "status" = 'RUNNING';
