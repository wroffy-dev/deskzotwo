-- Deskzo Sites plans: several plans of Deskzo Sites, each with a card staff write (site_plan_cards) and introductory
-- prices for a number of months paid at once (site_plan_offers); the configurator's choice of plan and months, and
-- a quote's. Additive: two new tables and nullable columns.
-- AlterTable
ALTER TABLE "site_config_drafts" ADD COLUMN     "planId" TEXT,
ADD COLUMN     "termMonths" INTEGER;

-- AlterTable
ALTER TABLE "site_quotes" ADD COLUMN     "planKey" TEXT,
ADD COLUMN     "termMonths" INTEGER;

-- AlterTable
ALTER TABLE "site_quote_lines" ADD COLUMN     "months" INTEGER,
ADD COLUMN     "offerId" TEXT,
ADD COLUMN     "renewal" INTEGER;

-- CreateTable
CREATE TABLE "site_plan_cards" (
    "planId" TEXT NOT NULL,
    "tagline" TEXT NOT NULL DEFAULT '',
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "badge" TEXT,
    "why" TEXT,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_plan_cards_pkey" PRIMARY KEY ("planId")
);

-- CreateTable
CREATE TABLE "site_plan_offers" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "monthly" INTEGER NOT NULL,
    "label" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "site_plan_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_plan_offers_planId_active_idx" ON "site_plan_offers"("planId", "active");

-- AddForeignKey
ALTER TABLE "site_plan_cards" ADD CONSTRAINT "site_plan_cards_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_plan_offers" ADD CONSTRAINT "site_plan_offers_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One active offer for a plan, currency and number of months: a new one replaces it.
CREATE UNIQUE INDEX "site_plan_offers_one_active" ON "site_plan_offers"("planId", "currency", "months") WHERE "active";

ALTER TABLE "site_plan_offers" ADD CONSTRAINT "site_plan_offers_months_check" CHECK ("months" BETWEEN 1 AND 60);
ALTER TABLE "site_plan_offers" ADD CONSTRAINT "site_plan_offers_monthly_check" CHECK ("monthly" > 0);
ALTER TABLE "site_plan_offers" ADD CONSTRAINT "site_plan_offers_window_check" CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt");
ALTER TABLE "site_config_drafts" ADD CONSTRAINT "site_config_drafts_term_check" CHECK ("termMonths" IS NULL OR "termMonths" BETWEEN 1 AND 60);
ALTER TABLE "site_quotes" ADD CONSTRAINT "site_quotes_term_check" CHECK ("termMonths" IS NULL OR "termMonths" BETWEEN 1 AND 60);
ALTER TABLE "site_quote_lines" ADD CONSTRAINT "site_quote_lines_months_check" CHECK ("months" IS NULL OR "months" BETWEEN 1 AND 60);
ALTER TABLE "site_quote_lines" ADD CONSTRAINT "site_quote_lines_renewal_check" CHECK ("renewal" IS NULL OR "renewal" >= 0);
