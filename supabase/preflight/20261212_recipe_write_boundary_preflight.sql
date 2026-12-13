-- Audit #1–4: schema and security metadata only.
-- Review all result grids before applying the matching migration.
-- Confirm that only trusted writes can change the administrative role in
-- profiles. The access policies and the recipe trigger rely on this role.
BEGIN TRANSACTION READ ONLY;

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('recipes', 'recipe_pending_updates', 'profiles', 'product_recipe')
ORDER BY tablename, cmd, policyname;

SELECT table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND table_name IN ('recipes', 'recipe_pending_updates', 'profiles', 'product_recipe')
ORDER BY table_name, grantee, privilege_type;

SELECT table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name IN ('recipes', 'recipe_pending_updates', 'profiles', 'product_recipe')
ORDER BY table_name, column_name, grantee, privilege_type;

SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('recipes', 'recipe_pending_updates', 'profiles', 'product_recipe')
ORDER BY table_name, ordinal_position;

SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('recipes', 'recipe_pending_updates', 'profiles', 'product_recipe');

SELECT t.tgrelid::regclass AS target, t.tgname, t.tgenabled,
       pg_get_triggerdef(t.oid) AS trigger_definition,
       pg_get_functiondef(t.tgfoid) AS function_definition
FROM pg_trigger t
WHERE t.tgrelid IN (to_regclass('public.recipes'), to_regclass('public.recipe_pending_updates'),
                    to_regclass('public.profiles'), to_regclass('public.product_recipe'))
  AND NOT t.tgisinternal
ORDER BY target, t.tgname;

SELECT p.oid::regprocedure AS function_name, p.prosecdef, p.proconfig,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN
  ('is_admin_user', 'stage_recipe_update', 'apply_pending_update', 'discard_pending_update',
   'save_saved_recipe', 'publish_scheduled_recipes', 'guard_recipe_client_write', 'guard_profile_admin_write')
ORDER BY function_name;

COMMIT;
