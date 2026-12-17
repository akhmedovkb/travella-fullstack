BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE OR REPLACE FUNCTION public.services_sync_expiration_trg()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.expiration_at IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.expiration_at IS DISTINCT FROM OLD.expiration_at) THEN
    IF jsonb_typeof(NEW.details) = 'object' OR NEW.details IS NULL THEN
      NEW.details := jsonb_set(coalesce(NEW.details, '{}'), '{expiration}',
        coalesce(to_jsonb(NEW.expiration_at), 'null'::jsonb), true);
    END IF;
  ELSIF TG_OP = 'INSERT' OR NEW.details->>'expiration' IS DISTINCT FROM OLD.details->>'expiration' THEN
    NEW.expiration_at := public.parse_iso_minute_utc(nullif(btrim(NEW.details->>'expiration'), ''));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_services_expiration_sync ON public.services;
CREATE TRIGGER trg_services_expiration_sync BEFORE INSERT OR UPDATE OF details, expiration_at
ON public.services FOR EACH ROW EXECUTE FUNCTION public.services_sync_expiration_trg();
CREATE INDEX IF NOT EXISTS services_due_archive_idx ON public.services(expiration_at)
WHERE deleted_at IS NULL AND expiration_at IS NOT NULL AND
(status IS NULL OR lower(status) IN ('published','approved','active'));
COMMIT;
