-- DONA'S TIKKA customer/staff MVP: new objects only, orders are not financial sales.
CREATE TABLE IF NOT EXISTS donas_mobile_settings (
  id SMALLINT PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 1,
  accepting_orders BOOLEAN NOT NULL DEFAULT false,
  city TEXT NOT NULL DEFAULT 'Ташкент', pickup_address TEXT NOT NULL DEFAULT '',
  pickup_phone TEXT NOT NULL DEFAULT '', hours JSONB NOT NULL DEFAULT '[]',
  prep_minutes INTEGER NOT NULL DEFAULT 20 CHECK(prep_minutes BETWEEN 5 AND 180),
  public_note TEXT NOT NULL DEFAULT 'Готовимся к открытию. Скоро здесь появится меню.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO donas_mobile_settings(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS donas_mobile_products (
  id BIGSERIAL PRIMARY KEY, product_key TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'Tikka',
  portion TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', allergens TEXT NOT NULL DEFAULT '',
  base_price INTEGER NOT NULL CHECK(base_price BETWEEN 0 AND 10000000), options JSONB NOT NULL DEFAULT '[]',
  is_published BOOLEAN NOT NULL DEFAULT false, is_available BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0, internal_note TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(NOT is_published OR base_price>0)
);
CREATE TABLE IF NOT EXISTS donas_mobile_guests (
  id BIGSERIAL PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS donas_mobile_orders (
  id UUID PRIMARY KEY, order_number BIGSERIAL UNIQUE NOT NULL, guest_id BIGINT NOT NULL REFERENCES donas_mobile_guests(id),
  request_id UUID NOT NULL, request_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN('new','accepted','preparing','ready','completed','cancelled')),
  revision INTEGER NOT NULL DEFAULT 1, customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL,
  kitchen_note TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL CHECK(total>0 AND total<=10000000),
  pickup_address TEXT NOT NULL, pickup_phone TEXT NOT NULL, prep_minutes INTEGER NOT NULL,
  estimated_pickup_at TIMESTAMPTZ, public_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(guest_id,request_id)
);
CREATE INDEX IF NOT EXISTS donas_mobile_order_guest ON donas_mobile_orders(guest_id,order_number DESC);
CREATE INDEX IF NOT EXISTS donas_mobile_order_queue ON donas_mobile_orders(status,order_number DESC);
CREATE TABLE IF NOT EXISTS donas_mobile_order_items (
  order_id UUID NOT NULL REFERENCES donas_mobile_orders(id), line_no INTEGER NOT NULL,
  product_id BIGINT NOT NULL REFERENCES donas_mobile_products(id), product_revision INTEGER NOT NULL,
  title TEXT NOT NULL, selected_options JSONB NOT NULL, quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
  unit_price INTEGER NOT NULL CHECK(unit_price>0), line_total INTEGER NOT NULL CHECK(line_total=quantity*unit_price),
  PRIMARY KEY(order_id,line_no)
);
CREATE TABLE IF NOT EXISTS donas_mobile_order_events (
  id BIGSERIAL PRIMARY KEY, order_id UUID NOT NULL REFERENCES donas_mobile_orders(id),
  from_status TEXT, to_status TEXT NOT NULL, actor_kind TEXT NOT NULL, actor_id TEXT NOT NULL,
  public_reason TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS donas_mobile_staff (
  provider_id BIGINT PRIMARY KEY REFERENCES providers(id), role TEXT NOT NULL CHECK(role IN('manager','kitchen')),
  enabled BOOLEAN NOT NULL DEFAULT true, assigned_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS donas_mobile_staff_events (
  id BIGSERIAL PRIMARY KEY, provider_id BIGINT NOT NULL REFERENCES providers(id),
  previous_role TEXT, assigned_role TEXT NOT NULL, enabled BOOLEAN NOT NULL,
  actor_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS donas_mobile_rate_limits (
  bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL DEFAULT 1, expires_at TIMESTAMPTZ NOT NULL
);
CREATE OR REPLACE FUNCTION donas_mobile_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Mobile order snapshots are immutable'; END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS donas_mobile_items_immutable ON donas_mobile_order_items;
CREATE TRIGGER donas_mobile_items_immutable BEFORE UPDATE OR DELETE ON donas_mobile_order_items
FOR EACH ROW EXECUTE FUNCTION donas_mobile_immutable();
DROP TRIGGER IF EXISTS donas_mobile_staff_events_immutable ON donas_mobile_staff_events;
CREATE TRIGGER donas_mobile_staff_events_immutable BEFORE UPDATE OR DELETE ON donas_mobile_staff_events
FOR EACH ROW EXECUTE FUNCTION donas_mobile_immutable();
DROP TRIGGER IF EXISTS donas_mobile_events_immutable ON donas_mobile_order_events;
CREATE TRIGGER donas_mobile_events_immutable BEFORE UPDATE OR DELETE ON donas_mobile_order_events
FOR EACH ROW EXECUTE FUNCTION donas_mobile_immutable();
