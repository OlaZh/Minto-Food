-- Enforce bans and active freezes for public recipe submissions and edits.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.profiles, public.recipes IN SHARE ROW EXCLUSIVE MODE;

DO $preflight$
BEGIN
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass
    AND attnum > 0 AND NOT attisdropped AND attgenerated = ''
    AND ((attname = 'is_banned' AND atttypid = 'boolean'::regtype)
      OR (attname = 'freeze_until' AND atttypid = 'timestamptz'::regtype))) <> 2 THEN
    RAISE EXCEPTION 'Publication restrictions require profiles.is_banned and profiles.freeze_until';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass
    AND tgname = 'zz_guard_profile_admin_write' AND tgenabled = 'O')
    OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.recipes'::regclass
    AND tgname = 'aaa_guard_recipe_client_write' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'Apply the profile admin and recipe write guards first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc
    WHERE oid = to_regprocedure('public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)')
      AND prosrc ~* '\mis_public\s*=') THEN
    RAISE EXCEPTION 'Review stage_recipe_update before installing the recipe publication guard';
  END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.guard_profile_publication_restrictions()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $guard$
DECLARE
  caller_role text := coalesce(nullif(current_setting('role', true), 'none'), session_user::text);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_banned IS NOT TRUE AND NEW.freeze_until IS NULL THEN RETURN NEW; END IF;
  ELSIF NEW.is_banned IS NOT DISTINCT FROM OLD.is_banned
    AND NEW.freeze_until IS NOT DISTINCT FROM OLD.freeze_until THEN
    RETURN NEW;
  END IF;

  IF caller_role IN ('service_role', 'postgres', 'supabase_admin') OR (
    caller_role = 'authenticated' AND public.is_admin_user()
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Changing publication restrictions requires administrator privileges' USING ERRCODE = '42501';
END
$guard$;

CREATE OR REPLACE FUNCTION public.guard_recipe_publication_restrictions()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $guard$
DECLARE
  caller_role text := coalesce(nullif(current_setting('role', true), 'none'), session_user::text);
  banned boolean;
  frozen_until timestamptz;
BEGIN
  IF caller_role IN ('postgres', 'supabase_admin') OR (
    caller_role = 'authenticated' AND public.is_admin_user()
  ) THEN
    RETURN NEW;
  END IF;

  -- Keep the moderation decision stable until this recipe write commits.
  SELECT p.is_banned, p.freeze_until INTO banned, frozen_until
  FROM public.profiles AS p WHERE p.id = NEW.user_id FOR SHARE;

  IF banned IS TRUE OR frozen_until > clock_timestamp() THEN
    RAISE SQLSTATE 'PT403' USING MESSAGE = 'recipe_publication_restricted';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION public.guard_profile_publication_restrictions(), public.guard_recipe_publication_restrictions()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_profile_publication_restrictions ON public.profiles;
CREATE TRIGGER guard_profile_publication_restrictions
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_publication_restrictions();

-- Owner submission, API edits, and stage_recipe_update all write is_public.
-- The scheduled publisher updates status, and notes updates target notes.
DROP TRIGGER IF EXISTS guard_recipe_publication_restrictions ON public.recipes;
CREATE TRIGGER guard_recipe_publication_restrictions
  BEFORE INSERT OR UPDATE OF is_public ON public.recipes
  FOR EACH ROW WHEN (NEW.is_public IS TRUE AND NEW.user_id IS NOT NULL)
  EXECUTE FUNCTION public.guard_recipe_publication_restrictions();
COMMIT;

SELECT
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass
    AND tgname = 'guard_profile_publication_restrictions' AND tgenabled = 'O'
    AND tgfoid = to_regprocedure('public.guard_profile_publication_restrictions()')) AS profile_restrictions_guard_enabled,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.recipes'::regclass
    AND tgname = 'guard_recipe_publication_restrictions' AND tgenabled = 'O'
    AND tgfoid = to_regprocedure('public.guard_recipe_publication_restrictions()')) AS recipe_publication_guard_enabled;
