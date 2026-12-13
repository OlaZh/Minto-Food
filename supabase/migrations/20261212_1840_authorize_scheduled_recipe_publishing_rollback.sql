-- Staging rollback restores the scheduling body and allows only the service
-- role to call it. Reapplying the forward migration restores the admin button.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.publish_scheduled_recipes()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $publish$
DECLARE
  cnt integer;
BEGIN
  UPDATE public.recipes
  SET status = 'published'
  WHERE status = 'scheduled'
    AND publish_at IS NOT NULL
    AND publish_at <= now()
    AND deleted_at IS NULL;
  GET DIAGNOSTICS cnt = ROW_COUNT;
  RETURN cnt;
END;
$publish$;

REVOKE ALL ON FUNCTION public.publish_scheduled_recipes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_scheduled_recipes() TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
