-- Version-2 designs (src/lib/sites/studio) carry the sample business data a new site starts with: products,
-- treatments, team, opening hours. Null for version-1 designs. Frozen with the website once published.
ALTER TABLE "site_template_versions" ADD COLUMN IF NOT EXISTS "data" JSONB;

CREATE OR REPLACE FUNCTION "site_template_versions_frozen"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' AND (NEW."spec" IS DISTINCT FROM OLD."spec" OR NEW."data" IS DISTINCT FROM OLD."data" OR NEW."version" <> OLD."version" OR NEW."templateId" <> OLD."templateId") THEN
    RAISE EXCEPTION 'A published template version cannot be changed; make a new version.';
  END IF;
  IF OLD."status" = 'RETIRED' AND NEW."status" <> 'RETIRED' THEN
    RAISE EXCEPTION 'A retired template version cannot be offered again; make a new version.';
  END IF;
  IF OLD."status" = 'PUBLISHED' AND NEW."status" = 'DRAFT' THEN
    RAISE EXCEPTION 'A published template version cannot go back to draft.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
