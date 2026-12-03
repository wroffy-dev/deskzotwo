-- Reactions on a lead's notes, from the Leads list's side preview (owner, 29 Nov 2026 — src/actions/lead-preview.ts).
CREATE TABLE "activity_reactions" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_reactions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "activity_reactions_activityId_userId_emoji_key" ON "activity_reactions"("activityId", "userId", "emoji");
CREATE INDEX "activity_reactions_activityId_idx" ON "activity_reactions"("activityId");
