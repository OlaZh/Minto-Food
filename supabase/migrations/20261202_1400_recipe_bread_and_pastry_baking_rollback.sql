-- Відкат після повернення сайту та адмінки до списку з вісьмома способами.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
LOCK TABLE public.recipes IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $rollback$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.recipes
    WHERE cooking_methods @> ARRAY['bread_and_pastry_baking']::text[]
       OR cooking_method = 'bread_and_pastry_baking'
  ) THEN
    RAISE EXCEPTION 'Відкат зупинено для збереження рецептів із методом «Випікання»';
  END IF;
END
$rollback$;

ALTER TABLE public.recipes
  ADD CONSTRAINT recipes_cooking_methods_before_baking CHECK (public.valid_recipe_classification(
    cooking_methods, ARRAY['boiling','frying','baking','steaming','grilling','stewing','soaking','fresh']::text[]
  ));
ALTER TABLE public.recipes DROP CONSTRAINT recipes_cooking_methods_valid;
ALTER TABLE public.recipes RENAME CONSTRAINT recipes_cooking_methods_before_baking TO recipes_cooking_methods_valid;

CREATE OR REPLACE FUNCTION public.legacy_recipe_cooking_methods(code text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog
AS $convert$
  SELECT CASE WHEN code IN ('boiling','frying','baking','steaming','grilling','stewing','soaking','fresh')
    THEN ARRAY[code] ELSE '{}'::text[] END;
$convert$;

NOTIFY pgrst, 'reload schema';
COMMIT;
