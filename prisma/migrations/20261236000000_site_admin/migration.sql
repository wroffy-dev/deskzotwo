-- Website admin (owner, 6 Dec 2026 — src/lib/sites/enquiries.ts): each website's enquiry settings, and what its forms sent.
ALTER TABLE "sites" ADD COLUMN "enquiryOwnerUserId" TEXT;
ALTER TABLE "sites" ADD COLUMN "searchHidden" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "site_enquiries" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "siteKey" TEXT NOT NULL,
    "enquiryKey" TEXT NOT NULL,
    "page" TEXT NOT NULL DEFAULT '',
    "sectionId" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "message" TEXT,
    "outcome" TEXT NOT NULL,
    "leadId" TEXT,
    "contactId" TEXT,
    "note" TEXT,
    "senderHash" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_enquiries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "site_enquiries_seq_key" ON "site_enquiries"("seq");
CREATE UNIQUE INDEX "site_enquiries_enquiryKey_key" ON "site_enquiries"("enquiryKey");
CREATE INDEX "site_enquiries_siteKey_receivedAt_idx" ON "site_enquiries"("siteKey", "receivedAt");
CREATE INDEX "site_enquiries_senderHash_receivedAt_idx" ON "site_enquiries"("senderHash", "receivedAt");
