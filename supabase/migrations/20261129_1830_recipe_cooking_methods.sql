-- Minto Food. Множинний вибір способів приготування для рецептів.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

DO $migration$
DECLARE
  target regprocedure := to_regprocedure('public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)');
  prior_digest constant text := 'b099137271441c9b3b56d7972be3e165';
  updated_digest constant text := 'de61ef6b0581c10e5bc410276ce3fc60';
  legacy_assignment constant text := $legacy$cooking_method = CASE WHEN p_direct ? 'cooking_method' THEN NULLIF(p_direct->>'cooking_method', '') ELSE cooking_method END,$legacy$;
  list_assignment constant text := $list$cooking_methods = CASE WHEN p_direct ? 'cooking_methods'
        THEN ARRAY(SELECT jsonb_array_elements_text(p_direct->'cooking_methods')) ELSE cooking_methods END,
      $list$;
  definition text;
  body_digest text;
  ingredient_digest text;
  tag_digest text;
BEGIN
  LOCK TABLE public.recipes IN ACCESS EXCLUSIVE MODE NOWAIT;

  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.recipes'::regclass AND attname = 'cooking_methods' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Міграцію способів приготування вже застосовано';
  END IF;

  SELECT pg_get_functiondef(oid),
         md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
           '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n'))
    INTO definition, body_digest
  FROM pg_proc WHERE oid = target AND prokind = 'f' AND prosecdef;
  IF body_digest IS DISTINCT FROM prior_digest OR position(legacy_assignment IN definition) = 0 THEN
    RAISE EXCEPTION 'Функція збереження рецепта відрізняється від перевіреної версії';
  END IF;
  IF has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Права функції збереження рецепта відрізняються від перевіреної версії';
  END IF;

  CREATE FUNCTION public.legacy_recipe_cooking_methods(code text)
  RETURNS text[]
  LANGUAGE sql
  IMMUTABLE PARALLEL SAFE
  SET search_path = pg_catalog
  AS $convert$
    SELECT CASE WHEN code IN ('boiling','frying','baking','steaming','grilling','stewing','soaking','fresh')
      THEN ARRAY[code] ELSE '{}'::text[] END;
  $convert$;
  REVOKE ALL ON FUNCTION public.legacy_recipe_cooking_methods(text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.legacy_recipe_cooking_methods(text) TO authenticated, service_role;

  CREATE TEMP TABLE recipe_cooking_method_snapshot ON COMMIT DROP AS
  SELECT r.id, md5(to_jsonb(r)::text) AS fingerprint,
         public.legacy_recipe_cooking_methods(r.cooking_method) AS expected_methods
  FROM public.recipes AS r;

  SELECT md5(jsonb_agg(to_jsonb(link) ORDER BY to_jsonb(link))::text)
    INTO ingredient_digest FROM public.product_recipe AS link;
  SELECT md5(jsonb_agg(to_jsonb(link) ORDER BY to_jsonb(link))::text)
    INTO tag_digest FROM public.recipe_tags AS link;

  ALTER TABLE public.recipes ADD COLUMN cooking_methods text[];
  UPDATE public.recipes AS r
  SET cooking_methods = snapshot.expected_methods
  FROM recipe_cooking_method_snapshot AS snapshot
  WHERE r.id = snapshot.id;

  IF EXISTS (
    SELECT 1 FROM public.recipes AS r
    FULL JOIN recipe_cooking_method_snapshot AS snapshot ON snapshot.id = r.id
    WHERE r.id IS NULL OR snapshot.id IS NULL
       OR md5((to_jsonb(r) - 'cooking_methods')::text) IS DISTINCT FROM snapshot.fingerprint
       OR r.cooking_methods IS DISTINCT FROM snapshot.expected_methods
  ) THEN
    RAISE EXCEPTION 'Перенесення змінило інші дані рецепта або спосіб приготування не збігається';
  END IF;
  IF ingredient_digest IS DISTINCT FROM (
       SELECT md5(jsonb_agg(to_jsonb(link) ORDER BY to_jsonb(link))::text) FROM public.product_recipe AS link
     ) OR tag_digest IS DISTINCT FROM (
       SELECT md5(jsonb_agg(to_jsonb(link) ORDER BY to_jsonb(link))::text) FROM public.recipe_tags AS link
     ) THEN
    RAISE EXCEPTION 'Під час перенесення змінилися зв’язки з інгредієнтами або тегами';
  END IF;

  ALTER TABLE public.recipes
    ALTER COLUMN cooking_methods SET DEFAULT '{}'::text[],
    ALTER COLUMN cooking_methods SET NOT NULL,
    ADD CONSTRAINT recipes_cooking_methods_valid CHECK (public.valid_recipe_classification(
      cooking_methods, ARRAY['boiling','frying','baking','steaming','grilling','stewing','soaking','fresh']::text[]
    ));
  CREATE INDEX recipes_cooking_methods_gin_idx ON public.recipes USING gin (cooking_methods);

  CREATE FUNCTION public.sync_recipe_cooking_methods()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
  AS $sync$
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF cardinality(NEW.cooking_methods) = 0 THEN
        NEW.cooking_methods := public.legacy_recipe_cooking_methods(NEW.cooking_method);
      ELSE
        NEW.cooking_method := NEW.cooking_methods[array_lower(NEW.cooking_methods, 1)];
      END IF;
    ELSIF NEW.cooking_methods IS DISTINCT FROM OLD.cooking_methods THEN
      NEW.cooking_method := NEW.cooking_methods[array_lower(NEW.cooking_methods, 1)];
    ELSIF NEW.cooking_method IS DISTINCT FROM OLD.cooking_method THEN
      IF OLD.cooking_methods = public.legacy_recipe_cooking_methods(OLD.cooking_method) THEN
        NEW.cooking_methods := public.legacy_recipe_cooking_methods(NEW.cooking_method);
      ELSE
        -- Стара форма бачить один спосіб. Її запис зберігає чинний множинний вибір.
        NEW.cooking_method := OLD.cooking_method;
      END IF;
    END IF;
    RETURN NEW;
  END
  $sync$;
  REVOKE ALL ON FUNCTION public.sync_recipe_cooking_methods() FROM PUBLIC, anon, authenticated, service_role;
  CREATE TRIGGER sync_recipe_cooking_methods
    BEFORE INSERT OR UPDATE OF cooking_method, cooking_methods ON public.recipes
    FOR EACH ROW EXECUTE FUNCTION public.sync_recipe_cooking_methods();

  EXECUTE replace(replace(definition, E'\r\n', E'\n'), legacy_assignment, list_assignment || legacy_assignment);

  REVOKE EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
    FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric) TO service_role;

  SELECT md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
           '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n')) INTO body_digest
    FROM pg_proc WHERE oid = target AND prokind = 'f' AND prosecdef;
  IF body_digest IS DISTINCT FROM updated_digest
     OR has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Функція збереження або її права не пройшли перевірку';
  END IF;
END
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
