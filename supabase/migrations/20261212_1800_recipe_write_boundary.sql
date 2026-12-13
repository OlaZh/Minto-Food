-- Audit #1. Approved: recipe saves go through the existing API; owners keep
-- notes, deletion, and private -> pending submission from the current UI.
-- Run preflight/20261212_recipe_write_boundary_preflight.sql and review the
-- live triggers/policies before applying. This migration changes no row data.
BEGIN;
SET LOCAL lock_timeout = '5s';

LOCK TABLE public.recipes, public.recipe_pending_updates IN SHARE ROW EXCLUSIVE MODE;

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.recipes'::regclass AND relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.recipe_pending_updates'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Recipe write boundary requires RLS on recipes and recipe_pending_updates';
  END IF;
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.recipes'::regclass
      AND attname IN ('id', 'user_id', 'notes', 'status', 'is_public', 'entry_type', 'deleted_at')
      AND attnum > 0 AND NOT attisdropped) <> 7 THEN
    RAISE EXCEPTION 'Recipe write boundary: required recipe columns are missing';
  END IF;
  IF to_regprocedure('public.is_admin_user()') IS NULL THEN
    RAISE EXCEPTION 'Recipe write boundary requires the existing is_admin_user function';
  END IF;
  -- Inspect raw client changes before existing timestamp/slug/classification
  -- triggers fill derived columns. Never silently change an unknown ordering.
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.recipes'::regclass
      AND NOT tgisinternal AND tgenabled <> 'D' AND (tgtype & 3) = 3
      AND (tgtype & (4 | 16)) <> 0 AND tgname < 'aaa_guard_recipe_client_write') THEN
    RAISE EXCEPTION 'Recipe write boundary: review the earlier BEFORE trigger before applying';
  END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.guard_recipe_client_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $guard$
DECLARE
  -- SECURITY DEFINER changes current_user to the function owner. The role GUC
  -- retains the calling PostgREST role, including inside other definer RPCs.
  -- SQL Editor/migrations normally have no SET ROLE, so use session_user then.
  caller_role text := coalesce(nullif(current_setting('role', true), 'none'), session_user::text);
  excluded_columns text[] := ARRAY['notes', 'status', 'is_public'];
BEGIN
  IF caller_role IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF caller_role = 'authenticated' AND EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin IS TRUE
  ) THEN
    RETURN NEW;
  END IF;

  IF caller_role IS DISTINCT FROM 'authenticated' OR TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Use the recipe save API to create or edit recipes' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL OR OLD.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the recipe owner may change notes or submit a recipe' USING ERRCODE = '42501';
  END IF;

  -- Generated values are computed after BEFORE triggers. PostgreSQL already
  -- prevents clients from assigning them. Compare all other writable columns.
  SELECT excluded_columns || coalesce(array_agg(attname::text), '{}'::text[])
    INTO excluded_columns
  FROM pg_attribute
  WHERE attrelid = TG_RELID AND attnum > 0 AND attgenerated <> '' AND NOT attisdropped;

  IF (to_jsonb(NEW) - excluded_columns) IS DISTINCT FROM (to_jsonb(OLD) - excluded_columns) THEN
    RAISE EXCEPTION 'Use the recipe save API to create or edit recipes' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.is_public IS DISTINCT FROM OLD.is_public THEN
    IF NOT (OLD.entry_type IS NOT DISTINCT FROM 'manual'
            AND OLD.is_public IS NOT TRUE AND OLD.deleted_at IS NULL
            AND NEW.is_public IS TRUE AND NEW.status IS NOT DISTINCT FROM 'pending') THEN
      RAISE EXCEPTION 'Direct recipe submission may only queue a private manual recipe for moderation'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION public.guard_recipe_client_write() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS aaa_guard_recipe_client_write ON public.recipes;
CREATE TRIGGER aaa_guard_recipe_client_write
  BEFORE INSERT OR UPDATE ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.guard_recipe_client_write();

-- Existing owner INSERT policy otherwise permits forged pending edits. Use
-- restrictive policies, so any older permissive policy cannot reopen writes.
-- Cascaded deletion with an owned recipe continues to work (FK actions bypass
-- RLS); a row trigger rejecting DELETE would incorrectly block that workflow.
DROP POLICY IF EXISTS recipe_pending_insert_admin_only ON public.recipe_pending_updates;
CREATE POLICY recipe_pending_insert_admin_only ON public.recipe_pending_updates
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (public.is_admin_user());
DROP POLICY IF EXISTS recipe_pending_update_admin_only ON public.recipe_pending_updates;
CREATE POLICY recipe_pending_update_admin_only ON public.recipe_pending_updates
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());
DROP POLICY IF EXISTS recipe_pending_delete_admin_only ON public.recipe_pending_updates;
CREATE POLICY recipe_pending_delete_admin_only ON public.recipe_pending_updates
  AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (public.is_admin_user());

NOTIFY pgrst, 'reload schema';
COMMIT;
