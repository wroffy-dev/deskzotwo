-- Deskzo Sites, more than one website per workspace (owner, 6 Dec 2026; src/lib/sites/keys.ts): the first website keeps
-- the key "site"; another's key is its address name (<name>.<workspace>.<sites domain>). Every existing row is "site".
ALTER TABLE "sites" DROP CONSTRAINT IF EXISTS "sites_key_check";
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sites_key_shape') THEN
    ALTER TABLE "sites" ADD CONSTRAINT "sites_key_shape"
      CHECK ("key" ~ '^[a-z][a-z0-9-]{1,29}$' AND "key" !~ '--' AND "key" !~ '-$');
  END IF;
END $$;
