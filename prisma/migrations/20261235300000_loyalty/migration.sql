-- Loyalty & offers (Phase 0 C, 5 Dec 2026 — src/lib/loyalty): the points programme, its members and ledger, coupons
-- and rewards, personal codes, and what was taken off each bill. New tables only: nothing existing changes.

-- CreateEnum
CREATE TYPE "LoyaltyEntryKind" AS ENUM ('EARN', 'REFERRAL', 'ADJUST', 'REDEEM', 'RESTORE', 'REVERSE', 'EXPIRE');

-- CreateEnum
CREATE TYPE "LoyaltyOfferKind" AS ENUM ('COUPON', 'REWARD');

-- CreateEnum
CREATE TYPE "LoyaltyDiscountKind" AS ENUM ('PERCENT', 'AMOUNT');

-- CreateEnum
CREATE TYPE "LoyaltyCodeReason" AS ENUM ('BIRTHDAY', 'ANNIVERSARY', 'GIVEN');

-- CreateEnum
CREATE TYPE "LoyaltyApplicationKind" AS ENUM ('POINTS', 'OFFER');

-- CreateTable
CREATE TABLE "loyalty_programs" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "pointsPer100" DECIMAL(10,2) NOT NULL DEFAULT 5,
    "pointValue" DECIMAL(10,4) NOT NULL DEFAULT 0.25,
    "minRedeemPoints" INTEGER NOT NULL DEFAULT 100,
    "maxRedeemPercent" INTEGER NOT NULL DEFAULT 50,
    "expiryDays" INTEGER NOT NULL DEFAULT 365,
    "referrerPoints" INTEGER NOT NULL DEFAULT 100,
    "referredPoints" INTEGER NOT NULL DEFAULT 0,
    "birthdayOfferId" TEXT,
    "anniversaryOfferId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_members" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "pointsBalance" INTEGER NOT NULL DEFAULT 0,
    "pointsEarned" INTEGER NOT NULL DEFAULT 0,
    "referralCode" TEXT NOT NULL,
    "referredById" TEXT,
    "referralRewardedAt" TIMESTAMP(3),
    "birthday" DATE,
    "anniversary" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_entries" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "kind" "LoyaltyEntryKind" NOT NULL,
    "points" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "documentId" TEXT,
    "key" TEXT,
    "lots" JSONB,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_offers" (
    "id" TEXT NOT NULL,
    "kind" "LoyaltyOfferKind" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "code" TEXT,
    "discountKind" "LoyaltyDiscountKind" NOT NULL,
    "discountValue" DECIMAL(12,2) NOT NULL,
    "maxDiscount" DECIMAL(12,2),
    "minBill" DECIMAL(12,2),
    "pointsCost" INTEGER,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "usageLimit" INTEGER,
    "perCustomerLimit" INTEGER,
    "codeValidDays" INTEGER NOT NULL DEFAULT 30,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_codes" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "reason" "LoyaltyCodeReason" NOT NULL,
    "occasion" TEXT,
    "validUntil" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_applications" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" "LoyaltyApplicationKind" NOT NULL,
    "offerId" TEXT,
    "codeId" TEXT,
    "points" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "entryId" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releasedWhy" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_members_companyId_key" ON "loyalty_members"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_members_referralCode_key" ON "loyalty_members"("referralCode");

-- CreateIndex
CREATE INDEX "loyalty_members_birthday_idx" ON "loyalty_members"("birthday");

-- CreateIndex
CREATE INDEX "loyalty_members_anniversary_idx" ON "loyalty_members"("anniversary");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_entries_key_key" ON "loyalty_entries"("key");

-- CreateIndex
CREATE INDEX "loyalty_entries_memberId_createdAt_idx" ON "loyalty_entries"("memberId", "createdAt");

-- CreateIndex
CREATE INDEX "loyalty_entries_expiresAt_idx" ON "loyalty_entries"("expiresAt");

-- CreateIndex
CREATE INDEX "loyalty_entries_documentId_idx" ON "loyalty_entries"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_offers_code_key" ON "loyalty_offers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_codes_code_key" ON "loyalty_codes"("code");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_codes_memberId_occasion_key" ON "loyalty_codes"("memberId", "occasion");

-- CreateIndex
CREATE INDEX "loyalty_applications_documentId_idx" ON "loyalty_applications"("documentId");

-- CreateIndex
CREATE INDEX "loyalty_applications_offerId_companyId_idx" ON "loyalty_applications"("offerId", "companyId");

-- CreateIndex
CREATE INDEX "loyalty_applications_codeId_idx" ON "loyalty_applications"("codeId");

-- AddForeignKey
ALTER TABLE "loyalty_members" ADD CONSTRAINT "loyalty_members_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_members" ADD CONSTRAINT "loyalty_members_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "loyalty_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "loyalty_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_codes" ADD CONSTRAINT "loyalty_codes_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "loyalty_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_codes" ADD CONSTRAINT "loyalty_codes_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "loyalty_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_applications" ADD CONSTRAINT "loyalty_applications_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "loyalty_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_applications" ADD CONSTRAINT "loyalty_applications_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "loyalty_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

