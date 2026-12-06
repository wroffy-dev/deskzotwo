-- Website › Settings and Website › Features (owner, 6 Dec 2026 — src/lib/sites/site-switches.ts): the coming-soon or
-- maintenance screen shown instead of every page, and what the editor no longer offers. Read and written by name.
ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "offline" JSONB;
ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "featuresOff" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
