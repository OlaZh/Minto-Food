-- Minto Food. Окремий спосіб «Випікання» для хліба, печива й коржів.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
LOCK TABLE public.recipes IN ACCESS EXCLUSIVE MODE NOWAIT;

ALTER TABLE public.recipes
  ADD CONSTRAINT recipes_cooking_methods_expanded CHECK (public.valid_recipe_classification(
    cooking_methods, ARRAY[
      'boiling','frying','baking','bread_and_pastry_baking','steaming','grilling','stewing','soaking','fresh'
    ]::text[]
  ));
ALTER TABLE public.recipes DROP CONSTRAINT recipes_cooking_methods_valid;
ALTER TABLE public.recipes RENAME CONSTRAINT recipes_cooking_methods_expanded TO recipes_cooking_methods_valid;

CREATE OR REPLACE FUNCTION public.legacy_recipe_cooking_methods(code text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog
AS $convert$
  SELECT CASE WHEN code IN (
    'boiling','frying','baking','bread_and_pastry_baking','steaming','grilling','stewing','soaking','fresh'
  ) THEN ARRAY[code] ELSE '{}'::text[] END;
$convert$;

NOTIFY pgrst, 'reload schema';
COMMIT;
