-- Minto Food. 2/2 — перенесення і перевірка даних.
-- Ця частина розрахована на сумісні версії обох серверів збереження.
-- Перед застосуванням у робочій базі перевірити preflight і репетицію на staging.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
LOCK TABLE public.recipes, public.tags, public.recipe_tags IN SHARE ROW EXCLUSIVE MODE;

DO $migration$
BEGIN
  IF to_regclass('public.recipe_classification_20261129_backup') IS NOT NULL THEN
    RETURN;
  END IF;

  IF (SELECT count(*) FROM public.tags WHERE code = 'quick') <> 1
     OR (SELECT count(*) FROM public.tags WHERE code = 'no_power') <> 1
     OR (SELECT count(*) FROM public.tags
         WHERE code IN ('quick', 'no_power') AND is_active IS TRUE AND type = 'lifestyle') <> 2 THEN
    RAISE EXCEPTION 'Expected exactly one active lifestyle tag for each of quick and no_power';
  END IF;
CREATE FUNCTION public.recipe_classification_from_legacy(legacy_category text, legacy_type text)
RETURNS TABLE (meal_types text[], dish_types text[])
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog
AS $convert$
  SELECT CASE WHEN legacy_category IN ('breakfast', 'lunch', 'dinner', 'snack')
      THEN ARRAY[legacy_category] ELSE '{}'::text[] END,
    ARRAY(
      SELECT DISTINCT code
      FROM (VALUES
        (CASE WHEN legacy_category IN ('dessert', 'drinks', 'bakery') THEN legacy_category END),
        (CASE
          WHEN legacy_type = 'omelet' THEN 'egg_dishes'
          WHEN legacy_type = 'smoothie' THEN 'drinks'
          WHEN legacy_type IN (
            'porridge', 'soup', 'salad', 'side_dish', 'main_course', 'pasta', 'sauce', 'sandwich',
            'casserole', 'pancakes', 'egg_dishes', 'drinks', 'dessert', 'bakery', 'appetizer', 'pizza'
          ) THEN legacy_type
        END)
      ) AS candidates(code)
      WHERE code IS NOT NULL
      ORDER BY code
    );
$convert$;

REVOKE ALL ON FUNCTION public.recipe_classification_from_legacy(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recipe_classification_from_legacy(text, text) TO service_role;

-- Короткі відбитки всіх інших полів виявлять побічну зміну через тригер.
CREATE TEMP TABLE classification_recipe_snapshot ON COMMIT DROP AS
SELECT r.id, md5((to_jsonb(r) - 'meal_types' - 'dish_types')::text) AS fingerprint
FROM public.recipes AS r;

CREATE TEMP TABLE classification_tag_snapshot ON COMMIT DROP AS
SELECT recipe_id, tag_id FROM public.recipe_tags;

-- Службовий журнал для перевірки й захищеного відкату. Зберігає лише класифікацію.
-- Типи recipe_id і added_tag_id успадковуються з наявних колонок.
CREATE TABLE public.recipe_classification_20261129_backup AS
SELECT
  r.id AS recipe_id,
  r.category::text AS legacy_category,
  r.type::text AS legacy_type,
  r.meal_types AS meal_types_before,
  r.dish_types AS dish_types_before,
  COALESCE(r.meal_types, legacy.meal_types) AS meal_types_after,
  COALESCE(r.dish_types, legacy.dish_types) AS dish_types_after,
  CASE WHEN t.id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.recipe_tags AS rt WHERE rt.recipe_id = r.id AND rt.tag_id = t.id
  ) THEN t.id END AS added_tag_id
FROM public.recipes AS r
CROSS JOIN LATERAL public.recipe_classification_from_legacy(r.category::text, r.type::text) AS legacy
LEFT JOIN public.tags AS t ON t.code = CASE r.category::text
  WHEN 'fast' THEN 'quick'
  WHEN 'no_power' THEN 'no_power'
END;

ALTER TABLE public.recipe_classification_20261129_backup
  ADD PRIMARY KEY (recipe_id),
  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.recipe_classification_20261129_backup
  FROM PUBLIC, anon, authenticated, service_role;

-- Заповнюємо лише NULL. {} та будь-які вибори, вже записані новим кодом, зберігаються.
UPDATE public.recipes AS r
SET meal_types = b.meal_types_after, dish_types = b.dish_types_after
FROM public.recipe_classification_20261129_backup AS b
WHERE r.id = b.recipe_id
  AND (r.meal_types IS NULL OR r.dish_types IS NULL);

INSERT INTO public.recipe_tags (recipe_id, tag_id)
SELECT recipe_id, added_tag_id
FROM public.recipe_classification_20261129_backup
WHERE added_tag_id IS NOT NULL;

  IF EXISTS (
    SELECT 1
    FROM public.recipes AS r
    FULL JOIN classification_recipe_snapshot AS s ON s.id = r.id
    WHERE r.id IS NULL OR s.id IS NULL
       OR md5((to_jsonb(r) - 'meal_types' - 'dish_types')::text) IS DISTINCT FROM s.fingerprint
  ) THEN
    RAISE EXCEPTION 'A recipe or a field outside the new classification changed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.recipes AS r
    JOIN public.recipe_classification_20261129_backup AS b ON b.recipe_id = r.id
    WHERE r.meal_types IS DISTINCT FROM b.meal_types_after
       OR r.dish_types IS DISTINCT FROM b.dish_types_after
  ) THEN
    RAISE EXCEPTION 'Classification differs from the audited conversion';
  END IF;

  IF EXISTS (
    WITH expected AS (
      SELECT recipe_id, tag_id FROM classification_tag_snapshot
      UNION ALL
      SELECT recipe_id, added_tag_id FROM public.recipe_classification_20261129_backup
      WHERE added_tag_id IS NOT NULL
    )
    (SELECT recipe_id, tag_id FROM expected EXCEPT ALL SELECT recipe_id, tag_id FROM public.recipe_tags)
    UNION ALL
    (SELECT recipe_id, tag_id FROM public.recipe_tags EXCEPT ALL SELECT recipe_id, tag_id FROM expected)
  ) THEN
    RAISE EXCEPTION 'Tag links differ from the original links plus the exact mapped additions';
  END IF;

ALTER TABLE public.recipes
  ALTER COLUMN meal_types SET DEFAULT '{}'::text[],
  ALTER COLUMN meal_types SET NOT NULL,
  ALTER COLUMN dish_types SET DEFAULT '{}'::text[],
  ALTER COLUMN dish_types SET NOT NULL;

CREATE INDEX recipes_meal_types_gin_idx ON public.recipes USING gin (meal_types);
CREATE INDEX recipes_dish_types_gin_idx ON public.recipes USING gin (dish_types);

-- Зв’язки з тегами доступні каталогу для видимих опублікованих і власних рецептів.
CREATE POLICY recipe_tags_select_visible_recipes
  ON public.recipe_tags FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.recipes AS recipe
    WHERE recipe.id = recipe_tags.recipe_id
      AND recipe.deleted_at IS NULL
      AND (
        (recipe.is_public IS TRUE AND recipe.status = 'published')
        OR recipe.user_id = (SELECT auth.uid())
      )
  ));

-- Підтримуємо записи зі старої форми, яка ще надсилає category і type.
-- Коли користувач уже змінив нові поля, старий клієнт не стирає його вибір.
CREATE FUNCTION public.sync_legacy_recipe_classification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $sync$
DECLARE
  previous record;
  projected record;
BEGIN
  IF NEW.entry_type = 'saved' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.category IS NOT DISTINCT FROM OLD.category AND NEW.type IS NOT DISTINCT FROM OLD.type THEN
      RETURN NEW;
    END IF;
    SELECT * INTO previous FROM public.recipe_classification_from_legacy(OLD.category::text, OLD.type::text);
  END IF;
  SELECT * INTO projected FROM public.recipe_classification_from_legacy(NEW.category::text, NEW.type::text);

  IF TG_OP = 'INSERT' THEN
    IF cardinality(NEW.meal_types) = 0 THEN NEW.meal_types := projected.meal_types; END IF;
    IF cardinality(NEW.dish_types) = 0 THEN NEW.dish_types := projected.dish_types; END IF;
    RETURN NEW;
  END IF;

  IF NEW.meal_types = OLD.meal_types AND OLD.meal_types <@ previous.meal_types AND OLD.meal_types @> previous.meal_types THEN
    NEW.meal_types := projected.meal_types;
  END IF;
  IF NEW.dish_types = OLD.dish_types AND OLD.dish_types <@ previous.dish_types AND OLD.dish_types @> previous.dish_types THEN
    NEW.dish_types := projected.dish_types;
  END IF;
  RETURN NEW;
END
$sync$;

REVOKE ALL ON FUNCTION public.sync_legacy_recipe_classification() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER sync_legacy_recipe_classification
  BEFORE INSERT OR UPDATE OF category, type ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.sync_legacy_recipe_classification();

CREATE FUNCTION public.attach_legacy_recipe_tag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $attach$
DECLARE
  legacy_tag text := CASE NEW.category::text WHEN 'fast' THEN 'quick' WHEN 'no_power' THEN 'no_power' END;
BEGIN
  IF NEW.entry_type = 'saved' OR legacy_tag IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.category IS NOT DISTINCT FROM OLD.category THEN RETURN NEW; END IF;

  INSERT INTO public.recipe_tags (recipe_id, tag_id)
  SELECT NEW.id, t.id FROM public.tags AS t
  WHERE t.code = legacy_tag AND t.is_active IS TRUE
    AND NOT EXISTS (SELECT 1 FROM public.recipe_tags AS rt WHERE rt.recipe_id = NEW.id AND rt.tag_id = t.id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END
$attach$;

REVOKE ALL ON FUNCTION public.attach_legacy_recipe_tag() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER attach_legacy_recipe_tag
  AFTER INSERT OR UPDATE OF category ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.attach_legacy_recipe_tag();

END
$migration$;

SELECT count(*) AS preserved_recipes,
       count(*) FILTER (WHERE meal_types_before IS NULL OR dish_types_before IS NULL) AS filled_recipes,
       count(*) FILTER (WHERE added_tag_id IS NOT NULL) AS inserted_tag_links
FROM public.recipe_classification_20261129_backup;

NOTIFY pgrst, 'reload schema';
COMMIT;
