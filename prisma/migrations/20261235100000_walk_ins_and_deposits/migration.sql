-- Phase 0 A (owner, 5 Dec 2026): walk-in customers and payments without an invoice. Additive: new tables, and a pay-now
-- link may now be for a deposit instead of a document. Every existing link has a document, and still must have one or
-- the other (payment_links_document_or_deposit).

-- A walk-in is a Company (CONSUMER address) with one Contact; this row is its phone number's — one walk-in a number
-- (src/lib/walk-ins/server.ts).
CREATE TYPE "WalkInChannel" AS ENUM ('COUNTER', 'QR_MENU', 'BOOKING', 'CHECK_IN', 'WEBSITE', 'OTHER');

CREATE TABLE "walk_in_customers" (
    "id" TEXT NOT NULL,
    "phoneKey" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "firstVia" "WalkInChannel" NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "walk_in_customers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "walk_in_customers_phoneKey_key" ON "walk_in_customers"("phoneKey");
CREATE UNIQUE INDEX "walk_in_customers_companyId_key" ON "walk_in_customers"("companyId");
CREATE UNIQUE INDEX "walk_in_customers_contactId_key" ON "walk_in_customers"("contactId");
ALTER TABLE "walk_in_customers" ADD CONSTRAINT "walk_in_customers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "walk_in_customers" ADD CONSTRAINT "walk_in_customers_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Deposits and advances asked before there's an invoice (src/lib/deposits/server.ts), and the business's refund policy.
CREATE TYPE "CustomerDepositStatus" AS ENUM ('REQUESTED', 'PAID', 'CANCELLED');

CREATE TABLE "customer_deposits" (
    "id" TEXT NOT NULL,
    "depositSeq" SERIAL NOT NULL,
    "companyId" TEXT NOT NULL,
    "contactId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "purpose" TEXT NOT NULL,
    "status" "CustomerDepositStatus" NOT NULL DEFAULT 'REQUESTED',
    "sourceType" TEXT,
    "sourceId" TEXT,
    "forAt" TIMESTAMP(3),
    "freeCancelHours" INTEGER NOT NULL DEFAULT 24,
    "lateCancelKeepPercent" INTEGER NOT NULL DEFAULT 50,
    "noShowKeepPercent" INTEGER NOT NULL DEFAULT 100,
    "branchId" TEXT,
    "paymentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "keptAmount" DECIMAL(12,2),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "customer_deposits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customer_deposits_depositSeq_key" ON "customer_deposits"("depositSeq");
CREATE UNIQUE INDEX "customer_deposits_paymentId_key" ON "customer_deposits"("paymentId");
CREATE INDEX "customer_deposits_companyId_idx" ON "customer_deposits"("companyId");
CREATE INDEX "customer_deposits_sourceType_sourceId_idx" ON "customer_deposits"("sourceType", "sourceId");
CREATE INDEX "customer_deposits_status_idx" ON "customer_deposits"("status");
ALTER TABLE "customer_deposits" ADD CONSTRAINT "customer_deposits_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_deposits" ADD CONSTRAINT "customer_deposits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "deposit_policies" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "freeCancelHours" INTEGER NOT NULL DEFAULT 24,
    "lateCancelKeepPercent" INTEGER NOT NULL DEFAULT 50,
    "noShowKeepPercent" INTEGER NOT NULL DEFAULT 100,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "deposit_policies_pkey" PRIMARY KEY ("id")
);

-- A pay-now link for a deposit: no document, the deposit instead. Read by name only (src/lib/tenancy/clients.ts).
ALTER TABLE "payment_links" ADD COLUMN "depositId" TEXT;
ALTER TABLE "payment_links" ALTER COLUMN "documentId" DROP NOT NULL;
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_document_or_deposit" CHECK ("documentId" IS NOT NULL OR "depositId" IS NOT NULL);
CREATE INDEX "payment_links_depositId_idx" ON "payment_links"("depositId");
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_depositId_fkey" FOREIGN KEY ("depositId") REFERENCES "customer_deposits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
