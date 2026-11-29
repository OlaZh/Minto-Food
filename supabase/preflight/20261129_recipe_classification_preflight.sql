-- Minto Food. Перевірка схеми та наявних даних перед застосуванням міграції.
-- Файл виконує лише SELECT у транзакції READ ONLY.
BEGIN TRANSACTION READ ONLY;

SELECT (SELECT count(*) FROM public.product_recipe) AS ingredient_links,
       (SELECT count(*) FROM public.recipe_pending_updates) AS staged_edits;

SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'recipes' AND column_name IN (
      'id', 'user_id', 'category', 'type', 'cuisine', 'cooking_method',
      'meal_types', 'dish_types', 'status', 'is_public', 'deleted_at', 'entry_type'
    ))
    OR table_name IN ('tags', 'recipe_tags', 'product_recipe', 'recipe_pending_updates')
  )
ORDER BY table_name, ordinal_position;

-- CHECK, FK, ключі й посилання на рецепти або довідники з інших таблиць.
WITH relations AS (
  SELECT oid FROM pg_class
  WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('recipes', 'tags', 'recipe_tags', 'product_recipe', 'recipe_pending_updates')
)
SELECT conrelid::regclass AS relation, conname, contype, convalidated,
       pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN (SELECT oid FROM relations)
   OR confrelid IN (SELECT oid FROM relations)
ORDER BY relation, conname;

SELECT a.attname AS column_name, t.typname AS enum_name, e.enumlabel
FROM pg_attribute AS a
JOIN pg_type AS column_type ON column_type.oid = a.atttypid
JOIN pg_type AS t ON t.oid = COALESCE(NULLIF(column_type.typbasetype, 0), column_type.oid)
JOIN pg_enum AS e ON e.enumtypid = t.oid
WHERE a.attrelid = 'public.recipes'::regclass
  AND a.attname IN ('category', 'type', 'cooking_method', 'status')
ORDER BY column_name, e.enumsortorder;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('recipes', 'tags', 'recipe_tags', 'product_recipe', 'recipe_pending_updates')
ORDER BY tablename, policyname;

SELECT c.oid::regclass AS relation, c.relrowsecurity, c.relforcerowsecurity
FROM pg_class AS c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relname IN ('recipes', 'tags', 'recipe_tags', 'product_recipe', 'recipe_pending_updates')
ORDER BY relation;

SELECT table_name,
       has_table_privilege('anon', table_name, 'SELECT') AS anon_can_read,
       has_table_privilege('authenticated', table_name, 'SELECT') AS authenticated_can_read
FROM (VALUES ('public.recipes'), ('public.tags'), ('public.recipe_tags')) AS relations(table_name);

SELECT tgrelid::regclass AS relation, tgname, tgenabled, pg_get_triggerdef(oid) AS definition
FROM pg_trigger
WHERE tgrelid IN ('public.recipes'::regclass, 'public.tags'::regclass, 'public.recipe_tags'::regclass)
  AND NOT tgisinternal
ORDER BY relation, tgname;

WITH RECURSIVE relations AS (
  SELECT oid FROM pg_class
  WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('recipes', 'tags', 'recipe_tags', 'product_recipe', 'recipe_pending_updates')
  UNION
  SELECT rewrite.ev_class
  FROM relations
  JOIN pg_depend AS dependency ON dependency.refobjid = relations.oid
    AND dependency.refclassid = 'pg_class'::regclass
    AND dependency.classid = 'pg_rewrite'::regclass
  JOIN pg_rewrite AS rewrite ON rewrite.oid = dependency.objid
)
SELECT c.oid::regclass AS dependent_view, c.relkind
FROM relations JOIN pg_class AS c USING (oid)
WHERE c.relkind IN ('v', 'm')
ORDER BY dependent_view;

SELECT p.oid::regprocedure AS routine, p.prosecdef AS security_definer, md5(p.prosrc) AS body_digest,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_can_execute
FROM pg_proc AS p
WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
  AND (
    p.prosrc ~* '\m(recipes|recipe_tags|recipe_pending_updates)\M'
    OR p.proname IN ('stage_recipe_update', 'apply_pending_update', 'discard_pending_update',
                     'save_private_recipe', 'validate_public_recipe', 'publish_scheduled_recipes')
  )
ORDER BY routine;

-- Звірити сигнатуру, SET search_path і тіло перед заміною функції збереження.
SELECT pg_get_functiondef(to_regprocedure(
  'public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'
)::oid) AS stage_recipe_update_definition;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename IN ('recipes', 'tags', 'recipe_tags')
ORDER BY tablename, indexname;

SELECT id, code, name_ua, name_en, name_pl, type, is_active
FROM public.tags
ORDER BY code, id;

SELECT count(*) AS duplicate_recipe_tag_pairs
FROM (
  SELECT recipe_id, tag_id
  FROM public.recipe_tags
  GROUP BY recipe_id, tag_id
  HAVING count(*) > 1
) AS duplicates;

SELECT t.code, COUNT(rt.recipe_id) AS linked_rows
FROM public.tags AS t
LEFT JOIN public.recipe_tags AS rt ON rt.tag_id = t.id
GROUP BY t.code
ORDER BY t.code;

SELECT status, is_public, deleted_at IS NOT NULL AS archived, COUNT(*) AS recipes
FROM public.recipes
GROUP BY status, is_public, deleted_at IS NOT NULL
ORDER BY archived, status, is_public;

SELECT category, type, COUNT(*) AS recipes
FROM public.recipes
GROUP BY category, type
ORDER BY recipes DESC, category, type;

-- Такі старі записи потребують перевірки до UPDATE через validate_public_recipe().
SELECT count(*) AS incomplete_public_pending_recipes
FROM public.recipes
WHERE is_public IS TRUE AND status = 'pending'
  AND (NULLIF(btrim(name_ua), '') IS NULL
       OR (NULLIF(btrim(ingredients), '') IS NULL AND NULLIF(btrim(steps), '') IS NULL));

-- Список для ручної перевірки. Назва використовується лише для пошуку рецепта в адмінці.
WITH legacy AS (
  SELECT id, name_ua, status, deleted_at, entry_type, category::text AS category, type::text AS type
  FROM public.recipes
), review AS (
  SELECT *,
    NULLIF(btrim(category), '') IS NOT NULL AND category NOT IN (
      'breakfast', 'lunch', 'dinner', 'snack', 'dessert', 'drinks', 'bakery', 'fast', 'no_power'
    ) AS unknown_category,
    NULLIF(btrim(type), '') IS NOT NULL AND type NOT IN (
      'porridge', 'soup', 'salad', 'side_dish', 'main_course', 'pasta', 'sauce',
      'sandwich', 'casserole', 'pancakes', 'omelet', 'smoothie', 'egg_dishes',
      'drinks', 'dessert', 'bakery', 'appetizer', 'pizza'
    ) AS unknown_type,
    entry_type IS DISTINCT FROM 'saved'
      AND NULLIF(btrim(type), '') IS NULL
      AND COALESCE(category NOT IN ('dessert', 'drinks', 'bakery'), true) AS no_type_to_transfer
  FROM legacy
)
SELECT id, name_ua, status, deleted_at IS NOT NULL AS archived, category, type,
       unknown_category, unknown_type, no_type_to_transfer
FROM review
WHERE unknown_category OR unknown_type OR no_type_to_transfer
ORDER BY archived, id;

COMMIT;
