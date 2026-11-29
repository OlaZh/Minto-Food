import { RECIPE_CLASSIFICATION_COLUMNS } from './recipe-classification-values.js';

const SEARCH_FIELDS = [
  'name_ua', 'name_en', 'name_pl',
  'ingredients', 'ingredients_en', 'ingredients_pl',
];
const SEARCH_CARD_FIELDS = [
  ...SEARCH_FIELDS, 'id', 'user_id', 'status', 'is_public', 'entry_type',
  RECIPE_CLASSIFICATION_COLUMNS, 'time_minutes', 'difficulty', 'total_weight', 'kcal',
  'has_pending_update', 'moderation_note',
].join(',');
const RECIPE_PAGE_SIZE = 500;
const MAX_ENCODED_SEARCH_TERM = 640;
const APOSTROPHES = "'’ʼ";

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordPattern(term, wordCharacters, apostrophes, complete = true) {
  const start = `(?:^|[^${wordCharacters}${apostrophes}]|(?:^|[^${wordCharacters}])[${apostrophes}])`;
  const end = `(?=$|[^${wordCharacters}${apostrophes}]|[${apostrophes}](?:$|[^${wordCharacters}]))`;
  return start + term + (complete ? end : '');
}

function escapePostgrestValue(text) {
  return text.replace(/[\\"]/g, '\\$&');
}

function toPostgresTerm(query) {
  let term = '';
  let encodedLength = 0;
  for (const character of query) {
    const decomposed = character.normalize('NFD');
    const literal = escapeRegex(character);
    let part = literal;
    if (character === "'") {
      part = `[${APOSTROPHES}]`;
    } else if (character !== decomposed) {
      part = `(?:${literal}|${escapeRegex(decomposed)})`;
    }

    // The pattern is repeated for each field in the URL. For a long phrase,
    // match its prefix in PostgreSQL and verify the whole phrase on the client.
    encodedLength += encodeURIComponent(escapePostgrestValue(part)).length;
    if (encodedLength > MAX_ENCODED_SEARCH_TERM) return { term, complete: false };
    term += part;
  }
  return { term, complete: true };
}

function normalizeSearchText(text) {
  return text.normalize('NFC').replace(/[’ʼ]/g, "'");
}

export function selectAccessibleRecipes(client, columns, userId) {
  const request = client.from('recipes').select(columns).is('deleted_at', null);
  if (userId) {
    return request.or(`and(status.eq.published,is_public.is.true),user_id.eq.${userId}`);
  }
  return request.eq('status', 'published').eq('is_public', true);
}

export function selectFilteredRecipes(client, columns, userId, filters = {}) {
  const tagIds = filters.tags;
  const selection = tagIds?.length ? `${columns},recipe_tags!inner(tag_id)` : columns;
  let request = selectAccessibleRecipes(client, selection, userId);
  for (const field of ['meal_types', 'dish_types']) {
    if (filters[field]?.length) request = request.overlaps(field, filters[field]);
  }
  if (filters.cooking_method?.length) request = request.in('cooking_method', filters.cooking_method);
  if (tagIds?.length) request = request.in('recipe_tags.tag_id', tagIds);
  return request;
}

export async function readRecipePages(select, signal) {
  const recipes = [];
  let lastId = null;
  while (!signal?.aborted) {
    let request = select().order('id').limit(RECIPE_PAGE_SIZE);
    if (lastId !== null) request = request.gt('id', lastId);
    if (signal) request = request.abortSignal(signal);

    const { data, error } = await request;
    if (error || signal?.aborted) return { error };
    const rows = data || [];
    recipes.push(...rows);
    if (rows.length < RECIPE_PAGE_SIZE) break;
    lastId = rows.at(-1).id;
  }
  return { data: recipes };
}

export async function searchRecipeCards(client, query, userId, signal, filters) {
  const normalized = normalizeSearchText(query);
  const { term, complete } = toPostgresTerm(normalized);
  const postgresPattern = wordPattern(term, '[:alnum:]\u0300-\u036f', APOSTROPHES, complete);
  const filter = SEARCH_FIELDS.map(column => `${column}.imatch."${escapePostgrestValue(postgresPattern)}"`).join(',');
  const wholeWord = new RegExp(wordPattern(escapeRegex(normalized), '\\p{L}\\p{M}\\p{N}', "'"), 'iu');
  const { data, error } = await readRecipePages(
    () => selectFilteredRecipes(client, SEARCH_CARD_FIELDS, userId, filters).or(filter),
    signal,
  );
  if (error || signal?.aborted) return { error };
  return { data: (data || []).filter(recipe => SEARCH_FIELDS.some(field => {
    const text = recipe[field];
    return text && wholeWord.test(normalizeSearchText(text));
  })) };
}
