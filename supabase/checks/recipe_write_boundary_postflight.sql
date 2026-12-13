-- Read-only metadata verification; all result booleans must be true.
BEGIN TRANSACTION READ ONLY;
SELECT
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass
    AND tgname = 'zz_guard_profile_admin_write' AND tgenabled = 'O' AND tgtype = 23
    AND tgfoid = to_regprocedure('public.guard_profile_admin_write()')) AS profile_admin_guard_enabled,
  EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.recipes'::regclass AND relrowsecurity) AS recipes_rls,
  EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.recipe_pending_updates'::regclass AND relrowsecurity) AS pending_rls,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.recipes'::regclass
    AND tgname = 'aaa_guard_recipe_client_write' AND tgenabled = 'O' AND tgtype = 23
    AND tgfoid = to_regprocedure('public.guard_recipe_client_write()')) AS recipe_guard_enabled,
  NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.recipes'::regclass
    AND NOT tgisinternal AND tgenabled <> 'D' AND (tgtype & 3) = 3
    AND (tgtype & (4 | 16)) <> 0 AND tgname < 'aaa_guard_recipe_client_write') AS guard_runs_first,
  EXISTS (SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_recipe_client_write()')
    AND prosecdef AND proconfig @> ARRAY['search_path=pg_catalog']) AS guard_hardened,
  (SELECT count(*) = 3 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'recipe_pending_updates'
    AND policyname IN ('recipe_pending_insert_admin_only', 'recipe_pending_update_admin_only', 'recipe_pending_delete_admin_only')
    AND permissive = 'RESTRICTIVE' AND roles = ARRAY['anon', 'authenticated']::name[]) AS pending_write_guards;
COMMIT;
