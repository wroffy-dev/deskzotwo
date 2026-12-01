-- Database servers of ours for workspaces' databases (src/lib/platform/db-servers.ts).
CREATE TYPE "DbServerStatus" AS ENUM ('PENDING', 'READY', 'UNREACHABLE');

CREATE TABLE "db_servers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "adminServerId" TEXT,
    "status" "DbServerStatus" NOT NULL DEFAULT 'PENDING',
    "host" TEXT,
    "port" INTEGER,
    "provisionerCipher" TEXT,
    "serverVersion" TEXT,
    "lastError" TEXT,
    "checkedAt" TIMESTAMP(3),
    "enrolledAt" TIMESTAMP(3),
    "enrollTokenHash" TEXT,
    "enrollExpiresAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "db_servers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "db_servers_adminServerId_key" ON "db_servers"("adminServerId");
CREATE UNIQUE INDEX "db_servers_enrollTokenHash_key" ON "db_servers"("enrollTokenHash");
