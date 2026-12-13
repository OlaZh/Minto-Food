-- Audit #3. Ingredient links follow the caller's access to the parent recipe.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $preflight$
BEGIN
  IF (SELECT count(*) FROM pg_class WHERE relrowsecurity
      AND oid IN ('public.recipes'::regclass, 'public.product_recipe'::regclass)) <> 2 THEN
    RAISE EXCEPTION 'Recipe ingredient access requires RLS on recipes and product_recipe';
  END IF;
END
$preflight$;

-- The parent lookup runs under the reader's RLS, including ownership and the
-- rules for private saved recipes. This also narrows legacy read policies.
DROP POLICY IF EXISTS product_recipe_parent_read_guard ON public.product_recipe;
CREATE POLICY product_recipe_parent_read_guard ON public.product_recipe
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.recipes AS r WHERE r.id = product_recipe.recipe_id));

COMMIT;
