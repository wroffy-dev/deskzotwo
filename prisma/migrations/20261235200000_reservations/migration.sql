-- Reservations (owner, 5 Dec 2026 — Phase 0 B, src/lib/reservations): resources (tables, rooms, chairs, courts),
-- public reservation pages, and reservations by time slot or by the night. Additive: new types and tables only;
-- a workspace that never installs the module keeps them empty.

-- CreateEnum
CREATE TYPE "ResourceKind" AS ENUM ('TABLE', 'ROOM', 'CHAIR', 'COURT', 'CLASS', 'DESK', 'VENUE', 'OTHER');

-- CreateEnum
CREATE TYPE "ReservationMode" AS ENUM ('SLOT', 'NIGHTS');

-- CreateEnum
CREATE TYPE "ReservationState" AS ENUM ('BOOKED', 'WAITLIST', 'SEATED', 'COMPLETED', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReservationSource" AS ENUM ('ONLINE', 'STAFF', 'WALK_IN');

-- CreateTable
CREATE TABLE "resources" (
    "id" TEXT NOT NULL,
    "kind" "ResourceKind" NOT NULL DEFAULT 'TABLE',
    "name" TEXT NOT NULL,
    "mode" "ReservationMode" NOT NULL DEFAULT 'SLOT',
    "capacity" INTEGER NOT NULL DEFAULT 2,
    "minParty" INTEGER NOT NULL DEFAULT 1,
    "area" TEXT,
    "hours" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "online" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_pages" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "mode" "ReservationMode" NOT NULL DEFAULT 'SLOT',
    "resourceIds" TEXT[],
    "hours" JSONB NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 90,
    "stepMinutes" INTEGER NOT NULL DEFAULT 30,
    "bufferMinutes" INTEGER NOT NULL DEFAULT 0,
    "daysAhead" INTEGER NOT NULL DEFAULT 30,
    "minNoticeMinutes" INTEGER NOT NULL DEFAULT 60,
    "maxPartySize" INTEGER NOT NULL DEFAULT 8,
    "checkInTime" TEXT NOT NULL DEFAULT '14:00',
    "checkOutTime" TEXT NOT NULL DEFAULT '11:00',
    "maxNights" INTEGER NOT NULL DEFAULT 14,
    "waitlist" BOOLEAN NOT NULL DEFAULT true,
    "depositPerPerson" DECIMAL(14,2),
    "policy" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservation_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservations" (
    "id" TEXT NOT NULL,
    "reservationSeq" SERIAL NOT NULL,
    "pageId" TEXT,
    "resourceId" TEXT,
    "mode" "ReservationMode" NOT NULL DEFAULT 'SLOT',
    "status" "ReservationState" NOT NULL DEFAULT 'BOOKED',
    "source" "ReservationSource" NOT NULL DEFAULT 'STAFF',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "nights" INTEGER,
    "partySize" INTEGER NOT NULL,
    "guestName" TEXT NOT NULL,
    "guestPhone" TEXT,
    "guestEmail" TEXT,
    "companyId" TEXT,
    "contactId" TEXT,
    "guestConsent" JSONB,
    "notes" TEXT,
    "staffNotes" TEXT,
    "zone" TEXT,
    "tokenHash" TEXT,
    "sourceHash" TEXT,
    "depositDue" DECIMAL(14,2),
    "depositRef" TEXT,
    "depositPaidAt" TIMESTAMP(3),
    "seatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "noShowAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resources_active_sortOrder_idx" ON "resources"("active", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_pages_slug_key" ON "reservation_pages"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "reservations_reservationSeq_key" ON "reservations"("reservationSeq");

-- CreateIndex
CREATE UNIQUE INDEX "reservations_tokenHash_key" ON "reservations"("tokenHash");

-- CreateIndex
CREATE INDEX "reservations_resourceId_startsAt_idx" ON "reservations"("resourceId", "startsAt");

-- CreateIndex
CREATE INDEX "reservations_status_startsAt_idx" ON "reservations"("status", "startsAt");

-- CreateIndex
CREATE INDEX "reservations_pageId_createdAt_idx" ON "reservations"("pageId", "createdAt");

-- CreateIndex
CREATE INDEX "reservations_guestPhone_idx" ON "reservations"("guestPhone");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "reservation_pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

