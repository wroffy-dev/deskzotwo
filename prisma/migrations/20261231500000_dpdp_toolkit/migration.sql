-- The DPDP toolkit, phase 1 (owner, 28 Nov 2026 — src/lib/privacy): the privacy notice, its versions and who it was sent to,
-- and consent recorded as "told by the notice" for people the business already dealt with.
-- AlterEnum
ALTER TYPE "ConsentSource" ADD VALUE IF NOT EXISTS 'NOTICE';

-- CreateTable
CREATE TABLE "privacy_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "grievanceName" TEXT,
    "grievanceEmail" TEXT,
    "noticeVersion" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "privacy_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "privacy_notices" (
    "version" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "privacy_notices_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "privacy_notice_sends" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "reason" TEXT,
    "origin" TEXT NOT NULL,
    "queuedById" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "privacy_notice_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "privacy_notice_sends_status_queuedAt_idx" ON "privacy_notice_sends"("status", "queuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "privacy_notice_sends_contactId_version_key" ON "privacy_notice_sends"("contactId", "version");

-- AddForeignKey
ALTER TABLE "privacy_notice_sends" ADD CONSTRAINT "privacy_notice_sends_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "privacy_notice_sends" ADD CONSTRAINT "privacy_notice_sends_version_fkey" FOREIGN KEY ("version") REFERENCES "privacy_notices"("version") ON DELETE RESTRICT ON UPDATE CASCADE;

