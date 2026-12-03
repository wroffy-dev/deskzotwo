-- The stage path under a lead's title (owner, 28 Nov 2026 — src/lib/leads/stage-path.ts). On unless an admin switches it
-- off in Settings › Pipeline; a workspace with no row has it on.
CREATE TABLE "lead_stage_path" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "showPath" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_stage_path_pkey" PRIMARY KEY ("id")
);
