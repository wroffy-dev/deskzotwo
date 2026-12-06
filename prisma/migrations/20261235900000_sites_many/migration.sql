-- Deskzo Sites, more than one website per workspace (owner, 6 Dec 2026; src/lib/sites/keys.ts): a name for each in the
-- list of the workspace's websites. Additive: the website every workspace has keeps its key "site".
ALTER TABLE "sites" ADD COLUMN IF NOT EXISTS "name" TEXT;
