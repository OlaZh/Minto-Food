-- Minto Food. Відкат 1/2 для staging. Запускається після відкату 2/2, якщо той застосовано.
-- DROP потребує підтвердження й резервної копії. Після початку використання нових даних
-- відкотіть застосунки до сумісної версії, зберігаючи колонки та значення.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.recipes IN ACCESS EXCLUSIVE MODE;

DO $guard$
DECLARE
  target regprocedure := to_regprocedure(
    'public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'
  );
BEGIN
  IF target IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = target AND prokind = 'f' AND prosecdef
      AND md5(btrim(regexp_replace(replace(prosrc, E'\r\n', E'\n'),
        '^[[:blank:]]+|[[:blank:]]+$', '', 'gn'), E'\n')) = 'b099137271441c9b3b56d7972be3e165'
  ) THEN
    RAISE EXCEPTION 'stage_recipe_update differs from the reviewed definition';
  END IF;
  IF has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'stage_recipe_update permissions differ from the reviewed definition';
  END IF;
END
$guard$;

DO $guard$
BEGIN
  IF to_regclass('public.recipe_classification_20261129_backup') IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.recipes WHERE meal_types IS NOT NULL OR dish_types IS NOT NULL) THEN
    RAISE EXCEPTION 'New classification data exists. Keep the columns or roll back the backfill first.';
  END IF;
END
$guard$;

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

REVOKE EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
  TO service_role;

DO $verify$
DECLARE
  target regprocedure := to_regprocedure(
    'public.stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'
  );
BEGIN
  IF has_function_privilege('anon', target::oid, 'EXECUTE')
     OR has_function_privilege('authenticated', target::oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', target::oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'stage_recipe_update execution permissions differ after rollback';
  END IF;
END
$verify$;

ALTER TABLE public.recipes
  DROP COLUMN meal_types,
  DROP COLUMN dish_types;
DROP FUNCTION public.valid_recipe_classification(text[], text[]);
NOTIFY pgrst, 'reload schema';
COMMIT;
