-- Match the live recipe_reports owner column; preserve other cleanup steps.
BEGIN;
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.hard_delete_user_data(uuid)'::regprocedure);
BEGIN
  IF strpos(definition, 'DELETE FROM recipe_reports WHERE user_id = p_user_id;') > 0 THEN
    EXECUTE replace(definition,
      'DELETE FROM recipe_reports WHERE user_id = p_user_id;',
      'DELETE FROM recipe_reports WHERE reporter_id = p_user_id;');
  ELSIF strpos(definition, 'DELETE FROM recipe_reports WHERE reporter_id = p_user_id;') = 0 THEN
    RAISE EXCEPTION 'Unexpected recipe_reports cleanup; inspect before modifying';
  END IF;
END;
$migration$;
COMMIT;
