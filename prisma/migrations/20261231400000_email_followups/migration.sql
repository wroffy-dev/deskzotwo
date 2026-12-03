-- Email follow-ups (owner, 27 Nov 2026 — src/lib/email-followups): customer emails waiting for a reply, bounced addresses
-- and contacts who have left, and follow-ups to emailed quotes. Each off until an admin switches it on.
-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EMAIL_UNANSWERED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'CONTACT_EMAIL_PROBLEM';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'QUOTE_FOLLOW_UP';

-- CreateTable
CREATE TABLE "email_followup_settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "unansweredOn" BOOLEAN NOT NULL DEFAULT false,
    "nudgeAfterHours" INTEGER NOT NULL DEFAULT 24,
    "escalateAfterHours" INTEGER NOT NULL DEFAULT 48,
    "bouncesOn" BOOLEAN NOT NULL DEFAULT false,
    "quotesOn" BOOLEAN NOT NULL DEFAULT false,
    "quoteFirstDays" INTEGER NOT NULL DEFAULT 3,
    "quoteSecondDays" INTEGER NOT NULL DEFAULT 7,
    "quoteExpiryDays" INTEGER NOT NULL DEFAULT 2,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_followup_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_unanswered" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "outcome" TEXT,
    "reason" TEXT,
    "nudgedAt" TIMESTAMP(3),
    "managerId" TEXT,
    "escalatedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_unanswered_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_left_hints" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "said" TEXT NOT NULL,
    "otherEmails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "userId" TEXT NOT NULL,
    "toldUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_left_hints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_follow_ups" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "ownerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "contactIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sentAt" TIMESTAMP(3),
    "sentTo" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_unanswered_messageId_key" ON "email_unanswered"("messageId");

-- CreateIndex
CREATE INDEX "email_unanswered_outcome_createdAt_idx" ON "email_unanswered"("outcome", "createdAt");

-- CreateIndex
CREATE INDEX "email_unanswered_userId_outcome_idx" ON "email_unanswered"("userId", "outcome");

-- CreateIndex
CREATE UNIQUE INDEX "contact_left_hints_contactId_key" ON "contact_left_hints"("contactId");

-- CreateIndex
CREATE INDEX "quote_follow_ups_ownerId_status_idx" ON "quote_follow_ups"("ownerId", "status");

-- CreateIndex
CREATE INDEX "quote_follow_ups_status_createdAt_idx" ON "quote_follow_ups"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "quote_follow_ups_documentId_step_key" ON "quote_follow_ups"("documentId", "step");

-- AddForeignKey
ALTER TABLE "email_unanswered" ADD CONSTRAINT "email_unanswered_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "mail_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_left_hints" ADD CONSTRAINT "contact_left_hints_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_follow_ups" ADD CONSTRAINT "quote_follow_ups_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "trade_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

