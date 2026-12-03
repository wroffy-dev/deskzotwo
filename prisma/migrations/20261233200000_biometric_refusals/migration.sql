-- The last refused call of each biometric terminal, and why (owner, 30 Nov 2026 — src/lib/hr/device-refusals.ts).
CREATE TABLE "biometric_device_refusals" (
    "deviceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "fromAddress" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "biometric_device_refusals_pkey" PRIMARY KEY ("deviceId")
);
