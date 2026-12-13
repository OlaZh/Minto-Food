-- Audit #2, part 1. Install these functions before releasing the updated site.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_public_recipe_author_name(p_recipe_id integer)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $author$
  SELECT coalesce(nullif(p.display_name, ''), nullif(p.full_name, ''))
  FROM public.recipes AS r
  JOIN public.profiles AS p ON p.id = r.user_id
  WHERE r.id = p_recipe_id
    AND r.is_public IS TRUE AND r.status = 'published' AND r.deleted_at IS NULL
$author$;

CREATE OR REPLACE FUNCTION public.is_display_name_available(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $nickname$
  SELECT auth.uid() IS NOT NULL AND nullif(p_name, '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE lower(p.display_name) = lower(p_name) AND p.id <> auth.uid()
  )
$nickname$;

REVOKE ALL ON FUNCTION public.get_public_recipe_author_name(integer), public.is_display_name_available(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_recipe_author_name(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_display_name_available(text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
