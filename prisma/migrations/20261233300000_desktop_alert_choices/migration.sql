-- Which desktop notifications each person wants (owner, 2 Dec 2026).
CREATE TABLE IF NOT EXISTS "desktop_alert_choices" (
    "userId" TEXT NOT NULL,
    "off" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sound" BOOLEAN NOT NULL DEFAULT true,
    "officeHoursOnly" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "desktop_alert_choices_pkey" PRIMARY KEY ("userId")
);
