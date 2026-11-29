'use client'

import { forwardRef, useEffect, useState } from 'react'
import { Select } from '@base-ui/react/select'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Calculator, Tags, Check, ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Separator } from '@/components/ui/separator'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog'

import AuthorForm from '@/components/authors/AuthorForm'
import ImageUpload from './ImageUpload'
import StepsEditor from './StepsEditor'
import IngredientBuilder from './IngredientBuilder'

import { createClient } from '@/lib/supabase/client'
import { createRecipe, deleteRecipe, updateRecipe } from '@/app/actions/recipes'
import { generateRecipeTags } from '@/lib/auto-tags'
import { calculateNutrition } from '@/lib/nutrition'
import { MINTO_FOOD_TEAM_AUTHOR, type RecipeAuthorOption } from '@/lib/recipe-authors'
import {
  COOKING_METHODS, DISH_TYPES, MEAL_TYPES, RECIPE_TAG_CODES, readRecipeClassification, unrecognizedCookingMethod,
} from '@/lib/recipe-classification'
import type {
  Recipe, IngredientRow, Product, Tag,
  RecipeStatus,
} from '@/lib/types'
import { RECIPE_CUISINES, DIFFICULTY_OPTIONS, LOCALES } from '@/lib/types'

interface RecipeFormProps {
  recipe?: Recipe
  initialIngredients?: IngredientRow[]
  fromModeration?: boolean
}

interface FormValues {
  name_ua: string
  name_en: string
  name_pl: string
  available_locales: string[]
  short_desc: string
  short_desc_en: string
  short_desc_pl: string
  ingredients: string
  ingredients_en: string
  ingredients_pl: string
  steps: string
  steps_en: string
  steps_pl: string
  dish_types: string[]
  meal_types: string[]
  cuisine: string
  cooking_methods: string[]
  difficulty: string
  prep_time_min: string
  cook_time_min: string
  kcal: string
  protein: string
  fat: string
  carbs: string
  total_weight: string
  yield_ratio: string
  recipe_yield: string
  status: RecipeStatus
  is_public: boolean
  image: string
  publish_at: string
  author_profile_id: string
}

function toNum(v: string) { return v ? parseFloat(v) : undefined }

function normalizeSavedSteps(value: string | null | undefined) {
  return (value ?? '')
    .split(/\\n|\r?\n/)
    .filter(step => step.trim())
    .join('\n')
}

export default function RecipeForm({ recipe, initialIngredients = [], fromModeration = false }: RecipeFormProps) {
  const router = useRouter()
  const isEdit = !!recipe
  const recipeTagCodes = recipe?.tags?.map(tag => tag.code) ?? []
  const legacyMethod = unrecognizedCookingMethod(recipe?.cooking_method)

  const [ingredients, setIngredients] = useState<IngredientRow[]>(initialIngredients)
  const [authors, setAuthors] = useState<RecipeAuthorOption[]>(recipe?.author_profile ? [recipe.author_profile] : [])
  const [authorDialogOpen, setAuthorDialogOpen] = useState(false)
  const [allTags, setAllTags] = useState<Tag[]>([])
  const [manualSelectedTagCodes, setManualSelectedTagCodes] = useState<string[] | null>(
    isEdit ? recipeTagCodes : null
  )
  const [saving, setSaving] = useState(false)
  const [imageReading, setImageReading] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const formBusy = saving || imageReading || deleting
  const teamAuthor = authors.find(author => author.slug === MINTO_FOOD_TEAM_AUTHOR.slug)

  const { register, control, handleSubmit, setValue } = useForm<FormValues>({
    defaultValues: {
      name_ua: recipe?.name_ua ?? '',
      name_en: recipe?.name_en ?? '',
      name_pl: recipe?.name_pl ?? '',
      available_locales: recipe?.available_locales ?? ['ua'],
      short_desc: recipe?.short_desc ?? '',
      short_desc_en: recipe?.short_desc_en ?? '',
      short_desc_pl: recipe?.short_desc_pl ?? '',
      ingredients: recipe?.ingredients ?? '',
      ingredients_en: recipe?.ingredients_en ?? '',
      ingredients_pl: recipe?.ingredients_pl ?? '',
      steps: normalizeSavedSteps(recipe?.steps),
      steps_en: normalizeSavedSteps(recipe?.steps_en),
      steps_pl: normalizeSavedSteps(recipe?.steps_pl),
      ...readRecipeClassification(recipe ?? {}),
      cuisine: recipe?.cuisine ?? '',
      difficulty: recipe?.difficulty ?? '',
      prep_time_min: recipe?.prep_time_min?.toString() ?? '',
      cook_time_min: recipe?.cook_time_min?.toString() ?? '',
      kcal: recipe?.kcal?.toString() ?? '',
      protein: recipe?.protein?.toString() ?? '',
      fat: recipe?.fat?.toString() ?? '',
      carbs: recipe?.carbs?.toString() ?? '',
      total_weight: recipe?.total_weight?.toString() ?? '',
      yield_ratio: recipe?.yield_ratio?.toString() ?? '',
      recipe_yield: recipe?.recipe_yield?.toString() ?? '',
      status: recipe?.status ?? 'draft',
      is_public: recipe?.is_public ?? true,
      image: recipe?.image ?? '',
      publish_at: recipe?.publish_at ? recipe.publish_at.slice(0, 16) : '',
      author_profile_id: recipe ? (recipe.author_profile_id ?? '') : MINTO_FOOD_TEAM_AUTHOR.slug,
    },
  })

  const watchedDishTypes = useWatch({ control, name: 'dish_types' })
  const watchedMealTypes = useWatch({ control, name: 'meal_types' })
  const watchedCookingMethods = useWatch({ control, name: 'cooking_methods' })
  const watchedStatus = useWatch({ control, name: 'status' })
  const watchedYieldRatio = useWatch({ control, name: 'yield_ratio' })

  // Load authors and tags
  useEffect(() => {
    async function load() {
      const supabase = createClient()
      const [{ data: authorRows, error: authorError }, { data: tagRows }] = await Promise.all([
        supabase
          .from('recipe_author_profiles')
          .select('id, display_name, slug')
          .order('display_name'),
        supabase
          .from('tags')
          .select('id, code, name_ua, name_en, name_pl')
          .eq('is_active', true)
          .in('code', RECIPE_TAG_CODES)
          .order('code'),
      ])
      if (authorRows) {
        const loadedIds = new Set(authorRows.map(author => author.id))
        setAuthors(current => [...authorRows, ...current.filter(author => !loadedIds.has(author.id))])
      }
      if (authorError) toast.error('Не вдалося завантажити список авторів')
      setAllTags(tagRows ?? [])
    }
    load()
  }, [])

  function selectNewAuthor(author: RecipeAuthorOption) {
    setAuthors(current => [...current.filter(existing => existing.id !== author.id), author])
    setValue('author_profile_id', author.id, { shouldDirty: true })
  }

  const suggestedTagCodes = generateRecipeTags(
    ingredients,
    watchedMealTypes,
    watchedDishTypes,
    watchedCookingMethods
  ).filter(code => allTags.some(tag => tag.code === code))
  const selectedTagCodes = manualSelectedTagCodes ?? suggestedTagCodes

  function toggleTag(code: string) {
    setManualSelectedTagCodes(
      selectedTagCodes.includes(code)
        ? selectedTagCodes.filter(currentCode => currentCode !== code)
        : [...selectedTagCodes, code]
    )
  }

  function applySuggestedTags() {
    setManualSelectedTagCodes(suggestedTagCodes)
  }

  function clearSelectedTags() {
    setManualSelectedTagCodes([])
  }

  function getTagLabel(code: string) {
    const tag = allTags.find(currentTag => currentTag.code === code)
    return tag?.name_ua || tag?.name_en || code
  }

  async function autoCalculate() {
    if (!ingredients.length) { toast.info('Спочатку додайте інгредієнти'); return }

    const yieldRatio = toNum(watchedYieldRatio)
    if (!yieldRatio || yieldRatio <= 0) {
      toast.error('Щоб розрахувати КБЖУ, спочатку вкажіть коефіцієнт виходу більше 0')
      return
    }

    const supabase = createClient()
    const ids = ingredients.map(i => i.product_id).filter(Boolean)
    const { data: products } = await supabase
      .from('products')
      .select('id, kcal, protein, fat, carbs')
      .in('id', ids)

    if (!products) return
    const productMap = new Map(products.map(p => [p.id, p]))

    const withProducts = ingredients.map(ing => ({
      ...ing,
      product: productMap.get(ing.product_id) as Product,
    })).filter(ing => ing.product)

    const result = calculateNutrition(withProducts, yieldRatio)

    setValue('kcal', result.kcal.toString())
    setValue('protein', result.protein.toString())
    setValue('fat', result.fat.toString())
    setValue('carbs', result.carbs.toString())
    setValue('total_weight', result.total_weight.toString())
    setValue('yield_ratio', result.yield_ratio.toString())
    toast.success('Нутрієнти перераховано')
  }

  async function onSubmit(data: FormValues) {
    if (formBusy) return
    if (!data.name_ua.trim()) { toast.error('Назва (UA) обовʼязкова'); return }
    if (ingredients.some(i => !i.product_id)) {
      toast.error('Деякі інгредієнти не мають продукту'); return
    }

    if (data.yield_ratio.trim() !== '' && !(toNum(data.yield_ratio)! > 0)) {
      toast.error('Коефіцієнт виходу має бути більшим за 0')
      return
    }

    setSaving(true)
    try {
      const payload = {
        name_ua: data.name_ua,
        name_en: data.name_en || undefined,
        name_pl: data.name_pl || undefined,
        short_desc: data.short_desc || undefined,
        short_desc_en: data.short_desc_en || undefined,
        short_desc_pl: data.short_desc_pl || undefined,
        ingredients: data.ingredients,
        ingredients_en: data.ingredients_en,
        ingredients_pl: data.ingredients_pl,
        steps: data.steps || undefined,
        steps_en: data.steps_en || undefined,
        steps_pl: data.steps_pl || undefined,
        dish_types: data.dish_types,
        meal_types: data.meal_types,
        cuisine: data.cuisine || null,
        cooking_methods: data.cooking_methods,
        difficulty: data.difficulty || undefined,
        prep_time_min: toNum(data.prep_time_min),
        cook_time_min: toNum(data.cook_time_min),
        kcal: toNum(data.kcal),
        protein: toNum(data.protein),
        fat: toNum(data.fat),
        carbs: toNum(data.carbs),
        total_weight: toNum(data.total_weight),
        yield_ratio: toNum(data.yield_ratio),
        recipe_yield: toNum(data.recipe_yield),
        status: data.status,
        is_public: data.is_public,
        image: isEdit && data.image === recipe.image ? undefined : data.image || undefined,
        available_locales: data.available_locales,
        publish_at: data.publish_at ? new Date(data.publish_at).toISOString() : null,
        author_profile_id: data.author_profile_id || null,
      }

      const result = isEdit
        ? await updateRecipe(recipe.id, payload, ingredients, selectedTagCodes)
        : await createRecipe(payload, ingredients, selectedTagCodes)

      if ('error' in result) {
        toast.error(result.error)
      } else {
        toast.success(isEdit ? 'Рецепт оновлено' : 'Рецепт створено')
        router.push('/recipes')
      }
    } catch {
      toast.error('Не вдалося зберегти рецепт. Спробуйте ще раз.')
    } finally {
      setSaving(false)
    }
  }

  async function archiveRecipe() {
    if (!recipe || formBusy) return
    setDeleting(true)
    try {
      const result = await deleteRecipe(recipe.id)
      if ('error' in result) {
        toast.error(result.error)
        return
      }
      setDeleteDialogOpen(false)
      toast.success('Рецепт переміщено в архів')
      router.replace('/moderation')
    } catch {
      toast.error('Не вдалося видалити рецепт. Спробуйте ще раз.')
    } finally {
      setDeleting(false)
    }
  }

  const recipeForm = (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-8 py-4 border-b border-gray-200 bg-white sticky top-0 z-10">
        <div>
          <h1 className="text-lg font-semibold">{isEdit ? 'Редагувати рецепт' : 'Новий рецепт'}</h1>
          {isEdit && <p className="text-xs text-gray-400 mt-0.5">ID: {recipe.id}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isEdit && fromModeration && (
            <Dialog open={deleteDialogOpen} onOpenChange={open => { if (!deleting) setDeleteDialogOpen(open) }}>
              <DialogTrigger render={
                <Button type="button" variant="destructive" size="sm" disabled={formBusy}>Видалити</Button>
              } />
              <DialogContent showCloseButton={false}>
                <DialogHeader>
                  <DialogTitle>Видалити рецепт?</DialogTitle>
                  <DialogDescription>Рецепт буде переміщено в архів. Там його можна відновити.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button type="button" variant="outline" size="sm" disabled={deleting} onClick={() => setDeleteDialogOpen(false)}>
                    Скасувати
                  </Button>
                  <Button type="button" variant="destructive" size="sm" disabled={formBusy} onClick={archiveRecipe}>
                    {deleting ? 'Видаляємо…' : 'Видалити'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          <Button type="button" variant="outline" size="sm" disabled={deleting} onClick={() => router.back()}>
            Скасувати
          </Button>
          <Button type="submit" size="sm" disabled={formBusy}>
            {saving && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            {isEdit ? 'Зберегти' : 'Створити'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_320px] gap-0">
        {/* LEFT COLUMN */}
        <div className="px-8 py-6 space-y-8 border-r border-gray-200 overflow-y-auto">

          {/* === GENERAL === */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Загальне</h2>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="name_ua" className="text-xs">Назва (UA) *</Label>
                <Input id="name_ua" {...register('name_ua', { required: true })} className="h-9 text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="name_en" className="text-xs">Name (EN)</Label>
                <Input id="name_en" {...register('name_en')} className="h-9 text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="name_pl" className="text-xs">Nazwa (PL)</Label>
                <Input id="name_pl" {...register('name_pl')} className="h-9 text-sm" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <ClassificationField
                label="Тип страви"
                options={DISH_TYPES}
                selected={watchedDishTypes}
                onChange={values => setValue('dish_types', values, { shouldDirty: true })}
              />
              <ClassificationField
                label="Прийом їжі"
                options={MEAL_TYPES}
                selected={watchedMealTypes}
                onChange={values => setValue('meal_types', values, { shouldDirty: true })}
              />
              <ClassificationField
                label="Метод приготування"
                options={COOKING_METHODS}
                selected={watchedCookingMethods}
                legacyValue={legacyMethod}
                onChange={values => setValue('cooking_methods', values, { shouldDirty: true })}
              />
            </div>

            <SelectField
              label="Кухня"
              id="cuisine"
              options={RECIPE_CUISINES}
              {...register('cuisine')}
            />

            <div className="grid grid-cols-3 gap-3">
              <SelectField
                label="Складність"
                id="difficulty"
                options={DIFFICULTY_OPTIONS}
                {...register('difficulty')}
              />
              <div className="space-y-1.5">
                <Label htmlFor="prep_time_min" className="text-xs">Підготовка (хв)</Label>
                <Input id="prep_time_min" type="number" min={0} {...register('prep_time_min')} className="h-9 text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cook_time_min" className="text-xs">Приготування (хв)</Label>
                <Input id="cook_time_min" type="number" min={0} {...register('cook_time_min')} className="h-9 text-sm" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Доступні локалі</Label>
              <Controller
                name="available_locales"
                control={control}
                render={({ field }) => (
                  <div className="flex gap-4">
                    {LOCALES.map(loc => (
                      <label key={loc.value} className="flex items-center gap-1.5 cursor-pointer text-sm">
                        <Checkbox
                          checked={field.value.includes(loc.value)}
                          onCheckedChange={checked => {
                            if (checked) field.onChange([...field.value, loc.value])
                            else field.onChange(field.value.filter((v: string) => v !== loc.value))
                          }}
                        />
                        {loc.label}
                      </label>
                    ))}
                  </div>
                )}
              />
            </div>
          </section>

          <Separator />

          {/* === DESCRIPTIONS === */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Описи</h2>
            <Tabs defaultValue="ua">
              <TabsList className="h-8">
                <TabsTrigger value="ua" className="text-xs h-7">UA</TabsTrigger>
                <TabsTrigger value="en" className="text-xs h-7">EN</TabsTrigger>
                <TabsTrigger value="pl" className="text-xs h-7">PL</TabsTrigger>
              </TabsList>
              <TabsContent value="ua" className="mt-3">
                <Textarea {...register('short_desc')} placeholder="Короткий опис (UA)..." rows={2} className="text-sm resize-none" />
              </TabsContent>
              <TabsContent value="en" className="mt-3">
                <Textarea {...register('short_desc_en')} placeholder="Short description (EN)..." rows={2} className="text-sm resize-none" />
              </TabsContent>
              <TabsContent value="pl" className="mt-3">
                <Textarea {...register('short_desc_pl')} placeholder="Krótki opis (PL)..." rows={2} className="text-sm resize-none" />
              </TabsContent>
            </Tabs>
          </section>

          <Separator />

          {/* === INGREDIENTS === */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Інгредієнти</h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={autoCalculate}
                className="h-7 text-xs"
              >
                <Calculator className="h-3 w-3 mr-1" />
                Розрахувати КБЖУ
              </Button>
            </div>
            <Tabs defaultValue="ua">
              <TabsList className="h-8">
                <TabsTrigger value="ua" className="text-xs h-7">UA</TabsTrigger>
                <TabsTrigger value="en" className="text-xs h-7">EN</TabsTrigger>
                <TabsTrigger value="pl" className="text-xs h-7">PL</TabsTrigger>
              </TabsList>
              <TabsContent value="ua" className="mt-3">
                <div className="text-xs text-gray-400 flex gap-4 font-medium px-8 mb-3">
                  <span className="flex-1">Продукт</span>
                  <span className="w-20 text-center">Кількість</span>
                  <span className="w-20 text-center">Одиниця</span>
                  <span className="w-8" />
                </div>
                <Controller
                  name="ingredients"
                  control={control}
                  render={({ field }) => (
                    <IngredientBuilder
                      value={ingredients}
                      onChange={setIngredients}
                      bulkText={field.value}
                      onBulkTextChange={field.onChange}
                    />
                  )}
                />
              </TabsContent>
              <TabsContent value="en" className="mt-3">
                <Textarea {...register('ingredients_en')} aria-label="Інгредієнти (EN)" rows={6} className="min-h-[132px] resize-y" />
              </TabsContent>
              <TabsContent value="pl" className="mt-3">
                <Textarea {...register('ingredients_pl')} aria-label="Інгредієнти (PL)" rows={6} className="min-h-[132px] resize-y" />
              </TabsContent>
            </Tabs>
          </section>

          <Separator />

          {/* === STEPS === */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Кроки приготування</h2>
            <Tabs defaultValue="ua">
              <TabsList className="h-8">
                <TabsTrigger value="ua" className="text-xs h-7">UA</TabsTrigger>
                <TabsTrigger value="en" className="text-xs h-7">EN</TabsTrigger>
                <TabsTrigger value="pl" className="text-xs h-7">PL</TabsTrigger>
              </TabsList>
              <TabsContent value="ua" className="mt-3">
                <Controller
                  name="steps"
                  control={control}
                  render={({ field }) => (
                    <StepsEditor label="" value={field.value} onChange={field.onChange} />
                  )}
                />
              </TabsContent>
              <TabsContent value="en" className="mt-3">
                <Controller
                  name="steps_en"
                  control={control}
                  render={({ field }) => (
                    <StepsEditor label="" value={field.value} onChange={field.onChange} />
                  )}
                />
              </TabsContent>
              <TabsContent value="pl" className="mt-3">
                <Controller
                  name="steps_pl"
                  control={control}
                  render={({ field }) => (
                    <StepsEditor label="" value={field.value} onChange={field.onChange} />
                  )}
                />
              </TabsContent>
            </Tabs>
          </section>

          <Separator />

          {/* === NUTRITION === */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Нутрієнти (на 100 г)</h2>
            <div className="grid grid-cols-4 gap-3">
              {(['kcal','protein','fat','carbs'] as const).map(key => (
                <div key={key} className="space-y-1.5">
                  <Label htmlFor={key} className="text-xs">{{ kcal:'ккал', protein:'Білки', fat:'Жири', carbs:'Вуглеводи' }[key]}</Label>
                  <Input id={key} type="number" step={0.1} min={0} {...register(key)} className="h-9 text-sm" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="total_weight" className="text-xs">Вага страви (г)</Label>
                <Input id="total_weight" type="number" min={0} {...register('total_weight')} className="h-9 text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="yield_ratio" className="text-xs">Коефіцієнт виходу</Label>
                <Input id="yield_ratio" type="number" step={0.01} min={0} max={2} {...register('yield_ratio')} className="h-9 text-sm" />
                <p className="text-xs leading-4 text-gray-400">
                  Потрібен для розрахунку КБЖУ після приготування: `1` — вага майже не змінилась, менше `1` — страва втратила вагу, більше `1` — набрала.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="recipe_yield" className="text-xs">Порцій</Label>
                <Input id="recipe_yield" type="number" step={0.5} min={0} {...register('recipe_yield')} className="h-9 text-sm" />
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN */}
        <div className="px-6 py-6 space-y-6 overflow-y-auto">

          {/* Publishing */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Публікація</h2>
            <div className="space-y-1.5">
              <Label className="text-xs">Статус</Label>
              <select
                {...register('status')}
                className="w-full h-9 text-sm border border-gray-200 rounded-md px-2 bg-white focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="draft">Чернетка</option>
                <option value="pending">На модерації</option>
                <option value="scheduled">Заплановано</option>
                <option value="published">Опубліковано</option>
              </select>
            </div>
            {watchedStatus === 'scheduled' && (
              <div className="space-y-1.5">
                <Label htmlFor="publish_at" className="text-xs">Час публікації</Label>
                <Input
                  id="publish_at"
                  type="datetime-local"
                  {...register('publish_at')}
                  className="h-9 text-sm"
                />
              </div>
            )}
            <label className="flex items-center gap-2 cursor-pointer text-sm">
              <Controller
                name="is_public"
                control={control}
                render={({ field }) => (
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
              Публічний
            </label>
          </section>

          <Separator />

          {/* Image */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Зображення</h2>
            <Controller
              name="image"
              control={control}
              render={({ field }) => (
                <ImageUpload
                  currentUrl={field.value || null}
                  onUpload={field.onChange}
                  onReadingChange={setImageReading}
                  disabled={saving}
                />
              )}
            />
          </section>

          <Separator />

          {/* Author */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="author_profile_id" className="text-sm font-semibold text-gray-900 uppercase tracking-wide">
                Автор
              </Label>
              <DialogTrigger render={
                <Button type="button" size="sm" variant="outline" disabled={saving}>
                  Додати автора
                </Button>
              } />
            </div>
            <Controller
              name="author_profile_id"
              control={control}
              render={({ field }) => (
                <select
                  {...field}
                  value={field.value === teamAuthor?.id ? MINTO_FOOD_TEAM_AUTHOR.slug : field.value}
                  id="author_profile_id"
                  disabled={saving}
                  className="w-full h-9 text-sm border border-gray-200 rounded-md px-2 bg-white focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {isEdit && <option value="">— Без автора —</option>}
                  <option value={MINTO_FOOD_TEAM_AUTHOR.slug}>
                    {teamAuthor?.display_name ?? MINTO_FOOD_TEAM_AUTHOR.display_name}
                  </option>
                  {authors.filter(author => author.id !== teamAuthor?.id).map(author => (
                    <option key={author.id} value={author.id}>{author.display_name}</option>
                  ))}
                </select>
              )}
            />
          </section>

          <Separator />

          <section className="space-y-3">
            <div className="flex items-center gap-1.5">
              <Tags className="h-3.5 w-3.5 text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Теги</h2>
            </div>

            <div className="space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Обрані</p>
                  <div className="flex items-center gap-2">
                    {suggestedTagCodes.length > 0 && (
                      <Button type="button" variant="ghost" size="xs" onClick={applySuggestedTags}>
                        Прийняти авто
                      </Button>
                    )}
                    {selectedTagCodes.length > 0 && (
                      <Button type="button" variant="ghost" size="xs" onClick={clearSelectedTags}>
                        Очистити
                      </Button>
                    )}
                  </div>
                </div>

                {selectedTagCodes.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTagCodes.map(code => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => toggleTag(code)}
                        className="inline-flex items-center rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-gray-500"
                      >
                        {getTagLabel(code)} · {code}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">Обери теги вручну або застосуй авто-підказки.</p>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Авто-підказки</p>
                {suggestedTagCodes.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedTagCodes.map(code => {
                      const isSelected = selectedTagCodes.includes(code)

                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleTag(code)}
                          className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                            isSelected
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                              : 'border-amber-300 bg-amber-50 text-amber-700 hover:border-amber-400'
                          }`}
                        >
                          {getTagLabel(code)}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">Авто-підказки зʼявляться після вибору інгредієнтів або базових параметрів рецепта.</p>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Усі теги</p>
                <div className="flex flex-wrap gap-1.5">
                  {allTags.map(tag => {
                    const isSelected = selectedTagCodes.includes(tag.code)

                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => toggleTag(tag.code)}
                        className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          isSelected
                            ? 'border-gray-900 bg-gray-900 text-white'
                            : 'border-gray-200 bg-white text-gray-600 hover:border-gray-400'
                        }`}
                      >
                        {tag.name_ua || tag.name_en || tag.code}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="hidden">
            <div className="flex items-center gap-1.5">
              <Tags className="h-3.5 w-3.5 text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Теги (авто)</h2>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {suggestedTagCodes.length ? (
                suggestedTagCodes.map(code => (
                  <Badge key={code} variant="secondary" className="text-xs font-normal">
                    {code}
                  </Badge>
                ))
              ) : (
                <p className="text-xs text-gray-400">Додайте інгредієнти для генерації тегів</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </form>
  )

  return (
    <Dialog open={authorDialogOpen} onOpenChange={setAuthorDialogOpen}>
      {recipeForm}
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Новий автор</DialogTitle>
        </DialogHeader>
        <AuthorForm onCreated={selectNewAuthor} onDone={() => setAuthorDialogOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

// ─── Reusable Select Field ─────────────────────────────────────
const selectFieldClassName = 'w-full h-9 text-sm border border-gray-200 rounded-md px-2 bg-white focus:outline-none focus:ring-2 focus:ring-ring'

interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  id: string
  options: { value: string; label: string }[]
}

const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
  ({ label, id, options, ...props }, ref) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <select
        id={id}
        ref={ref}
        {...props}
        className={selectFieldClassName}
      >
        <option value="">— Не вибрано —</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
)
SelectField.displayName = 'SelectField'

function ClassificationField({ label, options, selected, legacyValue, onChange }: {
  label: string
  options: { value: string; ua: string }[]
  selected: string[]
  legacyValue?: string
  onChange: (values: string[]) => void
}) {
  const selectedLabels = options.filter(option => selected.includes(option.value)).map(option => option.ua).join(', ')
  const summary = selectedLabels || (legacyValue ? `Збережене значення: ${legacyValue}` : '— Не вибрано —')

  return (
    <div className="min-w-0 space-y-1.5">
      <Select.Root multiple value={selected} onValueChange={onChange}>
        <Select.Label render={<Label className="text-xs" />}>{label}</Select.Label>
        <Select.Trigger className={`${selectFieldClassName} flex items-center justify-between gap-2 text-left`}>
          <span className="min-w-0 truncate" title={summary}>{summary}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner align="start" sideOffset={4} alignItemWithTrigger={false} className="z-50">
            <Select.Popup className="w-(--anchor-width) rounded-md border border-gray-200 bg-white text-sm shadow-md">
              <Select.List className="max-h-[min(12rem,var(--available-height))] overflow-y-auto p-1">
                {options.map(option => (
                  <Select.Item
                    key={option.value}
                    value={option.value}
                    className="group flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 py-1 outline-none data-highlighted:bg-accent"
                  >
                    <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input group-data-selected:border-primary group-data-selected:bg-primary group-data-selected:text-primary-foreground">
                      <Select.ItemIndicator><Check className="size-3.5" /></Select.ItemIndicator>
                    </span>
                    <Select.ItemText>{option.ua}</Select.ItemText>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  )
}
