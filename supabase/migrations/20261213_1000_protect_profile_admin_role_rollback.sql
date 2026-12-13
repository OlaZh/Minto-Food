-- Restores the previous role write permissions. Use in an isolated test DB
-- or with a reviewed replacement guard in effect.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS zz_guard_profile_admin_write ON public.profiles;
DROP FUNCTION IF EXISTS public.guard_profile_admin_write();
COMMIT;
