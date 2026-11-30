CREATE TABLE IF NOT EXISTS author_tour_departures (
 id UUID PRIMARY KEY, project_id UUID NOT NULL REFERENCES author_tour_projects(id),
 owner_provider_id BIGINT NOT NULL REFERENCES providers(id), start_date DATE NOT NULL,
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 500),
 snapshot JSONB NOT NULL, currency TEXT NOT NULL, unit_price NUMERIC(18,2) NOT NULL CHECK(unit_price>0),
 uzs_rate NUMERIC(18,6) NOT NULL CHECK(uzs_rate>0), unit_uzs NUMERIC(18,2) NOT NULL CHECK(unit_uzs>0),
 sales_until DATE NOT NULL, terms TEXT NOT NULL, bank_details TEXT NOT NULL DEFAULT '',
 active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS author_tour_sales_bookings (
 id UUID PRIMARY KEY, departure_id UUID NOT NULL REFERENCES author_tour_departures(id),
 agent_id BIGINT NOT NULL REFERENCES providers(id), owner_provider_id BIGINT NOT NULL REFERENCES providers(id),
 request_key UUID NOT NULL, pax INTEGER NOT NULL CHECK(pax BETWEEN 1 AND 500), travelers JSONB NOT NULL,
 contact TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', snapshot JSONB NOT NULL,
 total_uzs NUMERIC(18,2) NOT NULL CHECK(total_uzs>0),
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','awaiting_payment','payment_review','paid','cancelled','expired','refund_requested','refunded','payment_cancelled')),
 hold_until TIMESTAMPTZ NOT NULL, supplier_reference TEXT, payment_reference TEXT,
 paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(agent_id,request_key)
);
CREATE INDEX IF NOT EXISTS author_sales_departure_idx ON author_tour_sales_bookings(departure_id,status,hold_until);
CREATE TABLE IF NOT EXISTS author_tour_sales_events (
 id BIGSERIAL PRIMARY KEY, booking_id UUID NOT NULL REFERENCES author_tour_sales_bookings(id),
 actor_id BIGINT, event TEXT NOT NULL, details JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE topup_orders ADD COLUMN IF NOT EXISTS author_tour_booking_id UUID,
 ADD COLUMN IF NOT EXISTS actor_role TEXT, ADD COLUMN IF NOT EXISTS actor_id BIGINT,
 ADD COLUMN IF NOT EXISTS pay_url TEXT, ADD COLUMN IF NOT EXISTS redirect_url TEXT,
 ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS meta JSONB;
ALTER TABLE topup_orders ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE author_tour_requests ADD COLUMN IF NOT EXISTS entered_by_owner BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN IF NOT EXISTS external_supplier_name TEXT;
