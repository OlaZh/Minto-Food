// Cross-app classification compatibility and real PostgreSQL migration/RPC checks.
// Uses the same local PGlite installation as saved-recipe-sql-check.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '../node_modules/.cache/recipe-media-qa/node_modules/@electric-sql/pglite/dist/index.js';
import { RECIPE_FILTER_GROUPS } from '../js/recipe-classification.js';
import {
  COOKING_METHODS, DISH_TYPES, MEAL_TYPES, RECIPE_TAG_CODES, readRecipeClassification,
  recipeClassificationLabels, recipeCookingMethodLabels,
} from '../js/recipe-classification-values.js';
import { generateRecipeTags } from '../admin-app/src/lib/auto-tags.ts';

let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
await check('four meals, sixteen dish types, nine methods and seventeen tags in three locales', () => {
  for (const [group, options, count] of [
    ['meal_types', MEAL_TYPES, 4], ['dish_types', DISH_TYPES, 16], ['cooking_methods', COOKING_METHODS, 9],
  ]) {
    const site = RECIPE_FILTER_GROUPS.find(item => item.id === group).options;
    assert.equal(new Set(site.map(option => option.value)).size, count);
    assert.deepEqual(site.map(option => [option.value, option.ua]), options.map(option => [option.value, option.ua ?? option.label]));
    assert.ok(site.every(option => option.ua && option.en && option.pl));
  }
  assert.equal(new Set(RECIPE_TAG_CODES).size, 17);
  assert.deepEqual(recipeClassificationLabels({ meal_types: ['snack'], dish_types: ['bakery'] }, 'pl'), ['Przekąska', 'Wypieki']);
  assert.deepEqual(recipeCookingMethodLabels({ cooking_methods: ['boiling', 'frying'] }, 'pl'), ['Gotowanie', 'Smażenie']);
  const ovenMethods = { cooking_methods: ['baking', 'bread_and_pastry_baking'] };
  assert.deepEqual(recipeCookingMethodLabels(ovenMethods, 'ua'), ['Запікання', 'Випікання']);
  assert.deepEqual(recipeCookingMethodLabels(ovenMethods, 'en'), ['Roasting', 'Baking']);
  assert.deepEqual(recipeCookingMethodLabels(ovenMethods, 'pl'), ['Pieczenie potraw', 'Pieczenie ciast i pieczywa']);
});
await check('legacy drafts support both sources and do not repopulate explicitly cleared values', () => {
  assert.deepEqual(readRecipeClassification({ category: 'dessert', type: 'casserole', cooking_method: 'boiling' }), {
    meal_types: [], dish_types: ['casserole', 'dessert'], cooking_methods: ['boiling'],
  });
  assert.deepEqual(readRecipeClassification({
    category: 'dinner', type: 'smoothie', cooking_method: 'frying',
    meal_types: [], dish_types: [], cooking_methods: [],
  }), {
    meal_types: [], dish_types: [], cooking_methods: [],
  });
});
await check('automatic dietary suggestions use the tag codes understood by the catalogue', () => {
  const tags = generateRecipeTags([{ product_id: 1, product_name: 'chicken', quantity: 100, unit: 'g' }], ['lunch'], ['salad'], ['bread_and_pastry_baking', 'frying']);
  assert.ok(tags.includes('high_protein'));
  assert.ok(tags.includes('low_carb'));
  assert.ok(tags.includes('gluten_free'));
  assert.ok(!tags.includes('vegetarian'));
  assert.ok(tags.includes('baked') && tags.includes('fried'));
});

const db = new PGlite();
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const admin = '33333333-3333-4333-8333-333333333333';
const sql = await readFile(new URL('../supabase/migrations/20260929_1100_recipe_classification.sql', import.meta.url), 'utf8');
const rollback = await readFile(new URL('../supabase/migrations/20260929_1100_recipe_classification_rollback.sql', import.meta.url), 'utf8');
const baseline = await readFile(new URL('../supabase/migrations/20260724_1000_image_moderation.sql', import.meta.url), 'utf8');
const oldRpc = baseline.slice(baseline.indexOf('CREATE OR REPLACE FUNCTION stage_recipe_update(')).split('\n$$;')[0] + '\n$$;';
const snapshot = () => db.query('SELECT id,category,type,cooking_method FROM recipes ORDER BY id').then(r => r.rows);
const rpc = (id, user, direct, pending = {}) => db.query('SELECT public.stage_recipe_update($1,$2,$3::jsonb,$4::jsonb)', [id, user, JSON.stringify(direct), JSON.stringify(pending)]);
const rpcPermissions = () => db.query(`SELECT
  has_function_privilege('anon', 'stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)', 'EXECUTE') AS anon,
  has_function_privilege('authenticated', 'stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)', 'EXECUTE') AS authenticated,
  has_function_privilege('service_role', 'stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)', 'EXECUTE') AS service`
).then(result => result.rows[0]);
const serviceOnly = { anon: false, authenticated: false, service: true };
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE recipes(id integer PRIMARY KEY,user_id uuid,name_ua text,kcal numeric,protein numeric,
      fat numeric,carbs numeric,fiber numeric,total_weight numeric,category text,type text,cooking_method text,
      ingredients text,steps text,is_public boolean,status text,has_pending_update boolean DEFAULT false,
      is_image_flagged boolean DEFAULT false,image_nsfw_score numeric,image_moderated_at timestamptz,deleted_at timestamptz,
      entry_type text NOT NULL DEFAULT 'manual',name_en text,image text);
    CREATE TABLE recipe_pending_updates(recipe_id integer,user_id uuid,changes jsonb);
    INSERT INTO recipes(id,user_id,category,type,cooking_method,name_ua,status) VALUES
      (1,'${owner}','ukrainian','soup','boiled','Original','published'),
      (2,'${owner}','salad',NULL,'raw',NULL,'draft'),
      (3,'${owner}','european','lunch','baked',NULL,'draft'),
      (4,'${owner}','dinner','lunch','slow_cooked',NULL,'draft'),
      (5,'${owner}','fit','main_course','frying',NULL,'draft'),
      (6,'${owner}','salad','soup','fresh',NULL,'draft');
  `);
  await db.exec(oldRpc);
  const before = await snapshot();
  const definition = (await db.query("SELECT pg_get_functiondef('stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'::regprocedure) AS body")).rows[0].body;
  await db.exec(sql);
  await check('migration separates cuisine, transfers salad and converts only exact method aliases', async () => {
    const rows = (await db.query('SELECT id,category,type,cooking_method,cuisine FROM recipes ORDER BY id')).rows;
    assert.deepEqual(rows[0], { id: 1, category: null, type: 'soup', cooking_method: 'boiling', cuisine: 'ukrainian' });
    assert.deepEqual(rows[1], { id: 2, category: null, type: 'salad', cooking_method: 'fresh', cuisine: null });
    assert.deepEqual(rows[2], { id: 3, category: 'lunch', type: null, cooking_method: 'baking', cuisine: 'european' });
    assert.equal(rows[3].type, 'lunch');
    assert.equal(rows[3].category, 'dinner');
    assert.equal(rows[3].cooking_method, 'slow_cooked');
    assert.equal(rows[4].category, 'fit');
    assert.equal(rows[5].type, 'soup');
    assert.equal(rows[5].category, 'salad');
  });
  await check('only the save service can execute the published-edit RPC', async () => {
    assert.deepEqual(await rpcPermissions(), serviceOnly);
    await db.exec(`SELECT set_config('request.jwt.claims','{"role":"service_role"}',false); SET ROLE service_role;`);
    await assert.rejects(rpc(1, other, { type: 'salad' }), /forbidden/);
  });
  await check('postflight identifies only unresolved legacy classifications', async () => {
    await db.exec('RESET ROLE;');
    const postflight = await readFile(new URL('../supabase/checks/recipe_classification_postflight.sql', import.meta.url), 'utf8');
    const [structure, unresolved] = await db.exec(postflight);
    assert.ok(Object.values(structure.rows[0]).every(value => value === true));
    assert.deepEqual(unresolved.rows.map(row => row.id), [4, 5, 6]);
    await db.exec('SET ROLE service_role;');
  });
  await check('published edit saves classification and stages text in the same transaction', async () => {
    await rpc(1, owner, { type: 'salad', cooking_method: 'fresh', cuisine: 'asian' }, { name_ua: 'Pending' });
    await db.exec('RESET ROLE;');
    const row = (await db.query('SELECT type,cooking_method,cuisine,name_ua,has_pending_update FROM recipes WHERE id=1')).rows[0];
    assert.deepEqual(row, { type: 'salad', cooking_method: 'fresh', cuisine: 'ukrainian', name_ua: 'Original', has_pending_update: true });
    assert.equal((await db.query('SELECT changes FROM recipe_pending_updates WHERE recipe_id=1')).rows[0].changes.name_ua, 'Pending');
    await db.exec('SET ROLE service_role;');
    await rpc(1, owner, {});
    await db.exec('RESET ROLE;');
    assert.equal((await db.query('SELECT type FROM recipes WHERE id=1')).rows[0].type, 'salad');
    await db.exec('SET ROLE service_role;');
    await rpc(1, owner, { type: null, cooking_method: null });
    await db.exec('RESET ROLE;');
    assert.deepEqual((await db.query('SELECT type,cooking_method FROM recipes WHERE id=1')).rows[0], { type: null, cooking_method: null });
  });
  await check('rollback refuses to overwrite classifications edited after migration', async () => {
    await assert.rejects(db.exec(rollback), /Classification changed/);
    await db.exec('ROLLBACK;');
    assert.equal((await db.query('SELECT cuisine FROM recipes WHERE id=1')).rows[0].cuisine, 'ukrainian');
  });
  await check('rollback restores original values and the original RPC without deleting recipes', async () => {
    await db.exec("UPDATE recipes SET type='soup',cooking_method='boiling' WHERE id=1;");
    await db.exec(rollback);
    assert.deepEqual(await snapshot(), before);
    assert.equal((await db.query("SELECT pg_get_functiondef('stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'::regprocedure) AS body")).rows[0].body, definition);
    await assert.rejects(db.query('SELECT cuisine FROM recipes'), /does not exist/);
  });

  await db.exec(sql.replaceAll('\n', '\r\n'));
  const readSql = path => readFile(new URL(`../supabase/${path}.sql`, import.meta.url), 'utf8');
  const columns = await readSql('migrations/20261129_1400_recipe_classification_columns');
  const backfill = await readSql('migrations/20261129_1405_recipe_classification_backfill');
  const revertBackfill = await readSql('migrations/20261129_1405_recipe_classification_backfill_rollback');
  const revertColumns = await readSql('migrations/20261129_1400_recipe_classification_columns_rollback');
  const classification = id => db.query('SELECT meal_types, dish_types FROM recipes WHERE id=$1', [id]).then(result => result.rows[0]);
  await db.exec(`
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid STABLE LANGUAGE sql AS
      $$SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    CREATE TABLE profiles(id uuid PRIMARY KEY, is_admin boolean NOT NULL);
    INSERT INTO profiles VALUES ('${admin}', true);
    CREATE TABLE tags(id serial PRIMARY KEY, code text UNIQUE, type text, name_ua text, name_en text, name_pl text, icon text, is_active boolean);
    CREATE TABLE recipe_tags(recipe_id bigint REFERENCES recipes, tag_id bigint REFERENCES tags, PRIMARY KEY(recipe_id, tag_id));
    CREATE TABLE product_recipe(recipe_id integer REFERENCES recipes, ingredient_id integer);
    INSERT INTO recipes(id,user_id,name_ua,category,type,status,is_public) VALUES
      (9,'${owner}','Яєчня','breakfast','omelet','published',true),
      (10,'${owner}','Сирна запіканка','dessert','casserole','published',true),
      (11,'${owner}','Чай з медом','drinks','smoothie','published',true),
      (12,'${owner}','Швидкий суп','fast','soup','published',true),
      (13,'${owner}','Сендвіч','no_power','sandwich','draft',false),
      (14,'${owner}','Хліб','bakery','','published',true),
      (15,'${owner}','Піца?','combo','dish','published',true),
      (16,'${owner}','Без класифікації','dessert','porridge','draft',false);
    INSERT INTO product_recipe VALUES (11,123);
    UPDATE recipes SET name_en='Tea with honey', image='tea.webp', kcal=42 WHERE id=11;
    ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
    ALTER TABLE recipe_tags ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON recipes, tags, recipe_tags, profiles TO anon, authenticated;
    GRANT INSERT ON recipe_tags TO authenticated;
    CREATE POLICY public_recipes ON recipes FOR SELECT TO anon, authenticated
      USING (status='published' AND is_public AND deleted_at IS NULL);
    CREATE POLICY own_recipes ON recipes FOR SELECT TO authenticated
      USING (user_id = auth.uid());
    CREATE POLICY admins_manage_recipe_tags ON recipe_tags FOR ALL
      USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin));
  `);
  await db.exec(await readSql('migrations/20260518_1400_tags_taxonomy'));
  await db.exec("INSERT INTO recipe_tags SELECT 13,id FROM tags WHERE code IN ('no_power','budget');");

  await check('preflight identifies uncertain classifications while leaving recipes intact', async () => {
    const original = await snapshot();
    const preflight = await db.exec(await readSql('preflight/20261129_recipe_classification_preflight'));
    const review = preflight.find(result => result.fields.some(field => field.name === 'unknown_type')).rows;
    assert.ok(review.some(row => row.id === 15 && row.unknown_category && row.unknown_type));
    assert.deepEqual(await snapshot(), original);
  });

  await db.exec(`
    CREATE FUNCTION fixture_regrant_stage_execute() RETURNS event_trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_event_trigger_ddl_commands()
        WHERE classid = 'pg_proc'::regclass
          AND objid = 'stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'::regprocedure
      ) THEN
        GRANT EXECUTE ON FUNCTION stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)
          TO anon, authenticated;
      END IF;
    END;
    $$;
    CREATE EVENT TRIGGER fixture_regrant_stage_execute ON ddl_command_end WHEN TAG IN ('CREATE FUNCTION')
      EXECUTE FUNCTION fixture_regrant_stage_execute();
  `);
  await check('schema migration rejects changed function code and rolls back its fields', async () => {
    const changed = columns.replace("RAISE EXCEPTION 'forbidden'", "RAISE EXCEPTION 'changed code'");
    assert.notEqual(changed, columns);
    await assert.rejects(db.exec(changed), /stage_recipe_update body differs after replacement/);
    await db.exec('ROLLBACK;');
    assert.deepEqual(await rpcPermissions(), serviceOnly);
    await assert.rejects(db.query('SELECT meal_types FROM recipes'), /does not exist/);
  });
  await check('schema migration accepts pasted formatting and restores service-only execution', async () => {
    const { rows } = await db.query(`SELECT md5(prosrc) AS digest FROM pg_proc
      WHERE oid = 'stage_recipe_update(integer,uuid,jsonb,jsonb,boolean,numeric)'::regprocedure`);
    assert.equal(rows[0].digest, '6895f5d47c64750c12b11e7be72f05e0');
    const pasted = columns.replace('DECLARE\n  v_owner uuid;', '\n\tDECLARE \n    v_owner uuid;  \t');
    assert.notEqual(pasted, columns);
    await db.exec(pasted.replaceAll('\n', '\r\n'));
    assert.deepEqual(await rpcPermissions(), serviceOnly);
  });
  await db.exec("UPDATE recipes SET meal_types='{}', dish_types='{}' WHERE id=16;");
  await check('backfill preserves both exact dish sources, explicit empty choices and existing relations', async () => {
    const original = await snapshot();
    await db.exec(backfill);
    assert.deepEqual(await classification(9), { meal_types: ['breakfast'], dish_types: ['egg_dishes'] });
    assert.deepEqual(await classification(10), { meal_types: [], dish_types: ['casserole', 'dessert'] });
    assert.deepEqual(await classification(11), { meal_types: [], dish_types: ['drinks'] });
    assert.deepEqual(await classification(14), { meal_types: [], dish_types: ['bakery'] });
    assert.deepEqual(await classification(15), { meal_types: [], dish_types: [] });
    assert.deepEqual(await classification(16), { meal_types: [], dish_types: [] });
    assert.deepEqual(await snapshot(), original);
    assert.deepEqual((await db.query('SELECT name_en,image,kcal FROM recipes WHERE id=11')).rows[0], {
      name_en: 'Tea with honey', image: 'tea.webp', kcal: '42',
    });
    assert.deepEqual((await db.query('SELECT ingredient_id FROM product_recipe WHERE recipe_id=11')).rows, [{ ingredient_id: 123 }]);
    assert.deepEqual((await db.query('SELECT recipe_id, code FROM recipe_tags JOIN tags ON tag_id=id ORDER BY recipe_id,code')).rows, [
      { recipe_id: 12, code: 'quick' }, { recipe_id: 13, code: 'budget' }, { recipe_id: 13, code: 'no_power' },
    ]);
    const checks = await db.exec(await readSql('checks/recipe_classification_v2_postflight'));
    assert.ok(checks.some(result => result.rows[0]?.classification_mismatches === 0));
    assert.ok(checks.some(result => result.rows[0]?.expected_public_tag_links === 1));
    assert.ok(checks.some(result => result.rows[0]?.visible_public_tag_links === 1));
    assert.ok(checks.some(result => result.rows[0]?.non_public_tag_links_as_anon === 0));
  });

  await check('tag links follow recipe access, and only admins can attach tags directly', async () => {
    await db.transaction(async tx => {
      await tx.exec(`
        UPDATE recipes SET deleted_at=now() WHERE id=14;
        UPDATE recipes SET is_public=false WHERE id=15;
        INSERT INTO recipe_tags SELECT 14,id FROM tags WHERE code='budget';
        INSERT INTO recipe_tags SELECT 15,id FROM tags WHERE code='quick';
        SET LOCAL ROLE anon;
      `);
      const visibleIds = async () => (await tx.query('SELECT DISTINCT recipe_id FROM recipe_tags ORDER BY recipe_id'))
        .rows.map(row => Number(row.recipe_id));
      assert.deepEqual(await visibleIds(), [12]);
      await tx.exec('SET LOCAL ROLE authenticated;');
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [owner]);
      assert.deepEqual(await visibleIds(), [12, 13, 15]);
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [other]);
      assert.deepEqual(await visibleIds(), [12]);
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [admin]);
      assert.deepEqual(await visibleIds(), [12, 13, 14, 15]);
      await tx.exec("INSERT INTO recipe_tags SELECT 11,id FROM tags WHERE code='budget';");
      assert.deepEqual(await visibleIds(), [11, 12, 13, 14, 15]);
      await tx.rollback();
    });

    await assert.rejects(db.transaction(async tx => {
      await tx.exec('SET LOCAL ROLE authenticated;');
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [owner]);
      await tx.exec("INSERT INTO recipe_tags SELECT 11,id FROM tags WHERE code='budget';");
    }), /row-level security policy/);
  });

  await check('meal and dish lists combine with an OR tag group without duplicates or private rows', async () => {
    await db.transaction(async tx => {
      await tx.exec(`
        UPDATE recipes SET meal_types='{breakfast,lunch}', dish_types='{soup,egg_dishes}' WHERE id=12;
        UPDATE recipes SET meal_types='{lunch}', dish_types='{soup}' WHERE id=13;
        INSERT INTO recipe_tags SELECT 12,id FROM tags WHERE code='budget';
        SET LOCAL ROLE anon;
      `);
      const { rows } = await tx.query(`
        SELECT r.id FROM recipes AS r
        WHERE r.meal_types && ARRAY['breakfast', 'lunch']
          AND r.dish_types && ARRAY['soup', 'egg_dishes']
          AND EXISTS (SELECT 1 FROM recipe_tags AS rt JOIN tags AS t ON t.id=rt.tag_id
                      WHERE rt.recipe_id=r.id AND t.code IN ('quick', 'budget'))
        ORDER BY r.id`);
      assert.deepEqual(rows, [{ id: 12 }]);
      assert.deepEqual((await tx.query('SELECT recipe_id FROM recipe_tags WHERE recipe_id=13')).rows, []);
      await tx.rollback();
    });
  });

  await check('published edits persist multiple selections and keep text changes in moderation', async () => {
    await db.exec('SET ROLE service_role;');
    await assert.rejects(rpc(10, other, { dish_types: ['pizza'] }), /forbidden/);
    await assert.rejects(rpc(10, owner, { dish_types: ['pizza','pizza'] }), /recipes_dish_types_valid/);
    await rpc(10, owner, { meal_types: ['breakfast','snack'], dish_types: ['dessert','casserole'] }, { steps: 'Review these steps' });
    await db.exec('RESET ROLE;');
    await db.exec(columns);
    await db.exec(backfill);
    assert.deepEqual(await classification(10), { meal_types: ['breakfast','snack'], dish_types: ['dessert','casserole'] });
    assert.equal((await db.query('SELECT changes FROM recipe_pending_updates WHERE recipe_id=10')).rows[0].changes.steps, 'Review these steps');
    await assert.rejects(db.exec(revertBackfill), /Preserve new data/);
    await db.exec("ROLLBACK; UPDATE recipes SET meal_types='{}', dish_types='{casserole,dessert}' WHERE id=10;");
  });

  await check('older forms still map exact legacy fields and cannot erase a newer multi-selection', async () => {
    await db.transaction(async tx => {
      await tx.exec(`
        INSERT INTO recipes(id,category,type) VALUES (21,'fast','pasta');
        UPDATE recipes SET category='lunch',type='omelet' WHERE id=21;
        UPDATE recipes SET meal_types='{breakfast,lunch}', dish_types='{pasta,egg_dishes}' WHERE id=21;
        UPDATE recipes SET category='no_power',type='smoothie' WHERE id=21;
        UPDATE recipes SET category='lunch' WHERE id=21;
        UPDATE recipes SET category='no_power' WHERE id=21;
        INSERT INTO recipes(id,entry_type,category,type) VALUES (22,'saved','fast','salad');
        INSERT INTO recipes(id,category,type,meal_types,dish_types) VALUES (23,NULL,NULL,'{snack}','{pizza,bakery}');
      `);
      const { rows } = await tx.query('SELECT id,meal_types,dish_types FROM recipes WHERE id>20 ORDER BY id');
      assert.deepEqual(rows, [
        { id: 21, meal_types: ['breakfast','lunch'], dish_types: ['pasta','egg_dishes'] },
        { id: 22, meal_types: [], dish_types: [] },
        { id: 23, meal_types: ['snack'], dish_types: ['pizza','bakery'] },
      ]);
      assert.deepEqual((await tx.query('SELECT code FROM tags JOIN recipe_tags ON tag_id=id WHERE recipe_id=21 ORDER BY code')).rows,
        [{ code: 'no_power' }, { code: 'quick' }]);
      await tx.rollback();
    });
  });

  const cookingMethods = await readSql('migrations/20261129_1830_recipe_cooking_methods');
  const revertCookingMethods = await readSql('migrations/20261129_1830_recipe_cooking_methods_rollback');
  const recipeMethods = async id => (await db.query(
    'SELECT cooking_method, cooking_methods FROM recipes WHERE id=$1', [id]
  )).rows[0];

  await check('cooking methods backfill preserves the original recipes, links and unknown scalar values', async () => {
    await db.exec("UPDATE recipes SET cooking_method='boiling' WHERE id=11; UPDATE recipes SET cooking_method='poaching' WHERE id=15;");
    const before = await snapshot();
    await db.exec(cookingMethods.replaceAll('\n', '\r\n'));
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await recipeMethods(11), { cooking_method: 'boiling', cooking_methods: ['boiling'] });
    assert.deepEqual(await recipeMethods(15), { cooking_method: 'poaching', cooking_methods: [] });
    assert.deepEqual(await rpcPermissions(), serviceOnly);
    await assert.rejects(db.exec(cookingMethods), /вже застосовано/);
    await db.exec('ROLLBACK;');
  });

  await check('new and older recipe writers preserve method choices through moderation', async () => {
    await db.exec("INSERT INTO recipes(id,cooking_method) VALUES (21,'baking'); UPDATE recipes SET cooking_method='soaking' WHERE id=21;");
    assert.deepEqual(await recipeMethods(21), { cooking_method: 'soaking', cooking_methods: ['soaking'] });
    await db.exec("INSERT INTO recipes(id,cooking_methods) VALUES (22,'{frying,stewing}');");
    assert.deepEqual(await recipeMethods(22), { cooking_method: 'frying', cooking_methods: ['frying','stewing'] });

    await db.exec('SET ROLE service_role;');
    await assert.rejects(rpc(10, owner, { cooking_methods: ['boiling','boiling'] }), /recipes_cooking_methods_valid/);
    await rpc(10, owner, { cooking_methods: ['boiling','frying'] }, { steps: 'Boil, then fry.' });
    await rpc(10, owner, { cooking_method: 'baking' });
    await db.exec('RESET ROLE;');
    assert.deepEqual(await recipeMethods(10), { cooking_method: 'boiling', cooking_methods: ['boiling','frying'] });
    assert.ok((await db.query(
      "SELECT 1 FROM recipe_pending_updates WHERE recipe_id=10 AND changes->>'steps'='Boil, then fry.'"
    )).rows.length);

    await assert.rejects(db.exec(revertCookingMethods), /збереження множинного вибору/);
    await db.exec("ROLLBACK; SET ROLE service_role;");
    await rpc(10, owner, { cooking_methods: [] });
    await db.exec('RESET ROLE;');
    assert.deepEqual(await recipeMethods(10), { cooking_method: null, cooking_methods: [] });
  });

  await check('bread and pastry baking has its own method and preserves existing oven classifications', async () => {
    const addBaking = await readSql('migrations/20261202_1400_recipe_bread_and_pastry_baking');
    const revertBaking = await readSql('migrations/20261202_1400_recipe_bread_and_pastry_baking_rollback');
    const recipeRows = async () => (await db.query('SELECT * FROM recipes ORDER BY id')).rows;
    const before = await recipeRows();
    await db.exec(addBaking);
    assert.deepEqual(await recipeRows(), before);
    assert.deepEqual(await rpcPermissions(), serviceOnly);

    await db.exec(`
      INSERT INTO recipes(id,cooking_methods) VALUES (23,'{bread_and_pastry_baking}');
      INSERT INTO recipes(id,cooking_method) VALUES (24,'baking');
    `);
    assert.deepEqual(await recipeMethods(23), { cooking_method: 'bread_and_pastry_baking', cooking_methods: ['bread_and_pastry_baking'] });
    assert.deepEqual(await recipeMethods(24), { cooking_method: 'baking', cooking_methods: ['baking'] });
    const matching = (await db.query(
      "SELECT id FROM recipes WHERE cooking_methods && ARRAY['bread_and_pastry_baking']"
    )).rows;
    assert.deepEqual(matching, [{ id: 23 }]);
    await assert.rejects(db.exec(revertBaking), /збереження рецептів із методом/);
    await db.exec('ROLLBACK; DELETE FROM recipes WHERE id IN (23,24);');
    await db.exec(revertBaking);
    assert.deepEqual(await recipeRows(), before);
    await assert.rejects(
      db.exec("INSERT INTO recipes(id,cooking_methods) VALUES (23,'{bread_and_pastry_baking}');"),
      /recipes_cooking_methods_valid/
    );
  });

  await check('methods filter recipes by any selected method and keep other groups and visibility in effect', async () => {
    await db.transaction(async tx => {
      await tx.exec(`
        UPDATE recipes SET meal_types='{breakfast}', cooking_methods='{frying,boiling}' WHERE id=12;
        UPDATE recipes SET meal_types='{breakfast}', cooking_methods='{frying}' WHERE id=13;
        SET LOCAL ROLE anon;
      `);
      const ids = async methods => (await tx.query(
        "SELECT id FROM recipes WHERE cooking_methods && $1::text[] AND meal_types && '{breakfast}' ORDER BY id",
        [methods]
      )).rows.map(row => row.id);
      assert.deepEqual(await ids(['boiling']), [12]);
      assert.deepEqual(await ids(['frying']), [12]);
      assert.deepEqual(await ids(['boiling','frying']), [12]);
      assert.deepEqual(await ids(['stewing']), []);
      await tx.rollback();
    });
    await db.exec("DELETE FROM recipes WHERE id IN (21,22);");
    await db.exec(revertCookingMethods);
    assert.deepEqual(await rpcPermissions(), serviceOnly);
    assert.equal((await db.query("SELECT cooking_method FROM recipes WHERE id=15")).rows[0].cooking_method, 'poaching');
    await assert.rejects(db.query('SELECT cooking_methods FROM recipes'), /does not exist/);
  });

  await check('two-phase rollback restores every original link and refuses to drop pre-backfill choices', async () => {
    await db.exec(revertBackfill);
    assert.deepEqual(await classification(9), { meal_types: null, dish_types: null });
    assert.deepEqual((await db.query('SELECT recipe_id FROM recipe_tags ORDER BY recipe_id')).rows, [{ recipe_id: 13 }, { recipe_id: 13 }]);
    assert.deepEqual((await db.query("SELECT policyname FROM pg_policies WHERE tablename='recipe_tags'")).rows,
      [{ policyname: 'admins_manage_recipe_tags' }]);
    await assert.rejects(db.exec(revertColumns), /New classification data exists/);
    await db.exec('ROLLBACK; UPDATE recipes SET meal_types=NULL, dish_types=NULL WHERE id=16;');
    await db.exec(revertColumns);
    assert.deepEqual(await rpcPermissions(), serviceOnly);
    await assert.rejects(db.query('SELECT meal_types FROM recipes'), /does not exist/);
  });
} finally { await db.close(); }
console.log(`${passed} checks passed`);
