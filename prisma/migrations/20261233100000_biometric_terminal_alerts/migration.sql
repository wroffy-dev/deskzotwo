-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'BIOMETRIC_TERMINAL';

-- CreateTable
CREATE TABLE "biometric_device_alerts" (
    "deviceId" TEXT NOT NULL,
    "lastSeen" TIMESTAMP(3) NOT NULL,
    "alertedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biometric_device_alerts_pkey" PRIMARY KEY ("deviceId")
);

-- AddForeignKey
ALTER TABLE "biometric_device_alerts" ADD CONSTRAINT "biometric_device_alerts_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "biometric_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
