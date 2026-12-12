// Privacy and data-integrity regressions for the GDPR export endpoint.
// Run: node --no-warnings --test scripts/gdpr-export-check.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const uid = 'aaaaaaaa-1111-2222-3333-444444444444';
const ratings = [{ user_id: uid, recipe_id: 42, rating: 5 }];
const limits = [{ id: 7, user_id: uid, bucket: 'recipe_create', occurred_at: '2026-10-06T10:00:00Z' }];
const ownedRecipes = [
  { id: 42, user_id: uid, deleted_at: null, ingredients: 'apple' },
  { id: 43, user_id: uid, deleted_at: '2026-10-01T10:00:00Z' },
];
const ownedBooks = [{ id: 10, user_id: uid }];
const fixtures = {
  recipes: ownedRecipes,
  cookbooks: ownedBooks,
  recipe_ratings: ratings,
  api_rate_limits: limits,
  recipe_reports: [{ id: 1, reporter_id: uid, recipe_id: 999 }],
  cookbook_recipes: [{ cookbook_id: 10, recipe_id: 999 }, { cookbook_id: 20, recipe_id: 42 }],
  recipe_ingredients_raw: [{ id: 1, recipe_id: 42, name: 'apple' }, { id: 2, recipe_id: 43, name: 'pear' }, { id: 3, recipe_id: 999, name: 'foreign' }],
  image_moderation_log: [{ id: 'image-log', user_id: uid, recipe_id: 42, provider: 'stub', nsfw_score: 0, decision: 'approved', overridden_at: null, created_at: '2026-10-06', raw: { private: true }, overridden_by: 'another-admin' }],
  recipe_sources: [{ id: 'source', recipe_id: 42, user_id: uid, source_url: 'https://example.test/original', files: [{ path: 'owner/source/photo.jpg' }], cover_path: 'owner/source/photo.jpg', created_at: '2026-10-06', retired_at: null, cleanup_paths: ['internal-path'], version: 2 }],
  admin_actions: [
    { id: 'profile-action', target_table: 'profiles', target_id: uid, action_type: 'ban', created_at: '2026-10-06', admin_id: 'admin', payload: { reason: 'internal' } },
    { id: 'recipe-action', target_table: 'recipes', target_id: '43', action_type: 'soft_delete', created_at: '2026-10-06', admin_id: 'admin', payload: { note: 'internal' } },
    { id: 'foreign-action', target_table: 'recipes', target_id: '999', action_type: 'approve' },
    { id: 'same-id-other-table', target_table: 'products', target_id: '42', action_type: 'edit' },
  ],
};
const previousEnv = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
};
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
let handler;
try {
  ({ default: handler } = await import('../api/gdpr-export.js'));
} finally {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function run({ authorization = 'Bearer owner-token', invalidToken = false, failedTable, emptyCollections = false } = {}) {
  const calls = [];
  const response = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    calls.push({ url, options });
    if (url.pathname === '/auth/v1/user') {
      assert.equal(options.headers.Authorization, authorization);
      return { ok: !invalidToken, json: async () => ({ id: uid, email: 'owner@example.test' }) };
    }
    if (options.method === 'POST') return { ok: true };
    const table = url.pathname.split('/').at(-1);
    // Service-role queries must be scoped to the authenticated owner,
    // even if a caller supplies another user_id in the request query.
    let rows = fixtures[table] || [];
    if (emptyCollections && (table === 'recipes' || table === 'cookbooks')) rows = [];
    if (table === 'cookbook_recipes' || table === 'recipe_ingredients_raw' || table === 'admin_actions') {
      const column = table === 'cookbook_recipes' ? 'cookbook_id' : table === 'recipe_ingredients_raw' ? 'recipe_id' : 'target_id';
      const filter = url.searchParams.get(column);
      let ids;
      if (filter?.startsWith('in.(')) ids = JSON.parse(`[${filter.slice(4, -1)}]`);
      else { assert.equal(filter, `eq.${uid}`); ids = [uid]; }
      const allowed = table === 'cookbook_recipes' ? ['10'] : table === 'admin_actions' && ids.includes(uid) ? [uid] : ['42', '43'];
      assert.ok(ids.length > 0 && ids.every(id => allowed.includes(id)));
      rows = rows.filter(row => ids.includes(String(row[column])));
      if (table === 'admin_actions') {
        const target = url.searchParams.get('target_table');
        assert.equal(target, ids.includes(uid) ? 'eq.profiles' : 'eq.recipes');
        rows = rows.filter(row => `eq.${row.target_table}` === target);
      }
    } else {
      const ownerColumn = table === 'profiles' ? 'id' : table === 'recipe_reports' ? 'reporter_id' : 'user_id';
      assert.equal(url.searchParams.get(ownerColumn), `eq.${uid}`);
    }
    const select = url.searchParams.get('select');
    if (select && select !== '*') {
      rows = rows.map(row => Object.fromEntries(select.split(',').map(key => [key, row[key]])));
    }
    if (table === failedTable) {
      return { ok: false, status: 503, text: async () => 'test query failure' };
    }
    return { ok: true, json: async () => rows };
  };
  try {
    await handler({ method: 'GET', headers: { authorization }, query: { user_id: 'another-user' } }, response);
    return { response, calls };
  } finally {
    globalThis.fetch = previousFetch;
  }
}

test('export includes both new sections scoped to the authenticated owner', async () => {
  const { response, calls } = await run();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.recipe_ratings, ratings);
  assert.deepEqual(response.body.api_rate_limits, limits);
  assert.deepEqual(response.body.recipe_reports, fixtures.recipe_reports);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.match(response.headers['Content-Disposition'], /mintofood-export-aaaaaaaa\.json/);
  const audit = calls.filter(call => call.options.method === 'POST');
  assert.equal(audit.length, 1);
  assert.equal(JSON.parse(audit[0].options.body).status, 'completed');
});

for (const failedTable of ['recipe_ratings', 'api_rate_limits', 'cookbook_recipes', 'recipe_ingredients_raw', 'image_moderation_log', 'admin_actions', 'recipe_sources']) {
  test(`${failedTable} failure returns an error instead of a partial export`, async () => {
    const { response, calls } = await run({ failedTable });
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, { error: 'Export failed. Please try again.' });
    const audit = calls.filter(call => call.options.method === 'POST');
    assert.equal(audit.length, 1);
    assert.equal(JSON.parse(audit[0].options.body).status, 'failed');
  });
}

test('approved related sections include archived data without foreign records or audit secrets', async () => {
  const { response, calls } = await run();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.recipes, ownedRecipes);
  assert.equal(calls.find(call => call.url.pathname.endsWith('/recipes')).url.searchParams.has('deleted_at'), false);
  assert.deepEqual(response.body.cookbook_recipes, [{ cookbook_id: 10, recipe_id: 999 }]);
  assert.deepEqual(response.body.recipe_ingredients_raw.map(row => row.recipe_id), [42, 43]);
  assert.deepEqual(response.body.admin_actions.map(row => row.id), ['profile-action', 'recipe-action']);
  for (const row of response.body.admin_actions) {
    assert.deepEqual(Object.keys(row).sort(), ['action_type', 'created_at', 'id', 'target_id', 'target_table']);
  }
  const moderation = response.body.image_moderation_log[0];
  assert.equal(moderation.decision, 'approved');
  assert.equal('raw' in moderation, false);
  assert.equal('overridden_by' in moderation, false);
  const source = response.body.recipe_sources[0];
  assert.equal(source.source_url, 'https://example.test/original');
  assert.deepEqual(source.files, fixtures.recipe_sources[0].files);
  assert.equal('cleanup_paths' in source, false);
  assert.equal('version' in source, false);
});

test('no owned books or recipes yields empty relations without unfiltered queries', async () => {
  const { response, calls } = await run({ emptyCollections: true });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.cookbook_recipes, []);
  assert.deepEqual(response.body.recipe_ingredients_raw, []);
  assert.equal(calls.some(call => call.url.pathname.endsWith('/cookbook_recipes') || call.url.pathname.endsWith('/recipe_ingredients_raw')), false);
  assert.deepEqual(response.body.admin_actions.map(row => row.id), ['profile-action']);
});

test('missing token cannot read any data', async () => {
  const { response, calls } = await run({ authorization: '' });
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 0);
});

test('invalid token cannot access service-role data queries', async () => {
  const { response, calls } = await run({ invalidToken: true });
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, '/auth/v1/user');
});
