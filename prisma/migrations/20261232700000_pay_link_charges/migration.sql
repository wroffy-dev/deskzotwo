-- Pay-now link gateway charges (owner, 30 Nov 2026 — src/lib/collect/charges.ts).
ALTER TABLE "collection_settings" ADD COLUMN "gatewayChargePercent" DECIMAL(5,2);

CREATE TABLE "payment_link_charges" (
    "linkId" TEXT NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,
    "charge" DECIMAL(12,2) NOT NULL,
    "taxRatePercent" DECIMAL(5,2) NOT NULL,
    "tax" DECIMAL(12,2) NOT NULL,
    "debitNoteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_link_charges_pkey" PRIMARY KEY ("linkId")
);

CREATE INDEX "payment_link_charges_debitNoteId_idx" ON "payment_link_charges"("debitNoteId");
