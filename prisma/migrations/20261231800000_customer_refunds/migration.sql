-- Refunds to customers (owner, 29 Nov 2026 — src/lib/receivables/refunds.ts): money paid back out of what's left of a
-- payment, by hand or through the gateway it came in by. New table and a new journal source only; no foreign key, so a
-- workspace's payments are untouched — the payment's id is kept, and refunds go with their payment in the code that
-- removes one.

ALTER TYPE "JournalSource" ADD VALUE IF NOT EXISTS 'REFUND';

CREATE TABLE "customer_refunds" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "exchangeRate" DECIMAL(14,6) NOT NULL DEFAULT 1,
    "refundedOn" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "gatewayId" TEXT,
    "providerPaymentId" TEXT,
    "providerRefundId" TEXT,
    "failureReason" TEXT,
    "failedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "journalEntryId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_refunds_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "customer_refunds_paymentId_idx" ON "customer_refunds"("paymentId");
CREATE INDEX "customer_refunds_companyId_idx" ON "customer_refunds"("companyId");
CREATE INDEX "customer_refunds_status_checkedAt_idx" ON "customer_refunds"("status", "checkedAt");
CREATE INDEX "customer_refunds_providerRefundId_idx" ON "customer_refunds"("providerRefundId");
