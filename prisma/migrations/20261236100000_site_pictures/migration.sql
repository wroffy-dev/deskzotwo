-- Website pictures (owner, 6 Dec 2026 — src/lib/sites/pictures.ts): uploaded logos, icons and pictures.
CREATE TABLE IF NOT EXISTS "site_pictures" (
    "id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "alt" TEXT NOT NULL DEFAULT '',
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_pictures_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "site_pictures_sha256_key" ON "site_pictures"("sha256");
CREATE INDEX IF NOT EXISTS "site_pictures_createdAt_idx" ON "site_pictures"("createdAt");
