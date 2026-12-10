CREATE UNIQUE INDEX IF NOT EXISTS author_sales_telegram_once ON author_tour_sales_events(booking_id,event) WHERE event='telegram_claimed';
