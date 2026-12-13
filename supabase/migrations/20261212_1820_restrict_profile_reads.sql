-- Audit #2, part 2. Apply after the site uses the read functions from part 1.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.profiles'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Profile access migration requires RLS on public.profiles';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.is_admin_user()') AND prosecdef) THEN
    RAISE EXCEPTION 'Profile access migration requires the existing SECURITY DEFINER admin check';
  END IF;
  IF to_regprocedure('public.get_public_recipe_author_name(integer)') IS NULL
     OR to_regprocedure('public.is_display_name_available(text)') IS NULL THEN
    RAISE EXCEPTION 'Install the public author and nickname functions first';
  END IF;
  -- The historical profile policies queried profiles inside its own RLS. If a
  -- live copy still does that, its definition needs review before this change.
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
    AND (qual ~* '\m(from|join)\s+(public\.)?profiles\M'
      OR with_check ~* '\m(from|join)\s+(public\.)?profiles\M')) THEN
    RAISE EXCEPTION 'Profile access migration requires review of a self-referencing policy';
  END IF;
END
$preflight$;

-- Restrictive policies also narrow any old permissive policies left in the
-- live database. Full rows are for the owner and administrators.
DROP POLICY IF EXISTS profiles_guest_read_guard ON public.profiles;
CREATE POLICY profiles_guest_read_guard ON public.profiles AS RESTRICTIVE FOR SELECT TO anon
  USING (false);

DROP POLICY IF EXISTS profiles_owner_admin_read ON public.profiles;
CREATE POLICY profiles_owner_admin_read ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.is_admin_user()));

DROP POLICY IF EXISTS profiles_owner_admin_read_guard ON public.profiles;
CREATE POLICY profiles_owner_admin_read_guard ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.is_admin_user()));

COMMIT;
