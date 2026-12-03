-- Notifications that need you, kept apart from updates (owner, 29 Nov 2026 — src/lib/notifications/triage.ts): a
-- snooze per notification, the kinds a person would rather have in a morning summary, and the summary's own kind.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'NOTIFICATION_DIGEST';

CREATE TABLE "notification_snoozes" (
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_snoozes_pkey" PRIMARY KEY ("notificationId")
);
CREATE INDEX "notification_snoozes_userId_until_idx" ON "notification_snoozes"("userId", "until");

CREATE TABLE "notification_digest_picks" (
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_digest_picks_pkey" PRIMARY KEY ("userId", "type")
);
