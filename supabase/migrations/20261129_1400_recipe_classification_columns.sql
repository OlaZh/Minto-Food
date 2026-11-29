-- Minto Food. 1/2 — додавання полів і підтримки запису.
-- Перед застосуванням перевірити preflight і репетицію на staging.
-- Основний код SQL-функції взято з 20260929_1100_recipe_classification.sql.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.recipes IN ACCESS EXCLUSIVE MODE;

DO $migration$
DECLARE
  target regprocedure := to_regprocedure(
    'public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'
  );
  prior_digest constant text := 'd81b67605ee28b2a45dbf89542cef668';
  updated_digest constant text := 'b099137271441c9b3b56d7972be3e165';
  body_digest text;
BEGIN
  -- Ignore line endings and whitespace at the edges of lines. Keep the line breaks and SQL text.
  SELECT md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
    '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n')) INTO body_digest
  FROM pg_proc WHERE oid = target AND prokind = 'f' AND prosecdef;
  IF body_digest IS NULL OR body_digest NOT IN (prior_digest, updated_digest) THEN
    RAISE EXCEPTION 'stage_recipe_update differs from the reviewed definition';
  END IF;
  IF has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'stage_recipe_update permissions differ from the reviewed definition';
  END IF;

  IF body_digest = updated_digest THEN
    IF (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.recipes'::regclass
        AND conname IN ('recipes_meal_types_valid', 'recipes_dish_types_valid')) <> 2 THEN
      RAISE EXCEPTION 'Recipe classification constraints differ from the reviewed definition';
    END IF;
    RETURN;
  END IF;

-- NULL означає старий запис, який ще не перенесли. {} — навмисний порожній вибір.
ALTER TABLE public.recipes
  ADD COLUMN meal_types text[],
  ADD COLUMN dish_types text[];

CREATE FUNCTION public.valid_recipe_classification(selected_codes text[], allowed_codes text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog
AS $check$
  SELECT COALESCE(array_ndims(selected_codes), 1) = 1
     AND selected_codes <@ allowed_codes
     AND cardinality(selected_codes) = (SELECT count(DISTINCT code) FROM unnest(selected_codes) AS codes(code));
$check$;

REVOKE ALL ON FUNCTION public.valid_recipe_classification(text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.valid_recipe_classification(text[], text[]) TO authenticated, service_role;

ALTER TABLE public.recipes
  ADD CONSTRAINT recipes_meal_types_valid CHECK (public.valid_recipe_classification(
    meal_types, ARRAY['breakfast', 'lunch', 'dinner', 'snack']::text[]
  )),
  ADD CONSTRAINT recipes_dish_types_valid CHECK (public.valid_recipe_classification(
    dish_types, ARRAY[
      'porridge', 'soup', 'salad', 'side_dish', 'main_course', 'pasta', 'sauce', 'sandwich',
      'casserole', 'pancakes', 'egg_dishes', 'drinks', 'dessert', 'bakery', 'appetizer', 'pizza'
    ]::text[]
  ));

-- Сигнатура, власник, права виконання та поділ на прямі й відкладені зміни зберігаються.
CREATE OR REPLACE FUNCTION public.stage_recipe_update(
  p_recipe_id integer,
  p_user_id   uuid,
  p_direct    jsonb,
  p_pending   jsonb,
  p_image_flagged boolean DEFAULT false,
  p_image_score   numeric DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  IF current_setting('request.jwt.claims', true)::jsonb ->> 'role' <> 'service_role' THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT user_id INTO v_owner FROM recipes WHERE id = p_recipe_id FOR UPDATE;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'recipe not found'; END IF;
  IF v_owner <> p_user_id THEN RAISE EXCEPTION 'forbidden'; END IF;

  -- Direct columns (non-moderated) written to the live recipe now.
  IF p_direct IS NOT NULL AND p_direct <> '{}'::jsonb THEN
    UPDATE recipes SET
      name_ua      = COALESCE((p_direct->>'name_ua'), name_ua),
      kcal         = COALESCE((p_direct->>'kcal')::numeric, kcal),
      protein      = COALESCE((p_direct->>'protein')::numeric, protein),
      fat          = COALESCE((p_direct->>'fat')::numeric, fat),
      carbs        = COALESCE((p_direct->>'carbs')::numeric, carbs),
      fiber        = COALESCE((p_direct->>'fiber')::numeric, fiber),
      total_weight = COALESCE((p_direct->>'total_weight')::numeric, total_weight),
      category     = COALESCE((p_direct->>'category'), category),
      type         = CASE WHEN p_direct ? 'type' THEN NULLIF(p_direct->>'type', '') ELSE type END,
      meal_types   = CASE WHEN p_direct ? 'meal_types'
        THEN ARRAY(SELECT jsonb_array_elements_text(p_direct->'meal_types')) ELSE meal_types END,
      dish_types   = CASE WHEN p_direct ? 'dish_types'
        THEN ARRAY(SELECT jsonb_array_elements_text(p_direct->'dish_types')) ELSE dish_types END,
      cooking_method = CASE WHEN p_direct ? 'cooking_method' THEN NULLIF(p_direct->>'cooking_method', '') ELSE cooking_method END,
      ingredients  = COALESCE((p_direct->>'ingredients'), ingredients),
      steps        = COALESCE((p_direct->>'steps'), steps),
      is_public    = COALESCE((p_direct->>'is_public')::boolean, is_public),
      status       = COALESCE((p_direct->>'status'), status)
    WHERE id = p_recipe_id;
  END IF;

  -- Stage moderated changes for review.
  IF p_pending IS NOT NULL AND p_pending <> '{}'::jsonb THEN
    INSERT INTO recipe_pending_updates (recipe_id, user_id, changes)
    VALUES (p_recipe_id, p_user_id, p_pending);

    UPDATE recipes
    SET has_pending_update = true,
        -- A staged NSFW photo flags the live recipe so it enters the queue,
        -- but the live recipe.image is NOT replaced (admin reviews the staged
        -- copy in recipe_pending_updates.changes.image).
        is_image_flagged   = CASE WHEN p_image_flagged THEN true ELSE is_image_flagged END,
        image_nsfw_score   = CASE WHEN p_pending ? 'image' THEN p_image_score ELSE image_nsfw_score END,
        image_moderated_at = CASE WHEN p_pending ? 'image' THEN now() ELSE image_moderated_at END
    WHERE id = p_recipe_id;
  END IF;
END;
$$;

-- Reassert the reviewed roles after replacement, including on databases with DDL event triggers.
REVOKE EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
  TO service_role;

  SELECT md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
    '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n')) INTO body_digest
  FROM pg_proc WHERE oid = target AND prokind = 'f' AND prosecdef;
  IF body_digest IS DISTINCT FROM updated_digest THEN
    RAISE EXCEPTION 'stage_recipe_update body differs after replacement'
      USING DETAIL = format('Expected %s, found %s', updated_digest, coalesce(body_digest, 'NULL'));
  END IF;
  IF has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'stage_recipe_update execution permissions differ after replacement'
      USING DETAIL = format('anon=%s, authenticated=%s, service_role=%s',
        has_function_privilege('anon', target::oid, 'EXECUTE'),
        has_function_privilege('authenticated', target::oid, 'EXECUTE'),
        has_function_privilege('service_role', target::oid, 'EXECUTE'));
  END IF;

END
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
