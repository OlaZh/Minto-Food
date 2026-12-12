-- The live recipes table has no author column. Remove only that invalid
-- assignment from the already installed function; keep all other steps.
BEGIN;
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.hard_delete_user_data(uuid)'::regprocedure);
BEGIN
  IF strpos(definition, 'SET user_id = NULL, author = NULL') > 0 THEN
    EXECUTE replace(definition, 'SET user_id = NULL, author = NULL', 'SET user_id = NULL');
  ELSIF strpos(definition, 'SET user_id = NULL') = 0 THEN
    RAISE EXCEPTION 'Unexpected hard_delete_user_data definition; inspect before modifying';
  END IF;
END;
$migration$;
COMMIT;
