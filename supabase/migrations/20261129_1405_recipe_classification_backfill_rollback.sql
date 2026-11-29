-- Minto Food. Відкат 2/2 для staging до початку користування новим інтерфейсом.
-- Потрібні резервна копія й підтвердження. Після запуску редагування нових
-- полів відкотіть застосунки до сумісної версії, зберігаючи класифікацію.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.recipes, public.tags, public.recipe_tags,
  public.recipe_classification_20261129_backup IN SHARE ROW EXCLUSIVE MODE;

DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.recipes AS r
    FULL JOIN public.recipe_classification_20261129_backup AS b ON b.recipe_id = r.id
    WHERE r.id IS NULL OR b.recipe_id IS NULL
       OR r.category::text IS DISTINCT FROM b.legacy_category
       OR r.type::text IS DISTINCT FROM b.legacy_type
       OR r.meal_types IS DISTINCT FROM b.meal_types_after
       OR r.dish_types IS DISTINCT FROM b.dish_types_after
  ) THEN
    RAISE EXCEPTION 'Recipe set or classification changed after migration. Preserve new data.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.recipe_classification_20261129_backup AS b
    LEFT JOIN public.tags AS t ON t.id = b.added_tag_id
    WHERE b.added_tag_id IS NOT NULL
      AND (
        t.code IS DISTINCT FROM CASE b.legacy_category
          WHEN 'fast' THEN 'quick' WHEN 'no_power' THEN 'no_power' END
        OR (SELECT count(*) FROM public.recipe_tags AS rt
            WHERE rt.recipe_id = b.recipe_id AND rt.tag_id = b.added_tag_id) <> 1
      )
  ) THEN
    RAISE EXCEPTION 'Added tag links changed after migration. Preserve current links.';
  END IF;
END
$guard$;

DROP POLICY recipe_tags_select_visible_recipes ON public.recipe_tags;
DROP TRIGGER attach_legacy_recipe_tag ON public.recipes;
DROP TRIGGER sync_legacy_recipe_classification ON public.recipes;
DROP FUNCTION public.attach_legacy_recipe_tag();
DROP FUNCTION public.sync_legacy_recipe_classification();
DROP FUNCTION public.recipe_classification_from_legacy(text, text);

ALTER TABLE public.recipes
  ALTER COLUMN meal_types DROP NOT NULL,
  ALTER COLUMN meal_types DROP DEFAULT,
  ALTER COLUMN dish_types DROP NOT NULL,
  ALTER COLUMN dish_types DROP DEFAULT;

UPDATE public.recipes AS r
SET meal_types = b.meal_types_before, dish_types = b.dish_types_before
FROM public.recipe_classification_20261129_backup AS b
WHERE r.id = b.recipe_id
  AND (r.meal_types IS DISTINCT FROM b.meal_types_before
    OR r.dish_types IS DISTINCT FROM b.dish_types_before);

DELETE FROM public.recipe_tags AS rt
USING public.recipe_classification_20261129_backup AS b
WHERE rt.recipe_id = b.recipe_id AND rt.tag_id = b.added_tag_id;

DROP INDEX public.recipes_meal_types_gin_idx, public.recipes_dish_types_gin_idx;
DROP TABLE public.recipe_classification_20261129_backup;
NOTIFY pgrst, 'reload schema';
COMMIT;
