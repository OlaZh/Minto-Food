-- Audit #2–4. Read-only verification of the deployed policies and grants.
BEGIN TRANSACTION READ ONLY;
SELECT
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.profiles'::regclass) AS profiles_rls,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.product_recipe'::regclass) AS ingredient_links_rls,
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
    AND policyname = 'profiles_guest_read_guard' AND cmd = 'SELECT' AND permissive = 'RESTRICTIVE'
    AND roles = ARRAY['anon']::name[]) AS guest_profile_read_guard,
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
    AND policyname = 'profiles_owner_admin_read_guard' AND cmd = 'SELECT' AND permissive = 'RESTRICTIVE'
    AND roles = ARRAY['authenticated']::name[]) AS signed_in_profile_read_guard,
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'product_recipe'
    AND policyname = 'product_recipe_parent_read_guard' AND cmd = 'SELECT' AND permissive = 'RESTRICTIVE'
    AND roles = ARRAY['anon', 'authenticated']::name[]) AS ingredient_parent_read_guard,
  has_function_privilege('anon', to_regprocedure('public.get_public_recipe_author_name(integer)'), 'EXECUTE')
    AS guest_can_read_recipe_author,
  NOT has_function_privilege('anon', to_regprocedure('public.is_display_name_available(text)'), 'EXECUTE')
    AND has_function_privilege('authenticated', to_regprocedure('public.is_display_name_available(text)'), 'EXECUTE')
    AS nickname_check_requires_sign_in,
  NOT has_function_privilege('anon', to_regprocedure('public.publish_scheduled_recipes()'), 'EXECUTE')
    AND has_function_privilege('authenticated', to_regprocedure('public.publish_scheduled_recipes()'), 'EXECUTE')
    AND has_function_privilege('service_role', to_regprocedure('public.publish_scheduled_recipes()'), 'EXECUTE')
    AS publishing_function_grants;
COMMIT;
