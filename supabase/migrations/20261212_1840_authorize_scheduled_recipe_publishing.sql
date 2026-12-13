-- Audit #4. Authorize the existing scheduled publication operation in the DB.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $preflight$
DECLARE
  body_digest text;
BEGIN
  SELECT md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
    '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n')) INTO body_digest
  FROM pg_proc WHERE oid = to_regprocedure('public.publish_scheduled_recipes()') AND prosecdef;
  IF body_digest IS NULL OR body_digest NOT IN (
    'd096e287bde1697dde3469343dd9f6c9', -- original admin_recipe_pipeline.sql
    '66989ca75df0dfe6d0582da5bec984a9', -- guarded definition below
    '45515b2627476e5eab4d3e5f86691f48'  -- service-only rollback
  ) THEN
    RAISE EXCEPTION 'Scheduled publishing migration requires review of the live function definition';
  END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.publish_scheduled_recipes()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $publish$
DECLARE
  caller_role text := coalesce(nullif(current_setting('role', true), 'none'), session_user::text);
  published_count integer;
BEGIN
  IF NOT (caller_role IN ('service_role', 'postgres', 'supabase_admin') OR (
    caller_role = 'authenticated' AND EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin IS TRUE
    )
  )) THEN
    RAISE EXCEPTION 'Scheduled publishing requires administrator privileges' USING ERRCODE = '42501';
  END IF;

  UPDATE public.recipes
  SET status = 'published'
  WHERE status = 'scheduled'
    AND publish_at IS NOT NULL
    AND publish_at <= now()
    AND deleted_at IS NULL;
  GET DIAGNOSTICS published_count = ROW_COUNT;
  RETURN published_count;
END;
$publish$;

REVOKE ALL ON FUNCTION public.publish_scheduled_recipes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_scheduled_recipes() TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
