-- R&D only. No triggers or writes on operational recipes, COGS, stock or finance.
CREATE TABLE IF NOT EXISTS donas_rd_recipes (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL CHECK (slug='donas-dosas'),
  product_key TEXT NOT NULL CHECK (product_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  current_revision INTEGER NOT NULL DEFAULT 0 CHECK (current_revision>=0),
  UNIQUE(slug,product_key)
);
CREATE TABLE IF NOT EXISTS donas_rd_recipe_versions (
  recipe_id BIGINT NOT NULL REFERENCES donas_rd_recipes(id),
  revision INTEGER NOT NULL CHECK (revision>0),
  document_id BIGINT NOT NULL,
  bible_revision INTEGER NOT NULL,
  section_key TEXT NOT NULL,
  menu_item_id INTEGER REFERENCES donas_menu_items(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','rd','approved')),
  output_qty NUMERIC(18,6) CHECK (output_qty>0),
  output_unit TEXT NOT NULL CHECK (output_unit IN ('g','ml','pcs')),
  output_confirmed BOOLEAN NOT NULL DEFAULT false,
  change_note TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(recipe_id,revision),
  FOREIGN KEY(document_id,bible_revision) REFERENCES donas_knowledge_versions(document_id,revision),
  CHECK (NOT output_confirmed OR output_qty IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS donas_rd_recipe_components (
  recipe_id BIGINT NOT NULL,
  revision INTEGER NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no>0),
  ingredient_id INTEGER REFERENCES donas_ingredients(id) ON DELETE RESTRICT,
  child_recipe_id BIGINT,
  child_revision INTEGER,
  label TEXT NOT NULL,
  qty NUMERIC(18,6) CHECK (qty>0),
  unit TEXT NOT NULL CHECK (unit IN ('g','kg','ml','l','pcs')),
  PRIMARY KEY(recipe_id,revision,line_no),
  FOREIGN KEY(recipe_id,revision) REFERENCES donas_rd_recipe_versions(recipe_id,revision),
  FOREIGN KEY(child_recipe_id,child_revision) REFERENCES donas_rd_recipe_versions(recipe_id,revision),
  CHECK ((child_recipe_id IS NULL)=(child_revision IS NULL)),
  CHECK (num_nonnulls(ingredient_id,child_recipe_id)<=1)
);
CREATE TABLE IF NOT EXISTS donas_rd_cogs_previews (
  id BIGSERIAL PRIMARY KEY,
  recipe_id BIGINT NOT NULL,
  revision INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  snapshot JSONB NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  actor_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(recipe_id,revision) REFERENCES donas_rd_recipe_versions(recipe_id,revision),
  UNIQUE(recipe_id,revision,fingerprint)
);
CREATE INDEX IF NOT EXISTS donas_rd_bible_source ON donas_rd_recipe_versions(document_id,bible_revision,section_key);
-- All three snapshot tables are append-only, including unapproved versions.
DROP TRIGGER IF EXISTS donas_rd_versions_immutable ON donas_rd_recipe_versions;
CREATE TRIGGER donas_rd_versions_immutable BEFORE UPDATE OR DELETE ON donas_rd_recipe_versions
FOR EACH ROW EXECUTE FUNCTION donas_knowledge_immutable_version();
DROP TRIGGER IF EXISTS donas_rd_components_immutable ON donas_rd_recipe_components;
CREATE TRIGGER donas_rd_components_immutable BEFORE UPDATE OR DELETE ON donas_rd_recipe_components
FOR EACH ROW EXECUTE FUNCTION donas_knowledge_immutable_version();
DROP TRIGGER IF EXISTS donas_rd_cogs_immutable ON donas_rd_cogs_previews;
CREATE TRIGGER donas_rd_cogs_immutable BEFORE UPDATE OR DELETE ON donas_rd_cogs_previews
FOR EACH ROW EXECUTE FUNCTION donas_knowledge_immutable_version();
