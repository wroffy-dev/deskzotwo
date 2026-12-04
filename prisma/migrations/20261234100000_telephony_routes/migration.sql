-- Who a call to the business line is for, by the number dialled, the IVR key or the call group; and everybody a
-- call's card was shown to, so all of them hear when it's answered or over (owner, 4 Dec 2026).
ALTER TABLE "telephony_calls" ADD COLUMN IF NOT EXISTS "shownTo" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "telephony_routes" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "number" TEXT,
    "numberKey" TEXT,
    "keyPressed" TEXT,
    "callGroup" TEXT,
    "departmentId" TEXT,
    "userIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "accountManager" BOOLEAN NOT NULL DEFAULT true,
    "missedCallsUserId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telephony_routes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "telephony_routes_connectionId_idx" ON "telephony_routes"("connectionId");

DO $$ BEGIN
  ALTER TABLE "telephony_routes" ADD CONSTRAINT "telephony_routes_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "telephony_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "telephony_routes" ADD CONSTRAINT "telephony_routes_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "telephony_routes" ADD CONSTRAINT "telephony_routes_missedCallsUserId_fkey" FOREIGN KEY ("missedCallsUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
