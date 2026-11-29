-- Відкат після повернення сайту та адмінки до форми з одним способом.
-- Перевірка зупиняє відкат, якщо старе поле не вміщає чинні вибори.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.recipes IN ACCESS EXCLUSIVE MODE;

DO $rollback$
DECLARE
  target regprocedure := to_regprocedure('public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)');
  list_assignment constant text := $list$cooking_methods = CASE WHEN p_direct ? 'cooking_methods'
        THEN ARRAY(SELECT jsonb_array_elements_text(p_direct->'cooking_methods')) ELSE cooking_methods END,
      $list$;
  definition text;
  body_digest text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.recipes
    WHERE cooking_methods IS DISTINCT FROM public.legacy_recipe_cooking_methods(cooking_method)
  ) THEN
    RAISE EXCEPTION 'Відкат зупинено для збереження множинного вибору способів приготування';
  END IF;

  SELECT pg_get_functiondef(oid),
         md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
           '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n'))
    INTO definition, body_digest
  FROM pg_proc WHERE oid = target AND prokind = 'f' AND prosecdef;
  IF body_digest IS DISTINCT FROM 'de61ef6b0581c10e5bc410276ce3fc60'
     OR position(list_assignment IN replace(definition, E'\r\n', E'\n')) = 0 THEN
    RAISE EXCEPTION 'Функція збереження вже змінена, відкат зупинено';
  END IF;

  EXECUTE replace(replace(definition, E'\r\n', E'\n'), list_assignment, '');
  REVOKE EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
    FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric) TO service_role;

  SELECT md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
           '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n')) INTO body_digest
    FROM pg_proc WHERE oid = target AND prokind = 'f' AND prosecdef;
  IF body_digest IS DISTINCT FROM 'b099137271441c9b3b56d7972be3e165'
     OR has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Відновлена функція збереження або її права не пройшли перевірку';
  END IF;
END
$rollback$;

DROP TRIGGER sync_recipe_cooking_methods ON public.recipes;
ALTER TABLE public.recipes DROP COLUMN cooking_methods;
DROP FUNCTION public.sync_recipe_cooking_methods();
DROP FUNCTION public.legacy_recipe_cooking_methods(text);

NOTIFY pgrst, 'reload schema';
COMMIT;
