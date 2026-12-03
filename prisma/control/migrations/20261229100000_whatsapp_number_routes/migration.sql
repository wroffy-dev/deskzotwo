-- Which workspace a WhatsApp number connected through Deskzo's own Meta app belongs to.
CREATE TABLE "whatsapp_number_routes" (
    "phoneNumberId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),

    CONSTRAINT "whatsapp_number_routes_pkey" PRIMARY KEY ("phoneNumberId")
);

CREATE INDEX "whatsapp_number_routes_tenantId_idx" ON "whatsapp_number_routes"("tenantId");

ALTER TABLE "whatsapp_number_routes" ADD CONSTRAINT "whatsapp_number_routes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
