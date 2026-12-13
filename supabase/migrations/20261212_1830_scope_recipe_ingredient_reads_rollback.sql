-- Restores the previous read scope. Use on staging or with a replacement guard.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP POLICY IF EXISTS product_recipe_parent_read_guard ON public.product_recipe;
COMMIT;
