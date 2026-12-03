-- Contacts from email (owner, 29 Nov 2026 — src/lib/email-contacts): each contact's blanks filled from an email signature,
-- kept with what they were, for Contacts › Updated from email and its Undo; and the morning note's notification type.
-- New table and a new enum value only; no foreign key.

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'CONTACTS_FROM_EMAIL';

CREATE TABLE "email_contact_fills" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "companyId" TEXT,
    "mailboxUserId" TEXT NOT NULL,
    "fromEmail" TEXT NOT NULL,
    "subject" TEXT,
    "fields" JSONB NOT NULL,
    "filledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,

    CONSTRAINT "email_contact_fills_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "email_contact_fills_filledAt_idx" ON "email_contact_fills"("filledAt");
CREATE INDEX "email_contact_fills_contactId_idx" ON "email_contact_fills"("contactId");
CREATE INDEX "email_contact_fills_mailboxUserId_filledAt_idx" ON "email_contact_fills"("mailboxUserId", "filledAt");
