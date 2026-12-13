// Offline regression using the same PGlite installation as the saved-recipe SQL checks.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '../node_modules/.cache/recipe-media-qa/node_modules/@electric-sql/pglite/dist/index.js';

const author = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const admin = '33333333-3333-4333-8333-333333333333';
const db = new PGlite();
const readSql = name => readFile(new URL(`../supabase/${name}.sql`, import.meta.url), 'utf8');

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE public.profiles(
      id uuid PRIMARY KEY REFERENCES auth.users, is_admin boolean NOT NULL,
      display_name text, full_name text, private_setting text,
      is_banned boolean DEFAULT false, freeze_until timestamptz
    );
    INSERT INTO auth.users VALUES ('${author}'), ('${other}'), ('${admin}');
    INSERT INTO public.profiles VALUES
      ('${author}', false, 'HomeCook', 'First Fixture', 'owner setting'),
      ('${admin}', true, 'Editor', 'Admin Fixture', 'editor setting');
    GRANT SELECT ON public.profiles TO anon, authenticated, service_role;
    GRANT INSERT, UPDATE ON public.profiles TO authenticated, service_role;
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_old_profiles_read ON public.profiles FOR SELECT USING (true);
    CREATE POLICY fixture_profile_insert ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
    CREATE FUNCTION public.is_admin_user() RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
        SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin)
      $$;
    CREATE POLICY fixture_profile_update ON public.profiles FOR UPDATE TO authenticated
      USING (id = auth.uid() OR public.is_admin_user());
    CREATE TABLE public.recipes (
      id integer PRIMARY KEY, user_id uuid REFERENCES auth.users,
      name_ua text, ingredients text, steps text, image text, notes text, category text,
      kcal numeric, protein numeric, fat numeric, carbs numeric, fiber numeric, total_weight numeric,
      status text NOT NULL DEFAULT 'draft', is_public boolean NOT NULL DEFAULT false,
      entry_type text NOT NULL DEFAULT 'manual', deleted_at timestamptz, publish_at timestamptz,
      has_pending_update boolean NOT NULL DEFAULT false,
      name_length integer GENERATED ALWAYS AS (length(name_ua)) STORED
    );
    CREATE TABLE public.recipe_pending_updates (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      recipe_id integer NOT NULL REFERENCES public.recipes ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES auth.users, changes jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.product_recipe (
      recipe_id integer NOT NULL REFERENCES public.recipes ON DELETE CASCADE,
      ingredient_id integer NOT NULL, PRIMARY KEY (recipe_id, ingredient_id)
    );
    ALTER TABLE public.product_recipe ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.product_recipe TO anon, authenticated;
    CREATE POLICY fixture_old_ingredients_read ON public.product_recipe FOR SELECT USING (true);
    ALTER TABLE public.recipe_pending_updates ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipes, public.recipe_pending_updates TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipe_pending_updates TO authenticated;
    CREATE POLICY fixture_own_recipes ON public.recipes FOR SELECT TO authenticated
      USING (user_id = auth.uid() OR public.is_admin_user());
    CREATE POLICY fixture_public_recipes ON public.recipes FOR SELECT TO anon, authenticated
      USING (is_public AND status = 'published' AND deleted_at IS NULL);
    CREATE POLICY fixture_own_pending ON public.recipe_pending_updates FOR ALL TO authenticated
      USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
    CREATE POLICY fixture_admin_pending ON public.recipe_pending_updates FOR ALL TO authenticated
      USING (public.is_admin_user());
  `);
  await db.exec(await readSql('migrations/20260724_1000_image_moderation'));
  await db.exec(await readSql('migrations/20260608_1300_public_recipe_validation'));
  await db.exec(await readSql('migrations/20260808_0900_lock_recipes_write_access'));

  const migration = await readSql('migrations/20261212_1800_recipe_write_boundary');
  const postflight = await readSql('checks/recipe_write_boundary_postflight');
  await db.exec(await readSql('preflight/20261212_recipe_write_boundary_preflight'));
  const profileGuard = await readSql('migrations/20261213_1000_protect_profile_admin_role');
  await db.exec(profileGuard);
  await db.exec(migration);
  await db.exec(migration);
  const [{ rows: [checks] }] = (await db.exec(postflight)).filter(result => result.rows.length);
  for (const [name, passed] of Object.entries(checks)) assert.equal(passed, true, name);
  const restrictions = await readSql('migrations/20261213_1100_recipe_publication_restrictions');
  const [{ rows: [restrictionChecks] }] = (await db.exec(restrictions)).filter(result => result.rows.length);
  assert.deepEqual(restrictionChecks, { profile_restrictions_guard_enabled: true, recipe_publication_guard_enabled: true });
  const [{ rows: [profileCheck] }] = (await db.exec(profileGuard)).filter(result => result.rows.length);
  assert.deepEqual(profileCheck, { profile_admin_guard_enabled: true, admin_count: 1 });

  // Model the database roles used by the app. No network or real accounts.
  const asRole = async (role, userId = '') => {
    await db.exec('RESET ROLE');
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false),
      set_config('request.jwt.claims', $2, false)`, [userId, JSON.stringify({ role, sub: userId })]);
    await db.exec(`SET ROLE ${role}`);
  };

  const deniedProfileRole = { code: '42501', message: /Changing the profile admin role/ };
  const createProfile = isAdmin => db.query(`INSERT INTO public.profiles VALUES
    ($1, $2, 'Baker', 'Second Fixture', 'other setting') RETURNING is_admin`, [other, isAdmin]);
  const changeAdminRole = isAdmin => db.query(
    'UPDATE public.profiles SET is_admin = $2 WHERE id = $1 RETURNING is_admin', [other, isAdmin]);
  await asRole('authenticated', other);
  await assert.rejects(createProfile(true), deniedProfileRole);
  assert.deepEqual((await createProfile(false)).rows, [{ is_admin: false }]);
  await assert.rejects(changeAdminRole(true), deniedProfileRole);
  await asRole('authenticated', admin);
  assert.deepEqual((await changeAdminRole(true)).rows, [{ is_admin: true }]);
  await asRole('service_role');
  assert.deepEqual((await changeAdminRole(false)).rows, [{ is_admin: false }]);
  console.log('PASS profile registration, administrator writes and service writes respect the role guard');

  await asRole('service_role');
  await db.query(`INSERT INTO public.recipes (id, user_id, name_ua, steps, status, is_public)
    VALUES (1, $1, 'Soup', 'Simmer', 'draft', false), (2, $1, 'Salad', 'Mix', 'published', true)`, [author]);
  await db.query(`SELECT public.stage_recipe_update(2, $1, '{}'::jsonb, $2::jsonb)`,
    [author, JSON.stringify({ name_ua: 'Garden salad' })]);
  console.log('PASS the save service can create recipes and stage edits');

  await asRole('authenticated', admin);
  await db.query('UPDATE public.profiles SET is_banned = true WHERE id = $1', [author]);
  await asRole('authenticated', author);
  await assert.rejects(db.query('UPDATE public.profiles SET is_banned = false WHERE id = $1', [author]),
    { code: '42501', message: /Changing publication restrictions/ });
  await assert.rejects(db.query("UPDATE public.recipes SET is_public = true, status = 'pending' WHERE id = 1"),
    { code: 'PT403' });
  await asRole('service_role');
  await assert.rejects(db.query(`INSERT INTO public.recipes (id, user_id, name_ua, steps, status, is_public)
    VALUES (3, $1, 'Soup', 'Simmer', 'pending', true)`, [author]), { code: 'PT403' });
  assert.deepEqual((await db.query(`UPDATE public.recipes SET is_public = false, steps = 'Simmer gently'
    WHERE id = 1 RETURNING status`)).rows, [{ status: 'draft' }]);

  await asRole('authenticated', admin);
  await db.query("UPDATE public.profiles SET is_banned = false, freeze_until = now() + interval '1 day' WHERE id = $1", [author]);
  await asRole('service_role');
  await assert.rejects(db.query(`SELECT public.stage_recipe_update(2, $1, $2::jsonb, $3::jsonb)`,
    [author, JSON.stringify({ is_public: true }), JSON.stringify({ name_ua: 'Edited salad' })]), { code: 'PT403' });
  await db.query("UPDATE public.profiles SET freeze_until = now() - interval '1 day' WHERE id = $1", [author]);
  console.log('PASS ban and freeze protect public recipe writes while private saves and moderator actions work');

  await asRole('authenticated', author);
  const { rows: [notes] } = await db.query(`UPDATE public.recipes SET notes = 'Serve warm'
    WHERE id = 1 RETURNING notes, name_length`);
  assert.deepEqual(notes, { notes: 'Serve warm', name_length: 4 });
  const { rows: [submission] } = await db.query(`UPDATE public.recipes SET status = 'pending', is_public = true
    WHERE id = 1 RETURNING status, is_public, name_ua, notes`);
  assert.deepEqual(submission, { status: 'pending', is_public: true, name_ua: 'Soup', notes: 'Serve warm' });
  console.log('PASS the owner can save notes and submit a private recipe for review');

  await assert.rejects(db.query(`INSERT INTO public.recipes (id, user_id, name_ua) VALUES (3, $1, 'Draft')`, [author]),
    { code: '42501' });
  await assert.rejects(db.query(`UPDATE public.recipes SET name_ua = 'Updated soup' WHERE id = 1`),
    { code: '42501' });
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public.recipe_pending_updates')).rows[0].count, 1);
  await assert.rejects(db.query('INSERT INTO public.recipe_pending_updates (recipe_id, user_id) VALUES (1, $1)', [author]),
    { code: '42501' });
  assert.equal((await db.query('DELETE FROM public.recipe_pending_updates RETURNING id')).rows.length, 0);
  console.log('PASS author privileges permit reading the queue and keep its writes in trusted paths');

  await asRole('authenticated', other);
  assert.equal((await db.query(`UPDATE public.recipes SET notes = 'Other note' WHERE id = 1 RETURNING id`)).rows.length, 0);
  await asRole('anon');
  assert.deepEqual((await db.query('SELECT id FROM public.recipes ORDER BY id')).rows, [{ id: 2 }]);

  await asRole('authenticated', admin);
  const { rows: [approved] } = await db.query(`UPDATE public.recipes SET status = 'published' WHERE id = 1 RETURNING status`);
  assert.equal(approved.status, 'published');
  await db.query('SELECT public.apply_pending_update(2)');
  assert.deepEqual((await db.query('SELECT name_ua, has_pending_update FROM public.recipes WHERE id = 2')).rows,
    [{ name_ua: 'Garden salad', has_pending_update: false }]);
  console.log('PASS admin publishing and approval work, public visibility and owner separation are preserved');

  await asRole('service_role');
  await db.query(`SELECT public.stage_recipe_update(2, $1, '{}'::jsonb, $2::jsonb)`,
    [author, JSON.stringify({ name_ua: 'Salad with herbs' })]);
  await asRole('authenticated', author);
  assert.deepEqual((await db.query('DELETE FROM public.recipes WHERE id = 2 RETURNING id')).rows, [{ id: 2 }]);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public.recipe_pending_updates')).rows[0].count, 0);
  console.log('PASS owner deletion still cascades to the associated pending edits');

  await db.exec('RESET ROLE');
  const pipeline = await readSql('admin_recipe_pipeline');
  const originalPublishing = pipeline.match(/CREATE OR REPLACE FUNCTION publish_scheduled_recipes\(\)[\s\S]*?\$\$;/)?.[0];
  assert.ok(originalPublishing, 'scheduled publication baseline exists');
  await db.exec(originalPublishing);
  await db.exec(await readSql('migrations/20261212_1810_public_recipe_author_and_nickname'));
  await db.exec(await readSql('migrations/20261212_1820_restrict_profile_reads'));
  await db.exec(await readSql('migrations/20261212_1830_scope_recipe_ingredient_reads'));
  const publishing = await readSql('migrations/20261212_1840_authorize_scheduled_recipe_publishing');
  await db.exec(publishing);
  await db.exec(publishing);
  const readPostflight = await readSql('checks/recipe_read_access_postflight');
  const [{ rows: [readChecks] }] = (await db.exec(readPostflight)).filter(result => result.rows.length);
  for (const [name, passed] of Object.entries(readChecks)) assert.equal(passed, true, name);

  await db.query(`INSERT INTO public.recipes (id, user_id, name_ua, status, is_public, publish_at) VALUES
    (4, $1, 'Private bread', 'draft', false, null),
    (5, $1, 'Bread tomorrow', 'scheduled', true, now() + interval '1 day'),
    (6, $2, 'Soup today', 'scheduled', true, now() - interval '1 hour')`, [other, author]);
  await db.exec('INSERT INTO public.product_recipe VALUES (1, 21), (4, 22)');
  const authorName = async recipeId => (await db.query('SELECT public.get_public_recipe_author_name($1) AS name', [recipeId])).rows[0].name;
  const nameAvailable = async name => (await db.query('SELECT public.is_display_name_available($1) AS available', [name])).rows[0].available;
  const ingredientRecipes = async () => (await db.query('SELECT recipe_id FROM public.product_recipe ORDER BY recipe_id')).rows.map(row => row.recipe_id);

  await asRole('anon');
  assert.deepEqual((await db.query('SELECT id FROM public.profiles')).rows, []);
  assert.equal(await authorName(1), 'HomeCook');
  assert.equal(await authorName(4), null);
  assert.deepEqual(await ingredientRecipes(), [1]);
  console.log('PASS guests see an author name and ingredients only for a public recipe');

  await asRole('authenticated', other);
  assert.deepEqual((await db.query('SELECT private_setting FROM public.profiles')).rows, [{ private_setting: 'other setting' }]);
  assert.equal(await nameAvailable('homeCOOK'), false);
  assert.equal(await nameAvailable('Baker'), true);
  assert.equal(await nameAvailable('HomeCoo_'), true);
  assert.deepEqual((await db.query(`UPDATE public.profiles SET display_name = 'HomeBaker' WHERE id = $1 RETURNING display_name`, [other])).rows,
    [{ display_name: 'HomeBaker' }]);
  assert.deepEqual(await ingredientRecipes(), [1, 4]);
  console.log('PASS owners can read and edit their profile and see ingredients for their private recipe');

  await asRole('authenticated', author);
  assert.deepEqual(await ingredientRecipes(), [1]);
  await assert.rejects(db.query('SELECT public.publish_scheduled_recipes()'), { code: '42501' });
  await asRole('authenticated', admin);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public.profiles')).rows[0].count, 3);
  assert.deepEqual(await ingredientRecipes(), [1, 4]);
  assert.equal((await db.query('SELECT public.publish_scheduled_recipes() AS published')).rows[0].published, 1);
  assert.deepEqual((await db.query('SELECT id, status FROM public.recipes WHERE id IN (5, 6) ORDER BY id')).rows,
    [{ id: 5, status: 'scheduled' }, { id: 6, status: 'published' }]);
  await asRole('service_role');
  assert.equal((await db.query('SELECT public.publish_scheduled_recipes() AS published')).rows[0].published, 0);
  console.log('PASS admin access is preserved and scheduled publishing is limited to the approved roles');

  await db.exec('RESET ROLE');
  await db.exec(await readSql('migrations/20261212_1840_authorize_scheduled_recipe_publishing_rollback'));
  await db.exec(publishing);
  await db.exec(await readSql('migrations/20261212_1830_scope_recipe_ingredient_reads_rollback'));
  await db.exec(await readSql('migrations/20261212_1820_restrict_profile_reads_rollback'));
  await db.exec(await readSql('migrations/20261212_1810_public_recipe_author_and_nickname_rollback'));
  await db.exec(await readSql('migrations/20261213_1100_recipe_publication_restrictions_rollback'));
  await db.exec(await readSql('migrations/20261212_1800_recipe_write_boundary_rollback'));
  await db.exec(await readSql('migrations/20261213_1000_protect_profile_admin_role_rollback'));
  const { rows: [rolledBack] } = await db.query(`SELECT
    to_regprocedure('public.guard_recipe_client_write()') IS NULL AS guard_removed,
    to_regprocedure('public.guard_profile_admin_write()') IS NULL AS profile_guard_removed,
    to_regprocedure('public.guard_profile_publication_restrictions()') IS NULL
      AND to_regprocedure('public.guard_recipe_publication_restrictions()') IS NULL AS publication_guards_removed,
    count(*) FILTER (WHERE permissive = 'RESTRICTIVE')::int AS restrictive_policies
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'recipe_pending_updates'`);
  assert.deepEqual(rolledBack, {
    guard_removed: true, profile_guard_removed: true, publication_guards_removed: true, restrictive_policies: 0,
  });
  assert.deepEqual((await db.query('SELECT id, notes FROM public.recipes WHERE id = 1')).rows, [{ id: 1, notes: 'Serve warm' }]);
  console.log('PASS rollback removes only the migration objects');
} finally {
  await db.close();
}
