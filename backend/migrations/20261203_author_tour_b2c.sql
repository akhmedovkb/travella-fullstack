ALTER TABLE author_tour_sales_bookings ALTER COLUMN agent_id DROP NOT NULL;
ALTER TABLE author_tour_sales_bookings ADD COLUMN IF NOT EXISTS buyer_client_id BIGINT REFERENCES clients(id);
CREATE UNIQUE INDEX IF NOT EXISTS author_sales_client_request_idx ON author_tour_sales_bookings(buyer_client_id,request_key);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='author_sales_one_buyer') THEN
 ALTER TABLE author_tour_sales_bookings ADD CONSTRAINT author_sales_one_buyer CHECK ((agent_id IS NULL) <> (buyer_client_id IS NULL));
 END IF;
END $$;
