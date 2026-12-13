-- Restores the previous read scope. Use on staging or with a replacement for
-- the profile read guards already in place.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP POLICY IF EXISTS profiles_guest_read_guard ON public.profiles;
DROP POLICY IF EXISTS profiles_owner_admin_read ON public.profiles;
DROP POLICY IF EXISTS profiles_owner_admin_read_guard ON public.profiles;
COMMIT;
