-- Protect the role used by the recipe and moderation access rules.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass
    AND attname = 'is_admin' AND atttypid = 'boolean'::regtype
    AND attgenerated = '' AND attnum > 0 AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Profile admin guard requires public.profiles.is_admin (boolean)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass
    AND NOT tgisinternal AND tgenabled <> 'D' AND (tgtype & 3) = 3
    AND (tgtype & (4 | 16)) <> 0 AND tgname > 'zz_guard_profile_admin_write') THEN
    RAISE EXCEPTION 'Profile admin guard requires review of a later BEFORE trigger';
  END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.guard_profile_admin_write()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $guard$
DECLARE
  -- The role GUC retains the calling API role inside SECURITY DEFINER.
  caller_role text := coalesce(nullif(current_setting('role', true), 'none'), session_user::text);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_admin IS NOT TRUE THEN RETURN NEW; END IF;
  ELSIF NEW.is_admin IS NOT DISTINCT FROM OLD.is_admin THEN
    RETURN NEW;
  END IF;

  IF caller_role IN ('service_role', 'postgres', 'supabase_admin') OR (
    caller_role = 'authenticated' AND EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin IS TRUE
    )
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Changing the profile admin role requires administrator privileges' USING ERRCODE = '42501';
END
$guard$;

REVOKE ALL ON FUNCTION public.guard_profile_admin_write() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS zz_guard_profile_admin_write ON public.profiles;
CREATE TRIGGER zz_guard_profile_admin_write
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_admin_write();
COMMIT;

SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass
  AND tgname = 'zz_guard_profile_admin_write' AND tgenabled = 'O' AND tgtype = 23
  AND tgfoid = to_regprocedure('public.guard_profile_admin_write()')) AS profile_admin_guard_enabled,
  (SELECT count(*)::int FROM public.profiles WHERE is_admin IS TRUE) AS admin_count;
