// Real PostgreSQL cleanup + cron integration; Auth/Storage use isolated mocks.
// Run: node --no-warnings --test scripts/gdpr-auth-retry-check.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '../node_modules/.cache/recipe-media-qa/node_modules/@electric-sql/pglite/dist/index.js';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const migration = await readFile(new URL('../supabase/migrations/20261006_1000_gdpr_auth_retry.sql', import.meta.url), 'utf8');
const rollback = await readFile(new URL('../supabase/migrations/20261006_1000_gdpr_auth_retry_rollback.sql', import.meta.url), 'utf8');
const authorFix = await readFile(new URL('../supabase/migrations/20261006_1100_gdpr_recipe_author_fix.sql', import.meta.url), 'utf8');
const authorRollback = await readFile(new URL('../supabase/migrations/20261006_1100_gdpr_recipe_author_fix_rollback.sql', import.meta.url), 'utf8');
const reporterFix = await readFile(new URL('../supabase/migrations/20261006_1200_gdpr_reporter_fix.sql', import.meta.url), 'utf8');
const reporterRollback = await readFile(new URL('../supabase/migrations/20261006_1200_gdpr_reporter_fix_rollback.sql', import.meta.url), 'utf8');
const oldEnv = Object.fromEntries(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET'].map(key => [key, process.env[key]]));
Object.assign(process.env, { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key', CRON_SECRET: 'test-secret' });
let handler;
try { ({ default: handler } = await import('../api/cron/gdpr-hard-delete.js?retry-integration')); }
finally {
  for (const [key, value] of Object.entries(oldEnv)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

async function database(cascade = true) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE service_role; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE profiles(id uuid PRIMARY KEY REFERENCES auth.users(id) ${cascade ? 'ON DELETE CASCADE' : ''}, deletion_scheduled_for timestamptz);
    CREATE TABLE recipes(id integer PRIMARY KEY, user_id uuid, is_public boolean);
    CREATE TABLE cookbooks(id integer PRIMARY KEY,user_id uuid);
    CREATE TABLE cookbook_recipes(cookbook_id integer,recipe_id integer);
    CREATE TABLE recipe_ingredients_raw(recipe_id integer);
    CREATE TABLE recipe_reports(reporter_id uuid,resolved_by uuid);
    CREATE TABLE feature_flags(updated_by uuid);
    CREATE TABLE gdpr_requests(user_id uuid,type text,status text,completed_at timestamptz);
  `);
  for (const table of ['meals', 'water', 'week_meals', 'weight_records', 'user_activities', 'user_streaks', 'shopping_items', 'shopping_lists', 'recipe_pending_updates', 'recipe_ratings', 'api_rate_limits', 'scanned_product_corrections', 'scanned_product_name_corrections', 'user_profiles']) {
    await db.exec(`CREATE TABLE ${table}(user_id uuid)`);
  }
  await db.exec(migration);
  await db.exec(migration); // Reapplying does not modify data or fail.
  await db.exec(authorFix);
  await db.exec(authorFix);
  await db.exec(reporterFix);
  await db.exec(reporterFix);
  await db.query('INSERT INTO auth.users VALUES ($1),($2)', [owner, other]);
  await db.query("INSERT INTO profiles VALUES ($1,now()-interval '1 day'),($2,now()+interval '30 days')", [owner, other]);
  await db.query("INSERT INTO gdpr_requests(user_id,type,status) VALUES ($1,'delete','pending')", [owner]);
  await db.query('INSERT INTO recipes VALUES (1,$1,false),(2,$1,true),(3,$2,false)', [owner, other]);
  await db.exec('INSERT INTO recipe_ingredients_raw VALUES(1),(2),(3)');
  await db.query('INSERT INTO meals VALUES($1),($2)', [owner, other]);
  await db.query('INSERT INTO recipe_reports VALUES($1,NULL),($2,$1)', [owner, other]);
  return db;
}

for (const cascade of [true, false]) {
  test(`Auth failure preserves profile and retry cascades deletion (initial FK: ${cascade ? 'CASCADE' : 'NO ACTION'})`, async () => {
    const db = await database(cascade);
    const oldFetch = globalThis.fetch;
    let failAuth = true;
    const authCalls = [];
    globalThis.fetch = async (input, options) => {
      const url = new URL(input);
      const body = options.body ? JSON.parse(options.body) : null;
      const ok = rows => ({ ok: true, status: 200, json: async () => rows });
      if (url.pathname === '/rest/v1/profiles') {
        if (options.method === 'DELETE') {
          await db.query('DELETE FROM profiles WHERE id=$1 AND deletion_scheduled_for<=now()', [url.searchParams.get('id').slice(3)]);
          return { ok: true, status: 204 };
        }
        return ok((await db.query('SELECT id FROM profiles WHERE deletion_scheduled_for<=now()')).rows);
      }
      if (url.pathname.endsWith('/claim_recipe_source_cleanup')) return ok([]);
      if (url.pathname.endsWith('/hard_delete_user_data')) {
        const result = await db.query('SELECT hard_delete_user_data($1) AS result', [body.p_user_id]);
        return ok(result.rows[0].result);
      }
      if (url.pathname.startsWith('/auth/v1/admin/users/')) {
        const id = url.pathname.split('/').at(-1);
        authCalls.push(id);
        if (failAuth) return { ok: false, status: 503, text: async () => 'simulated Auth outage' };
        await db.query('DELETE FROM auth.users WHERE id=$1', [id]);
        assert.equal((await db.query('SELECT id FROM profiles WHERE id=$1', [id])).rows.length, 0);
        return ok({});
      }
      throw new Error(`Unexpected request ${url.pathname}`);
    };
    const run = async () => {
      const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
      await handler({ headers: { authorization: 'Bearer test-secret' } }, res);
      return res.body;
    };
    try {
      assert.equal((await run()).errors, 1);
      assert.equal((await db.query('SELECT id FROM profiles WHERE id=$1', [owner])).rows.length, 1);
      assert.equal((await db.query('SELECT id FROM auth.users WHERE id=$1', [owner])).rows.length, 1);
      assert.deepEqual((await db.query('SELECT id,user_id FROM recipes ORDER BY id')).rows,
        [{ id: 2, user_id: null }, { id: 3, user_id: other }]);
      assert.deepEqual((await db.query('SELECT recipe_id FROM recipe_ingredients_raw ORDER BY recipe_id')).rows, [{ recipe_id: 2 }, { recipe_id: 3 }]);
      assert.deepEqual((await db.query('SELECT reporter_id,resolved_by FROM recipe_reports')).rows, [{ reporter_id: other, resolved_by: null }]);
      failAuth = false;
      assert.equal((await run()).deleted, 1);
      assert.equal((await db.query('SELECT id FROM profiles WHERE id=$1', [owner])).rows.length, 0);
      assert.equal((await db.query('SELECT id FROM auth.users WHERE id=$1', [owner])).rows.length, 0);
      assert.deepEqual(authCalls, [owner, owner]);
      assert.equal((await run()).deleted, 0);
      assert.equal((await db.query('SELECT id FROM profiles WHERE id=$1', [other])).rows.length, 1);
    } finally { globalThis.fetch = oldFetch; await db.close(); }
  });
}

test('grace period and RPC access remain enforced; rollback restores the original function', async () => {
  const db = await database();
  try {
    await assert.rejects(db.query('SELECT hard_delete_user_data($1)', [other]), /Grace period/);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.query('SELECT public.hard_delete_user_data($1)', [owner]), /permission denied/);
    await db.exec('RESET ROLE');
    await db.exec(authorRollback);
    await db.exec(authorRollback);
    await assert.rejects(db.query('SELECT hard_delete_user_data($1)', [owner]), /column "author"/);
    assert.equal((await db.query('SELECT id FROM recipes WHERE id=1')).rows.length, 1);
    await db.exec(authorFix);
    await db.exec(reporterRollback);
    await db.exec(reporterRollback);
    await assert.rejects(db.query('SELECT hard_delete_user_data($1)', [owner]), /column "user_id"/);
    assert.equal((await db.query('SELECT id FROM recipes WHERE id=1')).rows.length, 1);
    await db.exec(reporterFix);
    await db.exec(rollback);
    await db.exec(rollback);
    await assert.rejects(db.query('DELETE FROM auth.users WHERE id=$1', [owner]), /profiles_id_fkey/);
    const definition = (await db.query("SELECT pg_get_functiondef('public.hard_delete_user_data(uuid)'::regprocedure) AS sql")).rows[0].sql;
    assert.ok(definition.includes('DELETE FROM profiles WHERE id = p_user_id'));
  } finally { await db.close(); }
});
