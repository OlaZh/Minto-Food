// Classification codes shared by the site, save API and admin editor.
export const MEAL_TYPES = [
  { value: 'breakfast', ua: 'Сніданок', en: 'Breakfast', pl: 'Śniadanie' },
  { value: 'lunch', ua: 'Обід', en: 'Lunch', pl: 'Obiad' },
  { value: 'dinner', ua: 'Вечеря', en: 'Dinner', pl: 'Kolacja' },
  { value: 'snack', ua: 'Перекус', en: 'Snack', pl: 'Przekąska' },
];

export const DISH_TYPES = [
  { value: 'porridge', ua: 'Каші', en: 'Porridges', pl: 'Kasze i owsianki' },
  { value: 'soup', ua: 'Супи', en: 'Soups', pl: 'Zupy' },
  { value: 'salad', ua: 'Салати', en: 'Salads', pl: 'Sałatki' },
  { value: 'side_dish', ua: 'Гарніри', en: 'Side dishes', pl: 'Dodatki do dań' },
  { value: 'main_course', ua: 'Основні страви', en: 'Main dishes', pl: 'Dania główne' },
  { value: 'pasta', ua: 'Паста та локшина', en: 'Pasta and noodles', pl: 'Makarony' },
  { value: 'sauce', ua: 'Соуси та заправки', en: 'Sauces and dressings', pl: 'Sosy i dressingi' },
  { value: 'sandwich', ua: 'Бутерброди та сендвічі', en: 'Sandwiches and open sandwiches', pl: 'Kanapki i sandwicze' },
  { value: 'casserole', ua: 'Запіканки', en: 'Casseroles', pl: 'Zapiekanki' },
  { value: 'pancakes', ua: 'Млинці та оладки', en: 'Pancakes and fritters', pl: 'Naleśniki i placuszki' },
  { value: 'egg_dishes', ua: 'Страви з яєць', en: 'Egg dishes', pl: 'Dania z jajek' },
  { value: 'drinks', ua: 'Напої', en: 'Drinks', pl: 'Napoje' },
  { value: 'dessert', ua: 'Десерти', en: 'Desserts', pl: 'Desery' },
  { value: 'bakery', ua: 'Випічка', en: 'Baked goods', pl: 'Wypieki' },
  { value: 'appetizer', ua: 'Закуски', en: 'Appetizers', pl: 'Przystawki' },
  { value: 'pizza', ua: 'Піца', en: 'Pizza', pl: 'Pizza' },
];

export const COOKING_METHODS = [
  { value: 'boiling', ua: 'Варіння', en: 'Boiling', pl: 'Gotowanie' },
  { value: 'frying', ua: 'Смаження', en: 'Frying', pl: 'Smażenie' },
  { value: 'baking', ua: 'Запікання', en: 'Roasting', pl: 'Pieczenie potraw' },
  { value: 'bread_and_pastry_baking', ua: 'Випікання', en: 'Baking', pl: 'Pieczenie ciast i pieczywa' },
  { value: 'steaming', ua: 'На парі', en: 'Steaming', pl: 'Na parze' },
  { value: 'grilling', ua: 'На грилі', en: 'Grilling', pl: 'Grillowanie' },
  { value: 'stewing', ua: 'Тушкування', en: 'Stewing', pl: 'Duszenie' },
  { value: 'soaking', ua: 'Замочування', en: 'Soaking', pl: 'Namaczanie' },
  { value: 'fresh', ua: 'Без термообробки', en: 'Fresh/Raw', pl: 'Bez obróbki' },
];

export const RECIPE_TAG_CODES = [
  'budget', 'gluten_free', 'kids', 'diabetic', 'keto', 'high_protein', 'lactose_free',
  'low_calorie', 'low_fat', 'no_power', 'vegan', 'low_carb', 'meal_prep', 'pp',
  'no_cook', 'quick', 'vegetarian',
];

export const RECIPE_CLASSIFICATION_COLUMNS = 'meal_types,dish_types,cooking_methods,category,type,cooking_method';

const mealCodes = new Set(MEAL_TYPES.map(option => option.value));
const dishCodes = new Set(DISH_TYPES.map(option => option.value));
const cookingMethodCodes = new Set(COOKING_METHODS.map(option => option.value));
const categoryDishCodes = new Set(['drinks', 'dessert', 'bakery']);

/** @param {unknown} category */
export function legacyRecipeTag(category) {
  if (category === 'fast') return 'quick';
  if (category === 'no_power') return 'no_power';
  return null;
}

/**
 * An empty list is deliberate. Fall back to scalar codes only for older records
 * and drafts that do not yet carry an array.
 * @param {{ meal_types?: string[] | null, dish_types?: string[] | null, cooking_methods?: string[] | null, category?: string | null, type?: string | null, cooking_method?: string | null }} recipe
 */
export function readRecipeClassification(recipe) {
  const { meal_types, dish_types, cooking_methods, category, type, cooking_method } = recipe;
  const legacyDish = type === 'omelet' ? 'egg_dishes' : type === 'smoothie' ? 'drinks' : type;
  const legacyMethods = cooking_method && cookingMethodCodes.has(cooking_method) ? [cooking_method] : [];
  return {
    meal_types: Array.isArray(meal_types) ? meal_types : MEAL_TYPES.filter(option => option.value === category).map(option => option.value),
    dish_types: Array.isArray(dish_types) ? dish_types : DISH_TYPES.filter(option =>
      option.value === legacyDish || (option.value === category && categoryDishCodes.has(option.value))
    ).map(option => option.value),
    cooking_methods: Array.isArray(cooking_methods) ? cooking_methods : legacyMethods,
  };
}

/** @param {string | null | undefined} code */
export function unrecognizedCookingMethod(code) {
  return typeof code === 'string' && code.trim() && !cookingMethodCodes.has(code) ? code : '';
}

/**
 * @param {unknown} value
 * @param {Set<string>} codes
 */
function validList(value, codes) {
  return Array.isArray(value) && value.length <= codes.size && new Set(value).size === value.length &&
    value.every(code => typeof code === 'string' && codes.has(code));
}

/** @param {{ meal_types?: unknown, dish_types?: unknown, cooking_methods?: unknown }} recipe */
export function validRecipeClassification(recipe) {
  return (!Object.hasOwn(recipe, 'meal_types') || validList(recipe.meal_types, mealCodes)) &&
    (!Object.hasOwn(recipe, 'dish_types') || validList(recipe.dish_types, dishCodes)) &&
    (!Object.hasOwn(recipe, 'cooking_methods') || validList(recipe.cooking_methods, cookingMethodCodes));
}

/**
 * @param {Parameters<typeof readRecipeClassification>[0]} recipe
 * @param {string} lang
 */
export function recipeClassificationLabels(recipe, lang) {
  const locale = lang === 'en' || lang === 'pl' ? lang : 'ua';
  const { meal_types, dish_types } = readRecipeClassification(recipe);
  return [
    ...MEAL_TYPES.filter(option => meal_types.includes(option.value)),
    ...DISH_TYPES.filter(option => dish_types.includes(option.value)),
  ].map(option => option[locale]);
}

/**
 * @param {Parameters<typeof readRecipeClassification>[0]} recipe
 * @param {string} lang
 */
export function recipeCookingMethodLabels(recipe, lang) {
  const locale = lang === 'en' || lang === 'pl' ? lang : 'ua';
  const { cooking_methods } = readRecipeClassification(recipe);
  return COOKING_METHODS.filter(option => cooking_methods.includes(option.value)).map(option => option[locale]);
}

/**
 * The list format has priority. Existing legacy values remain available for
 * audit. On creation, explicitly clear any legacy column defaults.
 * @template T
 * @param {T & { meal_types?: unknown, dish_types?: unknown, cooking_methods?: unknown, category?: string | null, type?: string | null, cooking_method?: string | null }} payload
 * @param {boolean} creating
 */
export function recipeClassificationWritePayload(payload, creating) {
  const hasMealOrDish = Object.hasOwn(payload, 'meal_types') || Object.hasOwn(payload, 'dish_types');
  const hasMethods = Object.hasOwn(payload, 'cooking_methods');
  if (!hasMealOrDish && !hasMethods) return payload;
  const next = { ...payload };
  if (hasMealOrDish) {
    delete next.category;
    delete next.type;
    if (creating) {
      next.category = null;
      next.type = null;
    }
  }
  if (hasMethods) {
    delete next.cooking_method;
    if (creating) next.cooking_method = null;
  }
  return next;
}
