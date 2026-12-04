-- Integrations switched on or off in Settings › Integrations (owner, 4 Dec 2026). Absent means on.
CREATE TABLE IF NOT EXISTS "integration_switches" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_switches_pkey" PRIMARY KEY ("key")
);
