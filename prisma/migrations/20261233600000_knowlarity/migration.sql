-- Knowlarity cloud calling (owner, 4 Dec 2026 — src/lib/telephony/knowlarity.ts): the provider, and the second key and plan channel its API takes.
ALTER TYPE "TelephonyProvider" ADD VALUE IF NOT EXISTS 'KNOWLARITY';

ALTER TABLE "telephony_connections" ADD COLUMN IF NOT EXISTS "appKeyEnc" TEXT;
ALTER TABLE "telephony_connections" ADD COLUMN IF NOT EXISTS "channel" TEXT;
