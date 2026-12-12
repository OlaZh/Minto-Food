-- Restore the previous function text. On the current live schema this
-- restores the known missing-author error; it does not recover deleted data.
BEGIN;
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.hard_delete_user_data(uuid)'::regprocedure);
BEGIN
  IF strpos(definition, 'SET user_id = NULL, author = NULL') = 0 THEN
    IF strpos(definition, 'SET user_id = NULL') = 0 THEN
      RAISE EXCEPTION 'Unexpected hard_delete_user_data definition; inspect before rollback';
    END IF;
    EXECUTE replace(definition, 'SET user_id = NULL', 'SET user_id = NULL, author = NULL');
  END IF;
END;
$migration$;
COMMIT;
