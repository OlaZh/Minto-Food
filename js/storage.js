// =============================================================
// STORAGE.JS — Централізоване управління localStorage
// =============================================================
// Цей файл замінює розкидані по проєкту функції:
// - getWaterNorm(), getDailyCaloriesNorm(), getProteinNorm() тощо
// Тепер всі норми та налаштування в одному місці
// =============================================================

// =============================================================
// КЛЮЧІ STORAGE
// =============================================================

export const STORAGE_KEYS = {
  // Профіль користувача
  USER_PROFILE: 'userProfile',
  USER_AGE: 'userAge',
  USER_HEIGHT: 'userHeight',
  USER_WEIGHT: 'userWeight',
  USER_GENDER: 'userGender',
  USER_ACTIVITY: 'userActivity',
  USER_GOAL: 'userGoal',
  TARGET_WEIGHT: 'targetWeight',
  START_WEIGHT: 'startWeight',

  // Норми КБЖУ
  DAILY_CALORIES: 'dailyCaloriesNorm',
  USER_PROTEIN: 'userProtein',
  USER_FAT: 'userFat',
  USER_CARBS: 'userCarbs',
  USER_WATER: 'userWater',

  // Трекери
  WATER_TODAY: 'waterTodayMl',
  TODAY_BURNED_CALORIES: 'todayBurnedCalories',

  // Тимчасові дані
  WEEK_SHOPPING_LIST: 'week_shopping_list',
  COPIED_DAY: 'copied_day',
  COPIED_WEEK: 'copied_week',

  // Налаштування
  LANG: 'lang',
  THEME: 'theme',
  MEASUREMENT_SYSTEM: 'measurementSystem',

  // Поради
  SHOWN_ADVICE: 'shown_advice',
};

// =============================================================
// БАЗОВІ ОПЕРАЦІЇ
// =============================================================

/**
 * Отримати значення з localStorage
 * @param {string} key - Ключ
 * @param {*} defaultValue - Значення за замовчуванням
 * @returns {*} - Значення або defaultValue
 */
export function getItem(key, defaultValue = null) {
  try {
    const item = localStorage.getItem(key);
    if (item === null) return defaultValue;

    // Спробувати розпарсити JSON
    try {
      return JSON.parse(item);
    } catch {
      return item;
    }
  } catch (e) {
    console.warn(`Storage: помилка читання ${key}`, e);
    return defaultValue;
  }
}

/**
 * Зберегти значення в localStorage
 * @param {string} key - Ключ
 * @param {*} value - Значення (автоматично серіалізується)
 */
export function setItem(key, value) {
  try {
    const serialized = typeof value === 'object' ? JSON.stringify(value) : value;
    localStorage.setItem(key, serialized);
  } catch (e) {
    console.warn(`Storage: помилка запису ${key}`, e);
  }
}

/**
 * Видалити значення з localStorage
 * @param {string} key - Ключ
 */
export function removeItem(key) {
  try {
    localStorage.removeItem(key);
  } catch (e) {
    console.warn(`Storage: помилка видалення ${key}`, e);
  }
}

let storageAccountId = null;

export function setStorageAccount(userId) {
  storageAccountId = userId ?? null;
}

function accountKey(key) {
  return `mintofood:account:${storageAccountId}:${key}`;
}

export function getAccountItem(key, defaultValue = null) {
  return storageAccountId ? getItem(accountKey(key), defaultValue) : defaultValue;
}

export function setAccountItem(key, value) {
  if (storageAccountId) setItem(accountKey(key), value);
}

function removeAccountItem(key) {
  if (storageAccountId) removeItem(accountKey(key));
}

// =============================================================
// НОРМИ КБЖУ — Єдине джерело правди
// =============================================================

export function cacheHealthNorms({ calories, protein, fat, carbs, water }) {
  setAccountItem(STORAGE_KEYS.DAILY_CALORIES, calories ?? null);
  setAccountItem(STORAGE_KEYS.USER_PROTEIN, protein ?? null);
  setAccountItem(STORAGE_KEYS.USER_FAT, fat ?? null);
  setAccountItem(STORAGE_KEYS.USER_CARBS, carbs ?? null);
  setAccountItem(STORAGE_KEYS.USER_WATER, water ?? null);
}

/**
 * Отримати норму води (в літрах)
 * @returns {number} - Літри
 */
export function getWaterNorm() {
  const saved = getAccountItem(STORAGE_KEYS.USER_WATER) ?? 2.5;
  return Number(String(saved).replace(',', '.'));
}

/**
 * Отримати денну норму калорій
 * @returns {number} - Калорії
 */
export function getDailyCaloriesNorm() {
  return Number(getAccountItem(STORAGE_KEYS.DAILY_CALORIES) ?? 2000);
}

/**
 * Отримати норму білка (грами)
 * @returns {number} - Грами
 */
export function getProteinNorm() {
  return Number(getAccountItem(STORAGE_KEYS.USER_PROTEIN) ?? 100);
}

/**
 * Отримати норму жирів (грами)
 * @returns {number} - Грами
 */
export function getFatNorm() {
  return Number(getAccountItem(STORAGE_KEYS.USER_FAT) ?? 70);
}

/**
 * Отримати норму вуглеводів (грами)
 * @returns {number} - Грами
 */
export function getCarbsNorm() {
  return Number(getAccountItem(STORAGE_KEYS.USER_CARBS) ?? 250);
}

// =============================================================
// НАЛАШТУВАННЯ
// =============================================================

/**
 * Отримати мову
 * @returns {string} - Код мови
 */
export function getLang() {
  return getItem(STORAGE_KEYS.LANG, 'ua');
}

/**
 * Зберегти мову
 * @param {string} lang - Код мови
 */
export function setLang(lang) {
  setItem(STORAGE_KEYS.LANG, lang);
}

/**
 * Отримати тему
 * @returns {string} - 'light' або 'dark'
 */
export function getTheme() {
  return getItem(STORAGE_KEYS.THEME, 'light');
}

/**
 * Зберегти тему
 * @param {string} theme - 'light' або 'dark'
 */
export function setTheme(theme) {
  setItem(STORAGE_KEYS.THEME, theme);
}

/**
 * Отримати систему одиниць виміру
 * @returns {string} - 'metric' або 'imperial'
 */
export function getMeasurementSystem() {
  return getItem(STORAGE_KEYS.MEASUREMENT_SYSTEM, 'metric');
}

/**
 * Зберегти систему одиниць виміру
 * @param {string} system - 'metric' або 'imperial'
 */
export function setMeasurementSystem(system) {
  setItem(STORAGE_KEYS.MEASUREMENT_SYSTEM, system);
}

// =============================================================
// СПИСОК ПОКУПОК (тимчасове збереження)
// =============================================================

/**
 * Отримати тимчасовий список покупок з меню тижня
 * @returns {Array} - Список продуктів
 */
export function getWeekShoppingList() {
  return getAccountItem(STORAGE_KEYS.WEEK_SHOPPING_LIST, []);
}

/**
 * Зберегти список покупок з меню тижня
 * @param {Array} list - Список продуктів
 */
export function saveWeekShoppingList(list) {
  setAccountItem(STORAGE_KEYS.WEEK_SHOPPING_LIST, list);
}

/**
 * Очистити тимчасовий список покупок
 */
export function clearWeekShoppingList() {
  removeAccountItem(STORAGE_KEYS.WEEK_SHOPPING_LIST);
}
