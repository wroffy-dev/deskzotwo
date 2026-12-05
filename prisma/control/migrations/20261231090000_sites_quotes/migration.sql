-- Deskzo Sites: the configurator and its estimates (docs/notes/sites-flow-map.md, B05–B08; src/lib/sites/quote.ts),
-- and the one-off price of a premium design. Additive: new tables and one new column on pending_signups.
-- CreateEnum
CREATE TYPE "SiteAddressChoice" AS ENUM ('DESKZO', 'OWN');

-- CreateEnum
CREATE TYPE "SiteQuoteLineKind" AS ENUM ('EDITION', 'ADDON', 'DESIGN');

-- AlterTable
ALTER TABLE "pending_signups" ADD COLUMN "siteQuoteId" TEXT;

-- CreateTable
CREATE TABLE "site_template_prices" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "site_template_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_config_drafts" (
    "id" TEXT NOT NULL,
    "browserHash" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "templateVersionId" TEXT NOT NULL,
    "businessName" TEXT NOT NULL DEFAULT '',
    "interval" "BillingInterval" NOT NULL DEFAULT 'MONTH',
    "addOnPlanIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "address" "SiteAddressChoice" NOT NULL DEFAULT 'DESKZO',
    "ownDomain" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_config_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_quotes" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "browserHash" TEXT NOT NULL,
    "draftId" TEXT,
    "templateId" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "templateVersionId" TEXT NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "businessName" TEXT NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "address" "SiteAddressChoice" NOT NULL,
    "ownDomain" TEXT,
    "currency" TEXT NOT NULL,
    "firstPayment" INTEGER NOT NULL,
    "renewal" INTEGER NOT NULL,
    "gstPercent" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT,
    "boundAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_quote_lines" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "SiteQuoteLineKind" NOT NULL,
    "name" TEXT NOT NULL,
    "planId" TEXT,
    "planPriceId" TEXT,
    "designPriceId" TEXT,
    "interval" "BillingInterval",
    "amount" INTEGER NOT NULL,

    CONSTRAINT "site_quote_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_template_prices_templateId_active_idx" ON "site_template_prices"("templateId", "active");

-- CreateIndex
CREATE INDEX "site_config_drafts_updatedAt_idx" ON "site_config_drafts"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "site_config_drafts_browserHash_templateId_key" ON "site_config_drafts"("browserHash", "templateId");

-- CreateIndex
CREATE UNIQUE INDEX "site_quotes_reference_key" ON "site_quotes"("reference");

-- CreateIndex
CREATE INDEX "site_quotes_browserHash_idx" ON "site_quotes"("browserHash");

-- CreateIndex
CREATE INDEX "site_quotes_createdAt_idx" ON "site_quotes"("createdAt");

-- CreateIndex
CREATE INDEX "site_quotes_tenantId_idx" ON "site_quotes"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "site_quote_lines_quoteId_position_key" ON "site_quote_lines"("quoteId", "position");

-- AddForeignKey
ALTER TABLE "site_template_prices" ADD CONSTRAINT "site_template_prices_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "site_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_config_drafts" ADD CONSTRAINT "site_config_drafts_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "site_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_quote_lines" ADD CONSTRAINT "site_quote_lines_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "site_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- At most one live price for each design and currency: a new price retires the one before (src/actions/platform/console-sites.ts).
CREATE UNIQUE INDEX "site_template_prices_one_active" ON "site_template_prices"("templateId", "currency") WHERE "active";
ALTER TABLE "site_template_prices" ADD CONSTRAINT "site_template_prices_amount_check" CHECK ("amount" > 0);
ALTER TABLE "site_quotes" ADD CONSTRAINT "site_quotes_amounts_check" CHECK ("firstPayment" >= 0 AND "renewal" >= 0 AND "gstPercent" >= 0);
ALTER TABLE "site_quote_lines" ADD CONSTRAINT "site_quote_lines_amount_check" CHECK ("amount" >= 0);
