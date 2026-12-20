-- An operator provisions the single destination. Only its owner may toggle it.
-- Never add a second login binding or follow a changed Telegram ID automatically.
CREATE TABLE IF NOT EXISTS tour_test_booking_telegram (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_provider_id bigint NOT NULL,
  bound_chat text NOT NULL CHECK (bound_chat ~ '^[1-9][0-9]+$'),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
