-- Roll back the site to a compatible version before removing these functions.
BEGIN;
DROP FUNCTION IF EXISTS public.is_display_name_available(text);
DROP FUNCTION IF EXISTS public.get_public_recipe_author_name(integer);
NOTIFY pgrst, 'reload schema';
COMMIT;
