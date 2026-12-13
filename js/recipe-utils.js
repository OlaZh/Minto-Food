import { getLang } from './storage.js';

export function getRecipeDisplayName(recipe, lang = getLang()) {
  if (!recipe) return '';

  if (lang === 'pl' && recipe.name_pl) return recipe.name_pl;
  if (lang === 'en' && recipe.name_en) return recipe.name_en;

  return recipe.name_ua || recipe.name_en || recipe.name_pl || recipe.name || '';
}

export async function getRecipeAuthorName(client, recipe, viewerId) {
  const assignedName = recipe.author_profile?.display_name?.trim();
  if (assignedName) return assignedName;
  if (!recipe.user_id || recipe.entry_type === 'saved') return null;

  if (recipe.user_id === viewerId) {
    const { data } = await client.from('profiles').select('display_name, full_name').eq('id', viewerId).maybeSingle();
    return data?.display_name?.trim() || data?.full_name?.trim() || null;
  }

  if (recipe.is_public !== true || recipe.status !== 'published') return null;
  const { data } = await client.rpc('get_public_recipe_author_name', { p_recipe_id: recipe.id });
  return typeof data === 'string' ? data.trim() || null : null;
}

export function getRecipeDisplayIngredients(recipe, lang = getLang()) {
  if (!recipe) return '';

  if (lang === 'pl' && recipe.ingredients_pl?.trim()) return recipe.ingredients_pl;
  if (lang === 'en' && recipe.ingredients_en?.trim()) return recipe.ingredients_en;

  return recipe.ingredients || '';
}

export function getRecipeDisplaySteps(recipe, lang = getLang()) {
  if (!recipe) return '';

  if (lang === 'pl' && recipe.steps_pl?.trim()) return recipe.steps_pl;
  if (lang === 'en' && recipe.steps_en?.trim()) return recipe.steps_en;

  return recipe.steps || '';
}
