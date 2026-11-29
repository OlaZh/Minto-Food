'use server'

import { assertAdmin } from '@/lib/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import type { IngredientRow } from '@/lib/types'
import {
  legacyRecipeTag, recipeClassificationWritePayload, validRecipeClassification,
} from '@/lib/recipe-classification'
import { MINTO_FOOD_TEAM_AUTHOR } from '@/lib/recipe-authors'
import { isRecipeImageTooLarge, IMAGE_TOO_LARGE_MESSAGE } from '@/lib/recipe-image'

export interface RecipePayload {
  name_ua: string
  name_en?: string
  name_pl?: string
  short_desc?: string
  short_desc_en?: string
  short_desc_pl?: string
  ingredients?: string
  ingredients_en?: string
  ingredients_pl?: string
  steps?: string
  steps_en?: string
  steps_pl?: string
  type?: string | null
  category?: string | null
  meal_types?: string[]
  dish_types?: string[]
  cuisine?: string | null
  cooking_methods?: string[]
  cooking_method?: string | null
  difficulty?: string
  prep_time_min?: number
  cook_time_min?: number
  kcal?: number
  protein?: number
  fat?: number
  carbs?: number
  total_weight?: number
  yield_ratio?: number
  recipe_yield?: number
  status: 'draft' | 'scheduled' | 'published' | 'pending' | 'rejected'
  is_public?: boolean
  image?: string
  available_locales?: string[]
  publish_at?: string | null
  author_profile_id?: string | null
}

async function resolveAuthorProfileId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  authorId: string | null | undefined,
): Promise<{ id: string | null | undefined } | { error: string }> {
  if (authorId !== MINTO_FOOD_TEAM_AUTHOR.slug) return { id: authorId }

  const authors = supabase.from('recipe_author_profiles')
  const findTeam = () => authors.select('id').eq('slug', MINTO_FOOD_TEAM_AUTHOR.slug).maybeSingle()
  const { data: existing, error } = await findTeam()
  if (error) return { error: error.message }
  if (existing) return { id: existing.id }

  const { error: createError } = await authors.upsert(
    { ...MINTO_FOOD_TEAM_AUTHOR, is_virtual: true, is_editorial: true },
    { onConflict: 'slug', ignoreDuplicates: true },
  )
  if (createError) return { error: createError.message }
  revalidatePath('/authors')

  const { data: team, error: lookupError } = await findTeam()
  if (!team) return { error: lookupError?.message ?? 'Не вдалося знайти профіль команди Minto Food' }
  return { id: team.id }
}

export async function createRecipe(
  payload: RecipePayload,
  ingredients: IngredientRow[],
  selectedTagCodes: string[]
): Promise<{ id: string } | { error: string }> {
  const supabase = await createClient()
  await assertAdmin(supabase)

  if (isRecipeImageTooLarge(payload.image)) return { error: IMAGE_TOO_LARGE_MESSAGE }

  if (!validRecipeClassification(payload)) return { error: 'Некоректний прийом їжі, тип страви або спосіб приготування' }
  const fields = recipeClassificationWritePayload(payload, true)

  const author = await resolveAuthorProfileId(supabase, fields.author_profile_id || MINTO_FOOD_TEAM_AUTHOR.slug)
  if ('error' in author) return author

  const { data: recipe, error } = await supabase
    .from('recipes')
    .insert({ ...fields, author_profile_id: author.id, user_id: null })
    .select('id')
    .single()

  if (error || !recipe) return { error: error?.message ?? 'Insert failed' }

  await syncIngredients(recipe.id, ingredients)
  const legacyTag = legacyRecipeTag(fields.category)
  await syncTags(recipe.id, legacyTag ? [...selectedTagCodes, legacyTag] : selectedTagCodes)

  revalidatePath('/recipes')
  revalidatePath('/moderation')
  return { id: recipe.id }
}

export async function updateRecipe(
  id: string,
  payload: Partial<RecipePayload>,
  ingredients: IngredientRow[],
  selectedTagCodes: string[]
): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient()
  await assertAdmin(supabase)

  if (isRecipeImageTooLarge(payload.image)) return { error: IMAGE_TOO_LARGE_MESSAGE }

  if (!validRecipeClassification(payload)) return { error: 'Некоректний прийом їжі, тип страви або спосіб приготування' }
  const fields = recipeClassificationWritePayload(payload, false)

  const author = await resolveAuthorProfileId(supabase, fields.author_profile_id)
  if ('error' in author) return author

  const { error } = await supabase
    .from('recipes')
    .update({ ...fields, author_profile_id: author.id })
    .eq('id', id)

  if (error) return { error: error.message }

  await syncIngredients(id, ingredients)
  const legacyTag = legacyRecipeTag(fields.category)
  await syncTags(id, legacyTag ? [...selectedTagCodes, legacyTag] : selectedTagCodes)

  revalidatePath('/recipes')
  revalidatePath('/moderation')
  revalidatePath(`/recipes/${id}/edit`)
  return { ok: true }
}

async function syncIngredients(recipeId: string, ingredients: IngredientRow[]) {
  const supabase = await createClient()

  await supabase.from('product_recipe').delete().eq('recipe_id', recipeId)

  if (!ingredients.length) return

  const rows = ingredients
    .filter(ing => ing.product_id)
    .map(ing => ({
      recipe_id: recipeId,
      ingredient_id: ing.product_id,
      amount: ing.quantity,
      unit: ing.unit,
    }))

  if (rows.length) await supabase.from('product_recipe').insert(rows)
}

async function syncTags(
  recipeId: string,
  selectedTagCodes: string[]
) {
  const supabase = await createClient()
  const codes = [...new Set(selectedTagCodes.filter(Boolean))]

  if (!codes.length) {
    await supabase.from('recipe_tags').delete().eq('recipe_id', recipeId)
    return
  }

  const { data: tags } = await supabase
    .from('tags')
    .select('id, code')
    .in('code', codes)

  if (!tags?.length) {
    await supabase.from('recipe_tags').delete().eq('recipe_id', recipeId)
    return
  }

  await supabase.from('recipe_tags').delete().eq('recipe_id', recipeId)
  await supabase.from('recipe_tags').insert(
    tags.map(t => ({ recipe_id: recipeId, tag_id: t.id }))
  )
}

export async function deleteRecipe(id: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient()
  await assertAdmin(supabase)
  const { data, error } = await supabase
    .from('recipes')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) return { error: error.message }
  if (!data) return { error: 'Рецепт уже в архіві або недоступний.' }
  revalidatePath('/recipes')
  revalidatePath('/moderation')
  revalidatePath('/archive')
  return { ok: true }
}

export async function publishScheduledRecipes(): Promise<{ count: number } | { error: string }> {
  const supabase = await createClient()
  await assertAdmin(supabase)
  const { data, error } = await supabase.rpc('publish_scheduled_recipes')
  if (error) return { error: error.message }
  revalidatePath('/recipes')
  revalidatePath('/moderation')
  return { count: data ?? 0 }
}
