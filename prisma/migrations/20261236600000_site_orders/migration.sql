-- A website's orders and appointment requests (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders.ts): what a
-- published website's checkout, pickup order and booking journey send, kept with the CRM customer and deposit they made.
-- And Website › Settings' switches for them on the site, read and written by name. New tables and a new column only.
ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "takes" JSONB;

CREATE TABLE IF NOT EXISTS "site_orders" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "siteKey" TEXT NOT NULL,
    "placeKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "page" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'new',
    "pay" TEXT NOT NULL,
    "payStatus" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "delivery" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "methodLabel" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" JSONB,
    "pickupAt" TIMESTAMP(3),
    "note" TEXT,
    "updates" BOOLEAN NOT NULL DEFAULT false,
    "companyId" TEXT,
    "contactId" TEXT,
    "depositId" TEXT,
    "paidAt" TIMESTAMP(3),
    "senderHash" TEXT NOT NULL,
    "statusAt" TIMESTAMP(3),
    "statusById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_orders_seq_key" ON "site_orders"("seq");
CREATE UNIQUE INDEX IF NOT EXISTS "site_orders_placeKey_key" ON "site_orders"("placeKey");
CREATE INDEX IF NOT EXISTS "site_orders_siteKey_createdAt_idx" ON "site_orders"("siteKey", "createdAt");
CREATE INDEX IF NOT EXISTS "site_orders_senderHash_createdAt_idx" ON "site_orders"("senderHash", "createdAt");

CREATE TABLE IF NOT EXISTS "site_bookings" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "siteKey" TEXT NOT NULL,
    "placeKey" TEXT NOT NULL,
    "page" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'requested',
    "serviceId" TEXT NOT NULL,
    "serviceName" TEXT NOT NULL,
    "personId" TEXT,
    "personName" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "firstVisit" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "updates" BOOLEAN NOT NULL DEFAULT false,
    "companyId" TEXT,
    "contactId" TEXT,
    "senderHash" TEXT NOT NULL,
    "statusAt" TIMESTAMP(3),
    "statusById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "site_bookings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_bookings_seq_key" ON "site_bookings"("seq");
CREATE UNIQUE INDEX IF NOT EXISTS "site_bookings_placeKey_key" ON "site_bookings"("placeKey");
CREATE INDEX IF NOT EXISTS "site_bookings_siteKey_createdAt_idx" ON "site_bookings"("siteKey", "createdAt");
CREATE INDEX IF NOT EXISTS "site_bookings_siteKey_startsAt_idx" ON "site_bookings"("siteKey", "startsAt");
CREATE INDEX IF NOT EXISTS "site_bookings_senderHash_createdAt_idx" ON "site_bookings"("senderHash", "createdAt");
