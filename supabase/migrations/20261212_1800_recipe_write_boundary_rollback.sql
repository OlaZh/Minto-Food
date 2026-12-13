-- Exact schema rollback; no recipe/content data is changed.
-- WARNING: this restores the previous direct-write moderation vulnerability.
-- Use on an isolated staging DB, or only with another reviewed protection in
-- place. Do not execute as an unattended production rollback.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.recipes, public.recipe_pending_updates IN SHARE ROW EXCLUSIVE MODE;
DROP TRIGGER IF EXISTS aaa_guard_recipe_client_write ON public.recipes;
DROP FUNCTION IF EXISTS public.guard_recipe_client_write();
DROP POLICY IF EXISTS recipe_pending_insert_admin_only ON public.recipe_pending_updates;
DROP POLICY IF EXISTS recipe_pending_update_admin_only ON public.recipe_pending_updates;
DROP POLICY IF EXISTS recipe_pending_delete_admin_only ON public.recipe_pending_updates;
NOTIFY pgrst, 'reload schema';
COMMIT;
