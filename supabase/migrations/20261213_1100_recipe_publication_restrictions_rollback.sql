-- Roll back these two guards. Existing moderation state stays in profiles.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS guard_recipe_publication_restrictions ON public.recipes;
DROP TRIGGER IF EXISTS guard_profile_publication_restrictions ON public.profiles;
DROP FUNCTION IF EXISTS public.guard_recipe_publication_restrictions();
DROP FUNCTION IF EXISTS public.guard_profile_publication_restrictions();
COMMIT;
