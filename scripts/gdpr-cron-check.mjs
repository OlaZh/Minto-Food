// Security regression tests for api/cron/gdpr-hard-delete.js.
// Proves that the destructive endpoint fails closed before any Supabase call.
// Run: node --test scripts/gdpr-cron-check.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const handlerUrl = pathToFileURL(resolve(scriptDir, '../api/cron/gdpr-hard-delete.js')).href;

function mockResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function importHandler(name, env) {
  const previous = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    CRON_SECRET: process.env.CRON_SECRET,
  };

  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    const module = await import(`${handlerUrl}?test=${encodeURIComponent(name)}`);
    return module.default;
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function run(handler, authorization) {
  let fetchCalls = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalls++;
    return {
      ok: true,
      status: 200,
      json: async () => [],
      text: async () => '[]',
    };
  };

  try {
    const response = mockResponse();
    await handler({ headers: authorization ? { authorization } : {} }, response);
    return { response, fetchCalls };
  } finally {
    globalThis.fetch = previousFetch;
  }
}

test('missing CRON_SECRET fails closed before Supabase access', async () => {
  const handler = await importHandler('missing-secret', {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    CRON_SECRET: undefined,
  });
  const { response, fetchCalls } = await run(handler);

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, { error: 'Server misconfigured' });
  assert.equal(fetchCalls, 0);
});

test('missing Authorization is rejected before Supabase access', async () => {
  const handler = await importHandler('missing-auth', {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    CRON_SECRET: 'test-cron-secret',
  });
  const { response, fetchCalls } = await run(handler);

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { error: 'Unauthorized' });
  assert.equal(fetchCalls, 0);
});

test('wrong Bearer token is rejected before Supabase access', async () => {
  const handler = await importHandler('wrong-auth', {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    CRON_SECRET: 'test-cron-secret',
  });
  const { response, fetchCalls } = await run(handler, 'Bearer wrong-secret');

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { error: 'Unauthorized' });
  assert.equal(fetchCalls, 0);
});

test('correct Bearer token reaches the cron handler', async () => {
  const handler = await importHandler('correct-auth', {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    CRON_SECRET: 'test-cron-secret',
  });
  const { response, fetchCalls } = await run(handler, 'Bearer test-cron-secret');

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { deleted: 0, message: 'No users pending deletion' });
  assert.equal(fetchCalls, 2);
});

// Exercise the actual cron + cleanup helper together with isolated service mocks.
async function runDeletionScenario(name, failure = null) {
  const handler = await importHandler(name, {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    CRON_SECRET: 'test-cron-secret',
  });
  const events = [];
  const previousFetch = globalThis.fetch;
  let filesRemain = true;
  globalThis.fetch = async (input, options) => {
    const path = new URL(input).pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    const ok = data => ({ ok: true, status: 200, json: async () => data });
    const fail = () => ({ ok: false, status: 503, text: async () => 'simulated failure' });
    if (path === '/rest/v1/profiles') {
      if (options.method === 'DELETE') {
        const url = new URL(input);
        const id = url.searchParams.get('id').slice(3);
        assert.match(url.searchParams.get('deletion_scheduled_for'), /^lte\./);
        events.push(`delete-profile:${id}`);
        if (id === 'due-user' && failure === 'profile') return fail();
        return { ok: true, status: 204 };
      }
      events.push('due-users');
      return ok([{ id: 'due-user' }, { id: 'second-user' }]);
    }
    if (path.endsWith('/claim_recipe_source_cleanup')) {
      events.push(`claim:${body.p_user_id}`);
      return ok(body.p_user_id === 'due-user'
        ? [{ id: 'source', user_id: 'due-user', retired_at: '2026-10-06' }] : []);
    }
    if (path.includes('/object/list/')) {
      events.push('list');
      assert.equal(body.prefix, 'due-user/source');
      return ok(filesRemain ? [{ id: 'file', name: 'photo.jpg' }] : []);
    }
    if (path === '/storage/v1/object/recipe-sources') {
      events.push('delete-files');
      assert.deepEqual(body.prefixes, ['due-user/source/photo.jpg']);
      if (failure === 'storage') return fail();
      filesRemain = false;
      return ok([]);
    }
    if (path === '/rest/v1/recipe_sources') {
      assert.equal(filesRemain, false);
      events.push('delete-source-metadata');
      return { ok: true, status: 204 };
    }
    if (path.endsWith('/hard_delete_user_data')) {
      events.push(`delete-data:${body.p_user_id}`);
      if (body.p_user_id === 'due-user' && failure === 'data') return fail();
      return ok({ recipes_deleted: 1 });
    }
    if (path.startsWith('/auth/v1/admin/users/')) {
      assert.equal(options.method, 'DELETE');
      const userId = path.split('/').at(-1);
      events.push(`delete-auth:${userId}`);
      if (userId === 'due-user' && failure === 'auth-404') return { ok: false, status: 404 };
      return ok({});
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    const response = mockResponse();
    await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, response);
    return { response, events };
  } finally {
    globalThis.fetch = previousFetch;
  }
}

for (const failure of ['storage', 'data', 'profile', 'auth-404']) {
  test(`cleanup handles ${failure} without premature deletion or stopping other due users`, async () => {
    const { response, events } = await runDeletionScenario(failure, failure);
    assert.equal(response.body.errors, failure === 'auth-404' ? 0 : 1);
    assert.equal(response.body.deleted, failure === 'auth-404' ? 2 : 1);
    assert.ok(events.includes('delete-profile:second-user'));
    if (failure === 'storage') {
      assert.ok(!events.includes('delete-source-metadata'));
      assert.ok(!events.includes('delete-data:due-user'));
    }
    if (failure === 'storage' || failure === 'data') {
      assert.ok(!events.includes('delete-auth:due-user'));
      assert.ok(!events.includes('delete-profile:due-user'));
    }
    if (failure === 'profile' || failure === 'auth-404') {
      assert.ok(events.indexOf('delete-auth:due-user') < events.indexOf('delete-profile:due-user'));
    }
  });
}
