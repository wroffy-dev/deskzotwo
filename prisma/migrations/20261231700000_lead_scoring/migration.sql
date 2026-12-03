-- Lead scoring (owner, 28 Nov 2026 — src/lib/leads/score.ts): the signals an admin leaves out, what the workspace's own
-- won and lost leads teach the score, and each lead's last score before it closed (the accuracy report).
-- CreateTable
CREATE TABLE "lead_score_settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "off" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_score_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_score_model" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "data" JSONB NOT NULL,
    "closed" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_score_model_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_score_outcomes" (
    "leadId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "grade" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_score_outcomes_pkey" PRIMARY KEY ("leadId")
);

-- CreateIndex
CREATE INDEX "lead_score_outcomes_closedAt_idx" ON "lead_score_outcomes"("closedAt");
