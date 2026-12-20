CREATE TABLE IF NOT EXISTS author_tour_interest (
 id UUID PRIMARY KEY,
 departure_id UUID NOT NULL REFERENCES author_tour_departures(id),
 buyer_kind TEXT NOT NULL CHECK(buyer_kind IN ('provider','client')),
 buyer_id BIGINT NOT NULL,
 pax INT NOT NULL CHECK(pax>0 AND pax<=500),
 contact TEXT NOT NULL, note TEXT NOT NULL,
 flight BOOLEAN NOT NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','contacted','closed','withdrawn')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tour_interest_once ON author_tour_interest(departure_id,buyer_kind,buyer_id) WHERE status IN ('new','contacted');
CREATE UNIQUE INDEX IF NOT EXISTS tour_interest_listing ON author_tour_departures(project_id) WHERE active AND snapshot->>'mode'='interest';
ALTER TABLE author_tour_notifications ALTER COLUMN request_id DROP NOT NULL;
ALTER TABLE author_tour_departures ALTER COLUMN uzs_rate DROP NOT NULL, ALTER COLUMN unit_uzs DROP NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='tour_sale_currency_required' AND conrelid='author_tour_departures'::regclass) THEN
 ALTER TABLE author_tour_departures ADD CONSTRAINT tour_sale_currency_required CHECK (
 CASE WHEN snapshot->>'mode'='interest' THEN uzs_rate IS NULL AND unit_uzs IS NULL ELSE uzs_rate IS NOT NULL AND unit_uzs IS NOT NULL END);
 END IF;
END $$;
