ALTER TABLE author_tour_sales_bookings ADD COLUMN IF NOT EXISTS paid_uzs numeric(18,2) NOT NULL DEFAULT 0;
UPDATE author_tour_sales_bookings SET paid_uzs=total_uzs WHERE status IN ('paid','refund_requested') AND paid_uzs=0;
ALTER TABLE author_tour_departures ADD COLUMN IF NOT EXISTS guaranteed_at timestamptz;
-- DB-provisioned private rehearsals only. Public sale creation never sets these columns.
ALTER TABLE author_tour_departures ADD COLUMN IF NOT EXISTS rehearsal_buyers text[];
ALTER TABLE author_tour_departures ADD COLUMN IF NOT EXISTS rehearsal_until timestamptz;
CREATE INDEX IF NOT EXISTS tour_open_dates ON author_tour_departures(project_id,start_date,sales_until) WHERE active;
CREATE UNIQUE INDEX IF NOT EXISTS tour_notice_once ON author_tour_sales_events(booking_id,event) WHERE event LIKE 'notice:%';
