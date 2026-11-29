-- Minto Food. Перевірка результату одразу після 2/2, перед оновленням інтерфейсів.
BEGIN TRANSACTION READ ONLY;

SELECT (SELECT count(*) FROM public.product_recipe) AS ingredient_links,
       (SELECT count(*) FROM public.recipe_pending_updates) AS staged_edits;

SELECT
  (SELECT count(*) FROM public.recipe_classification_20261129_backup) AS recipes_before,
  count(*) AS recipes_after,
  count(*) FILTER (WHERE meal_types IS NULL OR dish_types IS NULL) AS unfilled_rows,
  count(*) FILTER (WHERE cardinality(meal_types) > 1) AS multiple_meal_types,
  count(*) FILTER (WHERE cardinality(dish_types) > 1) AS multiple_dish_types
FROM public.recipes;

SELECT count(*) AS classification_mismatches
FROM public.recipes AS r
FULL JOIN public.recipe_classification_20261129_backup AS b ON b.recipe_id = r.id
WHERE r.id IS NULL OR b.recipe_id IS NULL
   OR r.category::text IS DISTINCT FROM b.legacy_category
   OR r.type::text IS DISTINCT FROM b.legacy_type
   OR r.meal_types IS DISTINCT FROM b.meal_types_after
   OR r.dish_types IS DISTINCT FROM b.dish_types_after;

SELECT t.id, t.code, t.name_ua, t.is_active, count(b.recipe_id) AS migrated_links,
       count(rt.recipe_id) AS present_migrated_links
FROM public.tags AS t
LEFT JOIN public.recipe_classification_20261129_backup AS b ON b.added_tag_id = t.id
LEFT JOIN public.recipe_tags AS rt ON rt.recipe_id = b.recipe_id AND rt.tag_id = b.added_tag_id
WHERE t.code IN ('quick', 'no_power')
GROUP BY t.id, t.code, t.name_ua, t.is_active
ORDER BY t.code;

-- Приклад фільтра. Перетин із масивом означає OR, умови WHERE разом — AND.
SELECT id, name_ua, meal_types, dish_types
FROM public.recipes
WHERE is_public IS TRUE AND status = 'published' AND deleted_at IS NULL
  AND meal_types && ARRAY['breakfast', 'snack']::text[]
  AND dish_types && ARRAY['egg_dishes', 'casserole']::text[]
ORDER BY id;

SELECT id, name_ua, meal_types, dish_types
FROM public.recipes
WHERE name_ua = 'Чай з медом' AND is_public IS TRUE AND status = 'published' AND deleted_at IS NULL;

-- Звірити кількість видимих зв’язків під роллю anon зі зв’язками опублікованих рецептів.
SELECT count(*) AS expected_public_tag_links
FROM public.recipe_tags AS rt
JOIN public.recipes AS r ON r.id = rt.recipe_id
WHERE r.is_public IS TRUE AND r.status = 'published' AND r.deleted_at IS NULL;

SET LOCAL ROLE anon;

SELECT count(*) AS visible_public_tag_links
FROM public.recipe_tags AS rt
JOIN public.recipes AS r ON r.id = rt.recipe_id
WHERE r.is_public IS TRUE AND r.status = 'published' AND r.deleted_at IS NULL;

SELECT count(*) AS non_public_tag_links_as_anon
FROM public.recipe_tags AS rt
WHERE NOT EXISTS (
  SELECT 1 FROM public.recipes AS r
  WHERE r.id = rt.recipe_id AND r.is_public IS TRUE AND r.status = 'published' AND r.deleted_at IS NULL
);

COMMIT;
