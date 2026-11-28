import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import RecipeForm from '@/components/recipes/RecipeForm'
import type { IngredientRow, Recipe, RecipeAuthorProfile, Tag } from '@/lib/types'

type IngredientProductRow = {
  id: number
  name_ua: string | null
  name_en: string | null
}

type ProductRecipeRow = {
  ingredient_id: number
  amount: number
  unit: string | null
  product: IngredientProductRow | IngredientProductRow[] | null
}

type RecipeTagRow = {
  tag: Tag | Tag[] | null
}

function getIngredientProduct(value: ProductRecipeRow['product']): IngredientProductRow | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function getAuthorProfile(value: unknown): RecipeAuthorProfile | undefined {
  if (Array.isArray(value)) return value[0] as RecipeAuthorProfile | undefined
  return value as RecipeAuthorProfile | undefined
}

function getTag(value: RecipeTagRow['tag']): Tag | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

interface EditRecipePageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string | string[] }>
}

export default async function EditRecipePage({ params, searchParams }: EditRecipePageProps) {
  const { id } = await params
  const { from } = await searchParams
  const supabase = await createClient()

  const { data: recipe, error } = await supabase
    .from('recipes')
    .select(`
      *,
      author_profile:recipe_author_profiles(*)
    `)
    .eq('id', id)
    .is('deleted_at', null)
    .single()

  if (error || !recipe) notFound()

  const { data: rawIngredients } = await supabase
    .from('product_recipe')
    .select(`
      ingredient_id, amount, unit,
      product:products(id, name_ua, name_en)
    `)
    .eq('recipe_id', id)

  const { data: rawTags } = await supabase
    .from('recipe_tags')
    .select(`
      tag:tags(id, code, name_ua, name_en, name_pl)
    `)
    .eq('recipe_id', id)

  const ingredients: IngredientRow[] = (rawIngredients ?? []).map((row: ProductRecipeRow) => {
    const product = getIngredientProduct(row.product)

    return {
      product_id: row.ingredient_id,
      product_name: product?.name_ua || product?.name_en || '',
      quantity: row.amount,
      unit: row.unit ?? 'г',
    }
  })

  const normalizedRecipe: Recipe = {
    ...(recipe as Recipe),
    author_profile: getAuthorProfile((recipe as { author_profile?: unknown }).author_profile),
    tags: (rawTags ?? [])
      .map((row: RecipeTagRow) => getTag(row.tag))
      .filter((tag): tag is Tag => Boolean(tag)),
  }

  return <RecipeForm recipe={normalizedRecipe} initialIngredients={ingredients} fromModeration={from === 'moderation'} />
}
