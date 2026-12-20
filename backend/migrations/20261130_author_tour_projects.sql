CREATE TABLE IF NOT EXISTS author_tour_projects (
  id UUID PRIMARY KEY,
  owner_provider_id BIGINT NOT NULL REFERENCES providers(id),
  title TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  pax INTEGER NOT NULL DEFAULT 2 CHECK (pax BETWEEN 1 AND 500),
  days JSONB NOT NULL DEFAULT '[]',
  included TEXT NOT NULL DEFAULT '',
  excluded TEXT NOT NULL DEFAULT '',
  images JSONB NOT NULL DEFAULT '[]',
  own_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (own_cost >= 0),
  reserve_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (reserve_cost >= 0),
  markup_type TEXT NOT NULL DEFAULT 'percent' CHECK (markup_type IN ('percent','fixed')),
  markup_value NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (markup_value >= 0),
  revision INTEGER NOT NULL DEFAULT 1,
  marketplace_service_id BIGINT REFERENCES services(id),
  publication_snapshot JSONB,
  published_revision INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE IF EXISTS author_tour_notifications ALTER COLUMN request_id DROP NOT NULL;
ALTER TABLE author_tour_projects ADD COLUMN IF NOT EXISTS launch_options JSONB NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS author_tour_requests (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES author_tour_projects(id) ON DELETE CASCADE,
  supplier_provider_id BIGINT NOT NULL REFERENCES providers(id),
  component_key TEXT NOT NULL,
  title TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  day_number INTEGER NOT NULL DEFAULT 1 CHECK (day_number > 0),
  period TEXT NOT NULL DEFAULT 'day' CHECK (period IN ('day','evening')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','quoted','declined')),
  selected BOOLEAN NOT NULL DEFAULT FALSE,
  net_price NUMERIC(18,2) CHECK (net_price >= 0),
  price_basis TEXT NOT NULL DEFAULT 'group' CHECK (price_basis IN ('group','person')),
  terms TEXT NOT NULL DEFAULT '',
  valid_until DATE,
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  brief_revision INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, component_key, supplier_provider_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS author_tour_selected_component
  ON author_tour_requests(project_id, component_key) WHERE selected;
CREATE INDEX IF NOT EXISTS author_tour_requests_supplier ON author_tour_requests(supplier_provider_id);
CREATE INDEX IF NOT EXISTS author_tour_projects_owner ON author_tour_projects(owner_provider_id);
ALTER TABLE author_tour_requests ADD COLUMN IF NOT EXISTS entered_by_owner BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN IF NOT EXISTS external_supplier_name TEXT;
ALTER TABLE author_tour_requests ADD COLUMN IF NOT EXISTS request_context JSONB,
 ADD COLUMN IF NOT EXISTS cost_included BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE author_tour_projects ADD COLUMN IF NOT EXISTS sourcing_context JSONB;

ALTER TABLE author_tour_projects ADD COLUMN IF NOT EXISTS draft_state JSONB;

CREATE TABLE IF NOT EXISTS author_tour_content_versions (
 id BIGSERIAL PRIMARY KEY,
 project_id UUID NOT NULL REFERENCES author_tour_projects(id) ON DELETE CASCADE,
 project_revision INTEGER NOT NULL,
 actor_provider_id BIGINT NOT NULL REFERENCES providers(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 kind TEXT NOT NULL DEFAULT 'saved',
 restored_from BIGINT REFERENCES author_tour_content_versions(id),
 restore_token UUID UNIQUE,
 content JSONB NOT NULL,
 fingerprint TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS author_tour_content_versions_project_idx ON author_tour_content_versions(project_id,id DESC);

CREATE TABLE IF NOT EXISTS author_tour_notifications (id BIGSERIAL PRIMARY KEY,recipient_provider_id BIGINT NOT NULL REFERENCES providers(id),project_id UUID NOT NULL REFERENCES author_tour_projects(id) ON DELETE CASCADE,request_id UUID REFERENCES author_tour_requests(id) ON DELETE CASCADE,kind TEXT NOT NULL,event_key TEXT NOT NULL UNIQUE,title TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),read_at TIMESTAMPTZ);
CREATE INDEX IF NOT EXISTS author_tour_notifications_recipient_idx ON author_tour_notifications(recipient_provider_id,id DESC);
-- Cabinet requests are unique per supplier. Manually entered offers are unique per external supplier name.
DO $$
DECLARE old_constraint TEXT;
BEGIN
 FOR old_constraint IN SELECT conname FROM pg_constraint WHERE conrelid='author_tour_requests'::regclass AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (project_id, component_key, supplier_provider_id)'
 LOOP EXECUTE format('ALTER TABLE author_tour_requests DROP CONSTRAINT %I',old_constraint); END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS author_tour_cabinet_request_identity ON author_tour_requests(project_id,component_key,supplier_provider_id) WHERE NOT entered_by_owner;
CREATE UNIQUE INDEX IF NOT EXISTS author_tour_manual_offer_identity ON author_tour_requests(project_id,component_key,supplier_provider_id,LOWER(TRIM(COALESCE(external_supplier_name,'')))) WHERE entered_by_owner;

ALTER TABLE author_tour_projects ADD COLUMN IF NOT EXISTS component_items JSONB NOT NULL DEFAULT '[]';
ALTER TABLE author_tour_projects ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2) CHECK(commission_pct>=0 AND commission_pct<100);
