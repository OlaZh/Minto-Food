// Runtime behaviour test for api/save-recipe.js (Phase 18 image moderation).
// Mocks global.fetch to stand in for: Supabase auth, REST reads/writes, RPCs,
// and the Sightengine provider. Drives the handler end-to-end and asserts the
// OBSERVED behaviour of each branch — the class of check that static tools miss.
// Run: node scripts/save-recipe-check.mjs

import { pathToFileURL, fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

// Force the Sightengine provider ON so we exercise real scoring math, and set a
// low rate limit we can trip.
process.env.SIGHTENGINE_USER = 'u';
process.env.SIGHTENGINE_SECRET = 's';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc';
process.env.IMAGE_MOD_RATE_PER_HOUR = '2';

const __dir = dirname(fileURLToPath(import.meta.url));
const modUrl = pathToFileURL(resolve(__dir, '../api/save-recipe.js')).href;
const { default: handler } = await import(modUrl);

let scenario = {};
const calls = [];

// Programmable fetch mock. `scenario` controls provider score + reservation.
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  calls.push({ url: u, method: opts.method || 'GET', body: opts.body });
  const json = (o, headers = {}) => ({
    ok: true, status: 200,
    json: async () => o, text: async () => JSON.stringify(o),
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  });
  const fail = (status, body) => ({
    ok: false, status,
    json: async () => body, text: async () => JSON.stringify(body),
    headers: { get: () => null },
  });

  // Supabase auth: verify JWT → user
  if (u.includes('/auth/v1/user')) return json({ id: 'user-1', email: 'a@b.c' });

  // Sightengine
  if (u.includes('sightengine.com')) {
    return json({ status: 'success', nudity: { sexual_display: scenario.score ?? 0, none: 1 - (scenario.score ?? 0) } });
  }

  // RPC: recipe-create rate limit — scenario.rateLimited simulates the caller
  // being over the per-minute limit; scenario.rateLimitRpcFails simulates a
  // missing GRANT so we can prove the fail-open behaviour is observable.
  if (u.includes('/rpc/check_rate_limit')) {
    if (scenario.rateLimitRpcFails) return fail(403, { message: 'permission denied for function check_rate_limit' });
    return json(!scenario.rateLimited);
  }

  // RPC: reserve slot — scenario.reserveFails simulates a missing GRANT
  // (permission denied) so we can prove the fail-open behaviour is observable.
  if (u.includes('/rpc/reserve_moderation_slot')) {
    if (scenario.reserveFails) return fail(403, { message: 'permission denied for function reserve_moderation_slot' });
    return json(scenario.overLimit ? null : 'resv-1');
  }
  if (u.includes('/rpc/finalize_moderation_slot')) {
    if (scenario.finalizeFails) return fail(403, { message: 'permission denied for function finalize_moderation_slot' });
    return json(null);
  }
  if (u.includes('/rpc/stage_recipe_update')) {
    if (scenario.stageFails) return fail(403, { message: 'permission denied for function stage_recipe_update' });
    return json(null);
  }

  // REST: profiles (moderation flags)
  if (u.includes('/rest/v1/profiles')) return json([{ is_shadow_banned: false, ...scenario.profile }]);

  // REST: recipes GET (edit fetch) → return the "original"
  if (u.includes('/rest/v1/recipes?id=eq.') && (opts.method || 'GET') === 'GET') {
    return json([scenario.original ?? {}]);
  }
  // REST: recipes POST (create) / PATCH (edit) → echo back a saved row
  if (u.includes('/rest/v1/recipes')) {
    if (scenario.publicationRestrictedOnWrite) {
      return fail(403, { code: 'PT403', message: 'recipe_publication_restricted' });
    }
    const body = opts.body ? JSON.parse(opts.body) : {};
    const row = Array.isArray(body) ? body[0] : body;
    return json([{ id: 42, ...row }]);
  }
  // image_moderation_log insert
  if (u.includes('/rest/v1/image_moderation_log')) return json(null);

  return json(null);
};

function mockRes() {
  return {
    _status: 0, _json: null, _headers: {},
    status(c) { this._status = c; return this; },
    json(o) { this._json = o; return this; },
    setHeader(k, v) { this._headers[k] = v; },
  };
}

let passed = 0, failed = 0;
function assert(name, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const IMG = 'data:image/png;base64,' + 'A'.repeat(40);

// ── 1. Threshold actually works: high score → flagged ──
scenario = { score: 0.95 };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  assert('high score → flagged:true', res._json?.flagged === true, JSON.stringify(res._json));
  assert('high score → provider sightengine', res._json?.provider === 'sightengine', res._json?.provider);
}

// ── 2. Threshold: low score → not flagged ──
scenario = { score: 0.1 };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  assert('low score → flagged:false', res._json?.flagged === false, JSON.stringify(res._json));
}

// ── 3. Partial edits keep a moderated photo unless it is explicitly removed ──
const existingPhoto = {
  image: IMG, is_image_flagged: true, image_nsfw_score: 0.95,
  image_moderated_at: '2026-12-01T12:00:00.000Z',
};
for (const [status, image] of [
  ['draft', IMG], ['draft', undefined], ['pending', undefined], ['draft', ''], ['pending', null],
]) {
  scenario = { score: 0.95, original: { id: 42, user_id: 'user-1', status, ...existingPhoto } };
  calls.length = 0;
  const res = mockRes();
  await handler({
    method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Updated text', steps: 'Mix', ...(image === undefined ? {} : { image }) },
      editingRecipeId: 42, isPublicSubmission: status === 'pending' },
  }, res);
  const stored = { ...existingPhoto, ...res._json?.recipe };
  if (image === undefined || image === IMG) {
    assert(`${status} edit preserves the ${image === undefined ? 'omitted' : 'unchanged'} photo and moderation`,
      res._status === 200 && Object.entries(existingPhoto).every(([key, value]) => stored[key] === value));
    assert('retaining a photo needs no moderation slot or audit decision',
      res._json?.flagged === false &&
      !calls.some(c => /sightengine\.com|moderation_slot|image_moderation_log/.test(c.url)));
  } else {
    assert(`${status} edit explicitly removes a flagged photo (${JSON.stringify(image)})`,
      res._status === 200 && stored.image === image &&
      stored.is_image_flagged === false && stored.image_nsfw_score === null);
  }
}

// ── 4. imageIsNew bypass impossible: client can't say "not new" for a NEW photo ──
// (handler ignores any client imageIsNew; a create with a photo is always new)
scenario = { score: 0.95 };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true, imageIsNew: false } }, res);
  const providerCalled = calls.some(c => c.url.includes('sightengine.com'));
  assert('create with photo → provider CALLED despite imageIsNew:false', providerCalled);
  assert('create with photo → flagged:true (bypass closed)', res._json?.flagged === true);
}

// ── 5. Invalid image (malformed data URI) → 400, NOT stored ──
scenario = { score: 0 };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: 'data:image/png;base64,!!!!' }, editingRecipeId: null, isPublicSubmission: false } }, res);
  assert('invalid image → 400', res._status === 400, `status=${res._status}`);
  assert('invalid image → error invalid_image', res._json?.error === 'invalid_image', JSON.stringify(res._json));
  const wrote = calls.some(c => c.url.includes('/rest/v1/recipes') && c.method === 'POST');
  assert('invalid image → recipe NOT written', !wrote);
}

// ── 5b. Not-an-image (plain junk string) → 400, NOT stored ──
scenario = { score: 0 };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: 'not-an-image' }, editingRecipeId: null, isPublicSubmission: false } }, res);
  assert('junk-string image → 400', res._status === 400, `status=${res._status}`);
  const wrote = calls.some(c => c.url.includes('/rest/v1/recipes') && c.method === 'POST');
  assert('junk-string image → recipe NOT written', !wrote);
}

// ── 6. Create status: private → draft, public → pending ──
scenario = { score: 0.1 };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: false } }, res);
  assert('create private → status draft', res._json?.recipe?.status === 'draft', res._json?.recipe?.status);
}
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  assert('create public → status pending', res._json?.recipe?.status === 'pending', res._json?.recipe?.status);
}

// ── 7. Edit draft → public: status recomputed to pending ──
scenario = { score: 0.1, original: { id: 42, user_id: 'user-1', status: 'draft', image: IMG } };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: 42, isPublicSubmission: true } }, res);
  assert('edit draft→public → status pending', res._json?.recipe?.status === 'pending', JSON.stringify(res._json?.recipe?.status));
}

// ── 8. Rate limit: over limit → provider NOT called, queued (flagged) ──
scenario = { score: 0.1, overLimit: true };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  const providerCalled = calls.some(c => c.url.includes('sightengine.com'));
  assert('over rate limit → provider NOT called', !providerCalled);
  assert('over rate limit → flagged (queued)', res._json?.flagged === true, JSON.stringify(res._json));
  assert('over rate limit → provider rate_limited', res._json?.provider === 'rate_limited');
}

// ── 9. reserve RPC fails (missing GRANT) → fail-open: provider STILL called,
//       recipe saved. This documents the observable fail-open behaviour so a
//       future regression (e.g. accidental fail-closed) is caught. ──
scenario = { score: 0.1, reserveFails: true };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  const providerCalled = calls.some(c => c.url.includes('sightengine.com'));
  assert('reserve RPC fails → provider still called (fail-open)', providerCalled);
  assert('reserve RPC fails → recipe still saved (200)', res._status === 200, `status=${res._status}`);
}

// ── 10. published edit with NEW flagged photo → stage RPC called, recipe flagged ──
scenario = { score: 0.95, original: { id: 42, user_id: 'user-1', status: 'published', is_public: true, image: 'https://old/p.jpg', name_ua: 'Old' } };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Old', steps: 'boil', image: IMG }, editingRecipeId: 42, isPublicSubmission: true } }, res);
  const stageCalled = calls.some(c => c.url.includes('/rpc/stage_recipe_update'));
  assert('published edit, new photo → stage_recipe_update called', stageCalled);
  assert('published edit, new flagged photo → flagged:true', res._json?.flagged === true, JSON.stringify(res._json));
}

// ── 11. When stage_recipe_update RPC responds 403, the handler returns 500
//       (does NOT silently succeed). NOTE: this proves handler error-handling
//       only — the mock returns 403 on command; it does NOT read the SQL GRANT.
//       Verifying the grant itself requires running the migration on Postgres
//       (a live-DB E2E task, not this mock). ──
scenario = { score: 0.1, stageFails: true, original: { id: 42, user_id: 'user-1', status: 'published', is_public: true, image: 'https://old/p.jpg' } };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'New', steps: 'boil', image: IMG }, editingRecipeId: 42, isPublicSubmission: true } }, res);
  assert('stage RPC fails → 500 (grant protected)', res._status === 500, `status=${res._status}`);
}

// ── 12. finalize_moderation_slot fails → save still succeeds (finalize is
//       best-effort audit only). Documents that finalize is NOT save-critical. ──
scenario = { score: 0.1, finalizeFails: true };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  assert('finalize fails → save still 200 (best-effort audit)', res._status === 200, `status=${res._status}`);
}

// ── 13. Recipe-create rate limit: over limit → 429, recipe NOT written, no
//        moderation call spent on a rejected request. ──
scenario = { score: 0.1, rateLimited: true };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  assert('create over rate limit → 429', res._status === 429, `status=${res._status}`);
  assert('create over rate limit → error rate_limited', res._json?.error === 'rate_limited', JSON.stringify(res._json));
  const wrote = calls.some(c => c.url.includes('/rest/v1/recipes') && c.method === 'POST');
  assert('create over rate limit → recipe NOT written', !wrote);
  const providerCalled = calls.some(c => c.url.includes('sightengine.com'));
  assert('create over rate limit → moderation provider NOT called', !providerCalled);
}

// ── 14. Recipe-create rate limit does NOT apply to edits (only new recipes
//        count against the create limit). ──
scenario = { score: 0.1, rateLimited: true, original: { id: 42, user_id: 'user-1', status: 'draft', image: IMG } };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: 42, isPublicSubmission: false } }, res);
  assert('edit ignores create rate limit → 200', res._status === 200, `status=${res._status}`);
}

// ── 15. check_rate_limit RPC fails (missing GRANT) → fail-open: create still
//        succeeds. Documents the observable fail-open behaviour. ──
scenario = { score: 0.1, rateLimitRpcFails: true };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'X', steps: 'boil', image: IMG }, editingRecipeId: null, isPublicSubmission: true } }, res);
  assert('rate-limit RPC fails → create still succeeds (fail-open)', res._status === 200, `status=${res._status}`);
}

// Classification stays distinct, nullable, and restricted to user-editable fields.
scenario = {};
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Salad', category: 'lunch', type: 'salad', cooking_method: 'fresh', cuisine: 'ukrainian' }, isPublicSubmission: false } }, res);
  const recipe = res._json?.recipe;
  assert('create preserves category, dish type and method independently', res._status === 200 && recipe.category === 'lunch' && recipe.type === 'salad' && recipe.cooking_method === 'fresh');
  assert('user save cannot set admin-only cuisine', !('cuisine' in recipe));
}
{
  const res = mockRes();
  const meal_types = ['breakfast', 'snack'];
  const dish_types = ['casserole', 'dessert'];
  const cooking_methods = ['baking', 'bread_and_pastry_baking'];
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Запіканка', meal_types, dish_types, cooking_methods,
      category: 'dinner', type: 'soup', cooking_method: 'baking' }, isPublicSubmission: false } }, res);
  const recipe = res._json?.recipe;
  assert('create saves all classification lists with priority over legacy inputs', res._status === 200 &&
    recipe?.meal_types.join() === meal_types.join() && recipe?.dish_types.join() === dish_types.join() &&
    recipe?.cooking_methods.join() === cooking_methods.join() &&
    recipe?.category === null && recipe?.type === null && recipe?.cooking_method === null);
}
for (const invalid of [
  { meal_types: ['drinks'] }, { dish_types: ['pizza', 'pizza'] }, { dish_types: 'pizza' },
  { cooking_methods: ['boiling', 'boiling'] }, { cooking_methods: ['poaching'] }, { cooking_methods: null },
]) {
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Запіканка', ...invalid }, isPublicSubmission: false } }, res);
  assert(`invalid classification rejected (${JSON.stringify(invalid)})`, res._status === 400 &&
    res._json?.error === 'invalid_classification' && !calls.some(call => call.url.includes('/rest/v1/recipes')));
}
scenario = { original: { id: 42, user_id: 'user-1', status: 'draft', image: null } };
{
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Salad', type: null, cooking_method: null }, editingRecipeId: 42 } }, res);
  assert('draft edit can clear optional classification', res._status === 200 && res._json.recipe.type === null && res._json.recipe.cooking_method === null);
}
scenario = { original: { id: 42, user_id: 'user-1', status: 'published', name_ua: 'Salad', image: null } };
{
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Salad', steps: 'Mix', type: 'salad', cooking_method: null }, editingRecipeId: 42, isPublicSubmission: true } }, res);
  const rpc = JSON.parse(calls.find(call => call.url.includes('/rpc/stage_recipe_update'))?.body || '{}');
  assert('published edit sends nullable classification through the atomic RPC', res._status === 200 && rpc.p_direct.type === 'salad' && rpc.p_direct.cooking_method === null);
  calls.length = 0;
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Salad', steps: 'Mix' }, editingRecipeId: 42, isPublicSubmission: true } }, mockRes());
  const omitted = JSON.parse(calls.find(call => call.url.includes('/rpc/stage_recipe_update'))?.body || '{}');
  assert('older clients leave existing classification untouched', !('type' in omitted.p_direct) && !('cooking_method' in omitted.p_direct));
  calls.length = 0;
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Salad', steps: 'Mix', type: 'soup', meal_types: [], dish_types: ['salad', 'side_dish'],
      cooking_methods: ['frying', 'stewing'], cooking_method: 'baking' },
      editingRecipeId: 42, isPublicSubmission: true } }, mockRes());
  const updated = JSON.parse(calls.find(call => call.url.includes('/rpc/stage_recipe_update'))?.body || '{}');
  assert('published edit sends the classification lists through the atomic RPC',
    updated.p_direct?.meal_types.length === 0 && updated.p_direct?.dish_types.join() === 'salad,side_dish' &&
    updated.p_direct?.cooking_methods.join() === 'frying,stewing' &&
    !('type' in updated.p_direct) && !('cooking_method' in updated.p_direct));
}

// Inline photos: exact file-size boundary, including base64 padding, and no
// moderation-rate-limit bypass. Existing photos remain intact on text edits.
for (const extra of [0, 1, 2, 3]) {
  for (const overLimit of [false, true]) {
    scenario = { score: 0.1, overLimit };
    calls.length = 0;
    const image = 'data:image/jpeg;base64,' + Buffer.alloc(3 * 1024 * 1024 + extra).toString('base64');
    const res = mockRes();
    await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
      body: { recipe: { name_ua: 'Photo', steps: 'Mix', image }, isPublicSubmission: true, imageIsNew: false } }, res);
    const saved = calls.find(c => c.url.endsWith('/rest/v1/recipes') && c.method === 'POST');
    if (extra === 0) {
      assert(`3 MiB photo saves unchanged (moderation limit=${overLimit})`, res._status === 200 && JSON.parse(saved?.body || '{}').image === image);
    } else {
      assert(`3 MiB + ${extra} bytes rejected (moderation limit=${overLimit})`, res._status === 413 && res._json?.error === 'image_too_large');
      assert('oversized photo cannot write a recipe or spend a moderation call', !saved && !calls.some(c => c.url.includes('sightengine.com')));
    }
  }
}
{
  const image = 'data:image/jpeg;base64,' + Buffer.alloc(3 * 1024 * 1024 + 1).toString('base64');
  scenario = { original: { id: 42, user_id: 'user-1', status: 'draft', image } };
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' },
    body: { recipe: { name_ua: 'Updated text', image }, editingRecipeId: 42 } }, res);
  assert('unchanged legacy photo remains intact on text edits', res._status === 200 && res._json.recipe.image === image);
}

// Bans and freezes affect public submission, including the published-edit path.
for (const [label, profile, editingRecipeId] of [
  ['ban', { is_banned: true }, null],
  ['freeze', { freeze_until: new Date(Date.now() + 60_000).toISOString() }, 42],
]) {
  scenario = { profile, original: { id: 42, user_id: 'user-1', status: 'published' } };
  calls.length = 0;
  const res = mockRes();
  const request = { method: 'POST', headers: { authorization: 'Bearer x' }, body: {
    recipe: { name_ua: 'Porridge', steps: 'Stir', image: IMG }, editingRecipeId, isPublicSubmission: true,
  } };
  await handler(request, res);
  assert(`${label} blocks public saving before image moderation or any recipe write`,
    res._status === 403 && res._json?.error === 'recipe_publication_restricted' &&
    !calls.some(c => /reserve_moderation_slot|stage_recipe_update/.test(c.url) ||
      (c.method !== 'GET' && /\/rest\/v1\/recipes(?:\?|$)/.test(c.url))));

  calls.length = 0;
  const privateRes = mockRes();
  await handler({ ...request, body: { ...request.body, isPublicSubmission: false } }, privateRes);
  const write = calls.find(c => c.method === 'POST' && /\/rest\/v1\/(recipes|rpc\/stage_recipe_update)$/.test(c.url));
  const payload = JSON.parse(write?.body || '{}');
  const savedFields = editingRecipeId === null ? payload : payload.p_direct;
  assert(`${label} allows private saving`,
    privateRes._status === 200 && savedFields?.is_public === false && savedFields?.status === 'draft');
}
{
  scenario = { profile: { freeze_until: new Date(Date.now() - 60_000).toISOString() } };
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' }, body: {
    recipe: { name_ua: 'Soup', steps: 'Stir' }, isPublicSubmission: true,
  } }, res);
  assert('expired freeze allows a new public submission', res._status === 200 && res._json.recipe.status === 'pending');
}
{
  scenario = { publicationRestrictedOnWrite: true };
  calls.length = 0;
  const res = mockRes();
  await handler({ method: 'POST', headers: { authorization: 'Bearer x' }, body: {
    recipe: { name_ua: 'Soup', steps: 'Stir', image: IMG }, isPublicSubmission: true,
  } }, res);
  const finalization = JSON.parse(calls.find(c => c.url.endsWith('/finalize_moderation_slot'))?.body || '{}');
  assert('a restriction set during save returns 403 and closes the moderation reservation',
    res._status === 403 && res._json?.error === 'recipe_publication_restricted' &&
    finalization.p_recipe_id === null && finalization.p_decision === 'error');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
