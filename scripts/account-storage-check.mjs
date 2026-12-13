import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STORAGE_KEYS,
  cacheHealthNorms,
  clearWeekShoppingList,
  getAccountItem,
  getDailyCaloriesNorm,
  getWaterNorm,
  getWeekShoppingList,
  saveWeekShoppingList,
  setAccountItem,
  setItem,
  setStorageAccount,
} from '../js/storage.js';

test('health data and menu copies belong to the signed-in account', () => {
  const entries = new Map();
  globalThis.localStorage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: key => entries.delete(key),
  };

  const { USER_PROFILE, DAILY_CALORIES, COPIED_DAY, COPIED_WEEK, WEEK_SHOPPING_LIST } = STORAGE_KEYS;
  setItem(USER_PROFILE, { weight: 91 });
  setItem(DAILY_CALORIES, 2900);
  setItem(COPIED_DAY, { lunch: ['legacy'] });
  setItem(COPIED_WEEK, { monday: ['legacy'] });
  setItem(WEEK_SHOPPING_LIST, ['legacy']);

  function checkEmptyAccount() {
    assert.equal(getAccountItem(USER_PROFILE), null);
    assert.equal(getDailyCaloriesNorm(), 2000);
    assert.equal(getWaterNorm(), 2.5);
    assert.equal(getAccountItem(COPIED_DAY), null);
    assert.equal(getAccountItem(COPIED_WEEK), null);
    assert.deepEqual(getWeekShoppingList(), []);
  }

  checkEmptyAccount();
  setStorageAccount('first');
  checkEmptyAccount();
  cacheHealthNorms({ calories: 1800, water: '2,1' });
  setAccountItem(USER_PROFILE, { weight: 61 });
  setAccountItem(COPIED_DAY, { lunch: ['salad'] });
  setAccountItem(COPIED_WEEK, { monday: ['salad'] });
  saveWeekShoppingList(['tomatoes']);

  setStorageAccount(null);
  checkEmptyAccount();
  setStorageAccount('second');
  checkEmptyAccount();
  saveWeekShoppingList(['rice']);
  clearWeekShoppingList();
  assert.deepEqual(getWeekShoppingList(), []);

  setStorageAccount('first');
  assert.deepEqual(getAccountItem(USER_PROFILE), { weight: 61 });
  assert.equal(getDailyCaloriesNorm(), 1800);
  assert.equal(getWaterNorm(), 2.1);
  assert.deepEqual(getAccountItem(COPIED_DAY), { lunch: ['salad'] });
  assert.deepEqual(getAccountItem(COPIED_WEEK), { monday: ['salad'] });
  assert.deepEqual(getWeekShoppingList(), ['tomatoes']);
});
