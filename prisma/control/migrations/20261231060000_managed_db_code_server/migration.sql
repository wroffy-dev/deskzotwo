-- A managed database's partner (src/lib/platform/app-servers.ts, setDbCodeServer): the database server of ours whose
-- agent runs its workspaces' code.
ALTER TABLE "db_servers" ADD COLUMN "codeServerId" TEXT;
