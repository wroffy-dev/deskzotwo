-- "Contacts from email" (owner, 27 Nov 2026 — src/lib/email-contacts): senders suggested as contacts, customer-or-vendor
-- points per company, and the Skip List.
-- CreateTable
CREATE TABLE "email_contact_suggestions" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT,
    "company" TEXT,
    "designation" TEXT,
    "mobile" TEXT,
    "officePhone" TEXT,
    "alternateEmail" TEXT,
    "website" TEXT,
    "linkedIn" TEXT,
    "address" TEXT,
    "typeKey" TEXT NOT NULL,
    "companyId" TEXT,
    "seenBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "emails" INTEGER NOT NULL DEFAULT 1,
    "lastSubject" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "contactId" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_contact_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_type_scores" (
    "key" TEXT NOT NULL,
    "customer" INTEGER NOT NULL DEFAULT 0,
    "vendor" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_type_scores_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "email_contact_skips" (
    "id" TEXT NOT NULL,
    "entry" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_contact_skips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_contact_suggestions_email_key" ON "email_contact_suggestions"("email");

-- CreateIndex
CREATE INDEX "email_contact_suggestions_status_lastSeenAt_idx" ON "email_contact_suggestions"("status", "lastSeenAt");

-- CreateIndex
CREATE INDEX "email_contact_suggestions_typeKey_idx" ON "email_contact_suggestions"("typeKey");

-- CreateIndex
CREATE UNIQUE INDEX "email_contact_skips_entry_key" ON "email_contact_skips"("entry");

-- AddForeignKey
ALTER TABLE "email_contact_suggestions" ADD CONSTRAINT "email_contact_suggestions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

