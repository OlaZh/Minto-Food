import { supabase } from './supabaseClient.js';
import { RECIPE_FILTER_GROUPS } from './recipe-classification.js';
import { readRecipeClassification } from './recipe-classification-values.js';
import { requireAuth } from './auth.js';
import {
  initIngredientBuilder,
  getIngredients,
  getIngredientsText,
  getTotals,
  clearIngredients,
  setIngredientsFromText,
  setLanguage,
} from './recipe-ingredients.js';
import { showToast, toBase64, setInputVal, withButtonLoading, autoResizeTextarea, initAutoResizeTextareas, safeImageUrl } from './utils.js';
import { getLang } from './storage.js';
import { t, formatText } from './i18n-apply.js';
import { lockScroll, unlockScroll } from './scroll-lock.js';
import { iconCamera, iconLock, iconGlobe, iconBookOpen } from './icons.js';
import {
  initBookSelector,
  createInlineBookSelector,
  getRecipeBooks,
  getSelectedBooksFromContainer,
  saveRecipeToBooks,
  saveRecipeToBook,
  ensureDefaultBook,
  getBookName,
  refreshBooks,
} from './book-selector.js';
import { initCustomSelect, setSelectValue, initSelectsGlobalListener } from './ui-components.js';
import { sourceText, getRecipeSource, renderSourcePanel } from './recipe-sources.js';
import { mountSavedRecipeForm } from './saved-recipe-form.js';

let recipeVisibility = 'private';
let recipeModalInstance = null;
let onRecipeSavedCallback = null;
let editingRecipeId = null;
let editingRecipeOriginal = null;
let disposeSavedForm = null;
let modalBusy = false;
let modalGeneration = 0;
let convertingSaved = false;
let modalAuthUserId;
let imagePreviewUrl = null;
const MAX_RECIPE_IMAGE_BYTES = 3 * 1024 * 1024;

function clearImagePreview() {
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  imagePreviewUrl = null;
  const image = document.getElementById('rm-image-preview');
  if (image) { image.removeAttribute('src'); image.hidden = true; }
  const error = document.getElementById('rm-image-preview-error');
  if (error) error.hidden = true;
}

function updateImagePreview() {
  const fileInput = document.getElementById('rm-image-file');
  if (fileInput?.files?.[0]?.size > MAX_RECIPE_IMAGE_BYTES) {
    showToast(t('rmImageTooLarge'), 'error');
    fileInput.value = '';
  }
  clearImagePreview();
  const image = document.getElementById('rm-image-preview');
  if (!image) return;
  const file = document.getElementById('rm-image-file')?.files?.[0];
  const url = document.getElementById('rm-image-url')?.value.trim();
  if (file) imagePreviewUrl = URL.createObjectURL(file);
  const src = imagePreviewUrl || safeImageUrl(url || editingRecipeOriginal?.image);
  if (!src) return;
  image.alt = file?.name || t('rmImagePreview');
  image.src = src;
  image.hidden = false;
}

function parsePositiveNumber(value) {
  const normalized = String(value ?? '').replace(',', '.').trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatMacroValue(value, decimals = 1) {
  const num = Number(value) || 0;
  if (decimals === 0) return String(Math.round(num));
  return num.toFixed(decimals).replace('.', ',');
}

// Значення для <input type="number">: десятковий роздільник — КРАПКА.
// Number-input не приймає кому ("26,7" → браузер відхиляє + warning),
// тож для цих службових readonly-полів використовуємо крапку, не formatMacroValue.
function macroInputValue(value, decimals = 1) {
  const num = Number(value) || 0;
  if (decimals === 0) return String(Math.round(num));
  return num.toFixed(decimals);
}

function getDisplayedNutrition(totals, totalWeight) {
  if (!totalWeight) {
    return {
      kcal: totals.kcal || 0,
      protein: totals.protein || 0,
      fat: totals.fat || 0,
      carbs: totals.carbs || 0,
      fiber: totals.fiber || 0,
      mode: 'raw',
    };
  }

  const factor = 100 / totalWeight;
  return {
    kcal: (totals.kcal || 0) * factor,
    protein: (totals.protein || 0) * factor,
    fat: (totals.fat || 0) * factor,
    carbs: (totals.carbs || 0) * factor,
    fiber: (totals.fiber || 0) * factor,
    mode: 'cooked',
  };
}

function hasUnchangedUnparsedIngredients() {
  return editingRecipeOriginal != null && getIngredients().length === 0 &&
    getIngredientsText() === String(editingRecipeOriginal.ingredients || '').trim();
}

function getRecipeNutritionTotals(totals = getTotals()) {
  if (!hasUnchangedUnparsedIngredients()) return totals;
  const recipe = editingRecipeOriginal;
  // Збережені КБЖУ можуть бути на 100 г готової страви. Відновлюємо суму
  // перед застосуванням поточної ваги, не запускаючи розпізнавання повторно.
  const weight = parsePositiveNumber(recipe.total_weight);
  const factor = weight ? weight / 100 : 1;
  return Object.fromEntries(Object.entries({
    kcal: recipe.kcal ?? recipe.calories,
    protein: recipe.protein ?? recipe.proteins,
    fat: recipe.fat ?? recipe.fats,
    carbs: recipe.carbs,
    fiber: recipe.fiber,
  }).map(([key, value]) => [key, (Number(value) || 0) * factor]));
}

function updateRecipeNutritionPreview(totals = getTotals()) {
  const totalWeight = parsePositiveNumber(document.getElementById('rm-total-weight')?.value);
  const displayed = getDisplayedNutrition(getRecipeNutritionTotals(totals), totalWeight);

  const kcalEl = document.getElementById('rm-calories');
  const proteinEl = document.getElementById('rm-proteins');
  const fatEl = document.getElementById('rm-fats');
  const carbsEl = document.getElementById('rm-carbs');
  const noteEl = document.getElementById('rm-macros-note');

  if (kcalEl) kcalEl.value = macroInputValue(displayed.kcal, 0);
  if (proteinEl) proteinEl.value = macroInputValue(displayed.protein, 1);
  if (fatEl) fatEl.value = macroInputValue(displayed.fat, 1);
  if (carbsEl) carbsEl.value = macroInputValue(displayed.carbs, 1);

  if (noteEl) {
    noteEl.textContent = displayed.mode === 'cooked'
      ? formatText('rmCookedNote', { n: formatMacroValue(displayed.kcal, 0) })
      : t('rmRawNote');
  }
}

// Оновлює лише підпис під КБЖ, не чіпаючи самі поля. Потрібно при редагуванні,
// де поля КБЖ показують збережені значення, але підпис має відповідати вазі.
function updateNutritionNoteOnly(kcalForNote) {
  const noteEl = document.getElementById('rm-macros-note');
  if (!noteEl) return;

  const totalWeight = parsePositiveNumber(document.getElementById('rm-total-weight')?.value);
  noteEl.textContent = totalWeight
    ? formatText('rmCookedNote', { n: formatMacroValue(kcalForNote, 0) })
    : t('rmRawNote');
}

function createClassificationPicker(groupId) {
  const group = RECIPE_FILTER_GROUPS.find(option => option.id === groupId);
  const lang = getLang();
  const locale = lang === 'en' || lang === 'pl' ? lang : 'ua';
  return `<fieldset class="form-group recipe-classification-field">
    <legend>${t(group.labelKey)} (${t('rmOptional')})</legend>
    <details class="recipe-classification-picker" data-classification="${groupId}" name="recipe-classification">
      <summary class="custom-select__trigger"><span>${t('rmNotSelected')}</span><span class="arrow" aria-hidden="true"></span></summary>
      <div class="recipe-classification-picker__options">
        ${group.options.map(option => `<label class="recipe-classification-picker__option">
          <input type="checkbox" value="${option.value}">
          <span>${option[locale]}</span>
        </label>`).join('')}
      </div>
    </details>
  </fieldset>`;
}

function updateClassificationSummary(picker) {
  const labels = [...picker.querySelectorAll('input:checked')].map(input => input.nextElementSibling.textContent);
  const label = labels.join(', ') || t('rmNotSelected');
  const summary = picker.querySelector('summary span');
  summary.textContent = label;
  summary.title = label;
}

function selectedRecipeClassification() {
  return Object.fromEntries(['meal_types', 'dish_types'].map(field => [
    field,
    [...recipeModalInstance.querySelectorAll(`[data-classification="${field}"] input:checked`)].map(input => input.value),
  ]));
}

function setRecipeClassification(recipe = {}) {
  const selected = readRecipeClassification(recipe);
  recipeModalInstance?.querySelectorAll('[data-classification]').forEach(picker => {
    const values = selected[picker.dataset.classification];
    picker.querySelectorAll('input').forEach(input => { input.checked = values.includes(input.value); });
    picker.open = false;
    updateClassificationSummary(picker);
  });
}

function createOptionalClassificationSelect(groupId, inputId) {
  const group = RECIPE_FILTER_GROUPS.find(group => group.id === groupId);
  const lang = getLang();
  const labelField = lang === 'en' ? 'en' : lang === 'pl' ? 'pl' : 'ua';
  return `<div class="form-group">
    <label>${t(group.labelKey)} (${t('rmOptional')})</label>
    <div class="custom-select" id="${inputId}-select">
      <div class="custom-select__trigger"><span>${t('rmNotSelected')}</span><div class="arrow"></div></div>
      <div class="custom-select__options">
        <span class="custom-select__option selected" data-value="">${t('rmNotSelected')}</span>
        ${group.options.map(option => `<span class="custom-select__option" data-value="${option.value}">${option[labelField]}</span>`).join('')}
      </div>
    </div>
    <input type="hidden" id="${inputId}" value="" />
  </div>`;
}

// Preserve old/unclassified values when editing instead of displaying a different choice.
function setRecipeSelectValue(selectId, inputId, value) {
  const select = document.getElementById(selectId);
  const input = document.getElementById(inputId);
  if (!select || !input) return;
  const options = [...select.querySelectorAll('.custom-select__option')];
  if (options.some(option => option.dataset.value === value)) {
    setSelectValue(selectId, inputId, value);
    return;
  }
  input.value = value;
  options.forEach(option => option.classList.remove('selected'));
  const label = select.querySelector('.custom-select__trigger span');
  if (label) label.textContent = value || t('rmNotSelected');
}

function createRecipeModalHTML() {
  const div = document.createElement('div');
  div.innerHTML = `
    <div class="modal-overlay" id="recipe-create-modal">
      <div class="modal-card">
        <button class="modal-card__close" id="recipe-modal-close">&times;</button>

        <div id="recipe-create-choice">
          <div class="modal-card__header"><h2>${t('addRecipe')}</h2></div>
          <div class="modal-card__options">
            <button type="button" class="option-card" id="rm-choose-manual"><span class="option-card__icon">${iconBookOpen}</span><span class="option-card__info"><h3>${sourceText('manual')}</h3><p>${sourceText('manualHint')}</p></span></button>
            <button type="button" class="option-card" id="rm-choose-saved"><span class="option-card__icon">${iconCamera}</span><span class="option-card__info"><h3>${sourceText('saved')}</h3><p>${sourceText('savedHint')}</p></span></button>
          </div>
        </div>
        <div id="recipe-saved-form" hidden></div>

        <div id="recipe-modal-preview-form" class="modal-form-wrapper" hidden>
          <div class="modal-card__header">
            <h2 data-i18n="addRecipe">Додати рецепт</h2>
            <p data-i18n="checkBeforeSave">Перевір дані перед збереженням</p>
          </div>

          <form class="preview-form" id="recipe-modal-form">
            <div id="rm-original"></div>
            <div class="preview-form__content">
              <div class="form-group">
                <label data-i18n="dishName">Назва страви</label>
                <input
                  type="text"
                  id="rm-name"
                  required
                  placeholder="Назва страви, напр. «Млинці з медом»"
                  data-i18n-placeholder="dishNamePlaceholder"
                />
              </div>

              <div class="recipe-macros-grid">
                <div class="form-group">
                  <label data-i18n="calories">Ккал</label>
                  <input type="number" id="rm-calories" placeholder="0" readonly />
                </div>
                <div class="form-group">
                  <label data-i18n="proteins">Б</label>
                  <input type="number" id="rm-proteins" placeholder="0" readonly />
                </div>
                <div class="form-group">
                  <label data-i18n="fats">Ж</label>
                  <input type="number" id="rm-fats" placeholder="0" readonly />
                </div>
                <div class="form-group">
                  <label data-i18n="carbs">В</label>
                  <input type="number" id="rm-carbs" placeholder="0" readonly />
                </div>
              </div>

              <div class="nutrition-hint">
                <button type="button" class="nutrition-hint__trigger" aria-label="${t('nutritionHint')}" data-i18n-aria="nutritionHint" aria-describedby="rm-macros-note"><i aria-hidden="true">i</i></button>
                <p class="nutrition-hint__text" id="rm-macros-note" role="tooltip" data-i18n="rmRawNote">
                  Сума сирих інгредієнтів. Вкажіть вагу готової страви, щоб побачити КБЖУ на 100 г.
                </p>
              </div>

              <div class="form-group">
                <label for="rm-total-weight" data-i18n="rmTotalWeightLabel">Вага готової страви (г)</label>
                <input type="number" id="rm-total-weight" min="1" step="1" placeholder="Наприклад, 850" data-i18n-placeholder="rmTotalWeightPlaceholder" />
              </div>

              ${createClassificationPicker('meal_types')}
              ${createClassificationPicker('dish_types')}
              ${createOptionalClassificationSelect('cooking_method', 'rm-cooking-method')}

              <div class="preview-form__recipe-body">
                <div class="form-group">
                  <label data-i18n="ingredientsHint">Інгредієнти</label>
                  <div id="rm-ingredients-builder"></div>
                </div>

                <div class="form-group">
                  <label data-i18n="stepsHint">Спосіб приготування</label>
                  <textarea id="rm-steps" placeholder="1. Закип'ятити воду..." data-i18n-placeholder="stepsPlaceholder"></textarea>
                </div>
              </div>

              <div class="form-media-box">
                <label data-i18n="dishPhoto">Фото страви</label>
                <div class="form-media-inner">
                  <input type="file" id="rm-image-file" accept="image/*" hidden />
                  <button
                    type="button"
                    class="btn-upload"
                    id="rm-image-upload-btn"
                    data-i18n="uploadPhoto">
                    ${iconCamera} Завантажити фото
                  </button>
                  <img id="rm-image-preview" class="recipe-image-preview" alt="" hidden />
                  <p id="rm-image-preview-error" class="source-hint" role="status" hidden>${t('rmImagePreviewError')}</p>
                  <div class="form-separator"><span data-i18n="orSeparator">— або —</span></div>
                  <div class="form-group">
                    <input type="text" id="rm-image-url" placeholder="Вставте URL фото..." data-i18n-placeholder="rmImageUrlPlaceholder" />
                  </div>
                </div>
              </div>

              <div class="visibility-section">
                <label data-i18n="visibilityLabel">Хто бачить рецепт</label>
                <div class="visibility-toggle" id="visibility-toggle">
                  <button type="button" class="visibility-toggle__option visibility-toggle__option--active" data-visibility="private">
                    <span class="visibility-toggle__icon">${iconLock}</span>
                    <span class="visibility-toggle__label" data-i18n="visibilityPrivate">Тільки я</span>
                  </button>
                  <button type="button" class="visibility-toggle__option" data-visibility="public">
                    <span class="visibility-toggle__icon">${iconGlobe}</span>
                    <span class="visibility-toggle__label" data-i18n="visibilityPublic">Всі користувачі</span>
                  </button>
                </div>
              </div>

              <div class="recipe-books-section">
                <div class="recipe-books-section__header">
                  <h4><span>${iconBookOpen}</span> <span data-i18n="saveToBooks">Зберегти в книгу</span></h4>
                </div>
                <div id="rm-book-selector"></div>
              </div>
            </div>

            <div class="preview-form__footer">
              <button type="button" id="rm-cancel" class="btn-secondary" data-i18n="cancelBtn">Скасувати</button>
              <button type="submit" class="btn-save" data-i18n="saveRecipe">Зберегти рецепт</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;
  return div.firstElementChild;
}

function initVisibilityToggle() {
  const toggle = document.getElementById('visibility-toggle');
  if (!toggle) return;

  const options = toggle.querySelectorAll('.visibility-toggle__option');
  options.forEach((option) => {
    option.addEventListener('click', () => {
      options.forEach((item) => item.classList.remove('visibility-toggle__option--active'));
      option.classList.add('visibility-toggle__option--active');
      recipeVisibility = option.dataset.visibility;
    });
  });
}

function resetVisibilityToggle() {
  recipeVisibility = 'private';
  const toggle = document.getElementById('visibility-toggle');
  if (!toggle) return;

  const options = toggle.querySelectorAll('.visibility-toggle__option');
  options.forEach((option) => {
    option.classList.toggle('visibility-toggle__option--active', option.dataset.visibility === 'private');
  });
}

function setVisibilityToggle(value = 'private') {
  recipeVisibility = value === 'public' ? 'public' : 'private';
  const toggle = document.getElementById('visibility-toggle');
  if (!toggle) return;

  const options = toggle.querySelectorAll('.visibility-toggle__option');
  options.forEach((option) => {
    option.classList.toggle('visibility-toggle__option--active', option.dataset.visibility === recipeVisibility);
  });
}

function bindIngredientBuilder() {
  const lang = getLang();
  setLanguage(lang);
  initIngredientBuilder(
    '#rm-ingredients-builder',
    (_ingredients, totals) => {
      updateRecipeNutritionPreview(totals);
    },
    lang,
  );
  updateRecipeNutritionPreview();
}

export async function initRecipeModal() {
  await initBookSelector();

  if (!document.getElementById('recipe-create-modal')) {
    document.body.appendChild(createRecipeModalHTML());
  }

  recipeModalInstance = document.getElementById('recipe-create-modal');

  const closeBtn = document.getElementById('recipe-modal-close');
  const cancelBtn = document.getElementById('rm-cancel');
  const form = document.getElementById('recipe-modal-form');
  const totalWeightInput = document.getElementById('rm-total-weight');

  closeBtn?.addEventListener('click', closeRecipeModal);
  cancelBtn?.addEventListener('click', closeRecipeModal);
  document.getElementById('rm-choose-manual')?.addEventListener('click', () => showRecipeForm());
  document.getElementById('rm-choose-saved')?.addEventListener('click', async () => {
    const generation = modalGeneration;
    const { data: { user } } = await supabase.auth.getUser();
    if (generation !== modalGeneration) return;
    if (!user) { closeRecipeModal(); requireAuth(); return; }
    showSavedForm();
  });
  supabase.auth.onAuthStateChange((event, session) => {
    const userId = session?.user?.id ?? null;
    if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && modalAuthUserId !== undefined && modalAuthUserId !== userId)) {
      modalBusy = false; closeRecipeModal();
    }
    modalAuthUserId = userId;
  });

  // Кнопка "Завантажити фото" → відкриває file input (без inline onclick, CSP)
  document.getElementById('rm-image-upload-btn')?.addEventListener('click', () => {
    document.getElementById('rm-image-file')?.click();
  });
  document.getElementById('rm-image-file')?.addEventListener('change', updateImagePreview);
  document.getElementById('rm-image-url')?.addEventListener('change', updateImagePreview);
  document.getElementById('rm-image-preview')?.addEventListener('load', (event) => {
    if (!event.target.hasAttribute('src')) return;
    event.target.hidden = false;
    document.getElementById('rm-image-preview-error').hidden = true;
  });
  document.getElementById('rm-image-preview')?.addEventListener('error', (event) => {
    if (!event.target.hasAttribute('src')) return;
    event.target.hidden = true;
    document.getElementById('rm-image-preview-error').hidden = false;
  });

  initAutoResizeTextareas('#rm-steps');
  let formWidth = 0;
  const formResizeObserver = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (!width || width === formWidth) return;
    formWidth = width;
    recipeModalInstance?.querySelectorAll('#rm-steps, #ingredientTextarea').forEach(autoResizeTextarea);
  });
  if (form) formResizeObserver.observe(form);

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    // Спінер + захист від подвійного submit на час збереження
    // (base64-конвертація фото + кілька запитів до Supabase).
    const saveBtn = form.querySelector('.btn-save');
    if (modalBusy) return;
    const generation = modalGeneration;
    modalBusy = true;
    try { await withButtonLoading(saveBtn, () => saveRecipe()); }
    finally { if (generation === modalGeneration) modalBusy = false; }
  });

  totalWeightInput?.addEventListener('input', () => {
    updateRecipeNutritionPreview();
  });

  initVisibilityToggle();
  bindIngredientBuilder();
  recipeModalInstance.querySelectorAll('[data-classification]').forEach(picker => {
    picker.addEventListener('change', () => updateClassificationSummary(picker));
  });
  initCustomSelect('rm-cooking-method-select', 'rm-cooking-method');
  initSelectsGlobalListener();

  // Відновлюємо чернетку рецепта, якщо користувач почав створювати рецепт
  // незалогіненим і щойно увійшов (логін міг редіректнути сюди з іншої сторінки).
  await restorePendingRecipeDraft();
}

// Ключ чернетки рецепта, що переживає навігацію після логіну.
const PENDING_RECIPE_KEY = 'mintofood:pending-recipe';

// Збирає поточні поля форми у чернетку й кладе в sessionStorage.
function savePendingRecipeDraft() {
  const draft = {
    name_ua: document.getElementById('rm-name')?.value ?? '',
    steps: document.getElementById('rm-steps')?.value ?? '',
    total_weight: document.getElementById('rm-total-weight')?.value ?? '',
    ...selectedRecipeClassification(),
    cooking_method: document.getElementById('rm-cooking-method')?.value ?? '',
    image: document.getElementById('rm-image-url')?.value ?? '',
    ingredients: getIngredientsText(),
    visibility: recipeVisibility,
  };
  try {
    sessionStorage.setItem(PENDING_RECIPE_KEY, JSON.stringify(draft));
  } catch (_) {}
}

// Якщо є збережена чернетка і користувач залогінений — відкриває модалку
// з відновленими полями. Чернетка одразу видаляється, щоб не відновлюватись повторно.
async function restorePendingRecipeDraft() {
  let raw;
  try {
    raw = sessionStorage.getItem(PENDING_RECIPE_KEY);
  } catch (_) {
    return;
  }
  if (!raw) return;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return; // ще не залогінений — чекаємо

  sessionStorage.removeItem(PENDING_RECIPE_KEY);

  let draft;
  try {
    draft = JSON.parse(raw);
  } catch (_) {
    return;
  }

  onRecipeSavedCallback = null;
  editingRecipeId = null;
  editingRecipeOriginal = null;
  resetRecipeForm();

  if (recipeModalInstance) {
    recipeModalInstance.classList.add('is-active');
    lockScroll('recipe-create-modal');
  }

  await showRecipeForm();

  setInputVal('rm-name', draft.name_ua);
  setInputVal('rm-steps', draft.steps);
  autoResizeTextarea(document.getElementById('rm-steps'));
  setInputVal('rm-total-weight', draft.total_weight);
  setRecipeClassification(draft);
  setRecipeSelectValue('rm-cooking-method-select', 'rm-cooking-method', draft.cooking_method || '');
  setInputVal('rm-image-url', draft.image);
  updateImagePreview();
  await setIngredientsFromText(draft.ingredients || '');
  if (draft.visibility) setVisibilityToggle(draft.visibility);
  updateRecipeNutritionPreview();

  showToast(t('rmDraftRestored'), 'info');
}

export async function openRecipeModal(onSaved = null) {
  if (modalBusy) return;
  onRecipeSavedCallback = onSaved;
  editingRecipeId = null;
  editingRecipeOriginal = null;
  resetRecipeForm();

  if (recipeModalInstance) {
    recipeModalInstance.classList.add('is-active');
    lockScroll('recipe-create-modal');
  }

  showModalSection('recipe-create-choice');
}

export async function openRecipeModalForEdit(recipe, onSaved = null, { convert = false } = {}) {
  if (modalBusy) return;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !recipe || recipe.user_id !== user.id) {
    showToast(t('rmOnlyOwnEdit'), 'error');
    return;
  }

  onRecipeSavedCallback = onSaved;
  editingRecipeId = recipe.id ?? null;
  editingRecipeOriginal = recipe || null;
  resetRecipeForm();
  convertingSaved = convert && recipe.entry_type === 'saved';

  if (recipeModalInstance) {
    recipeModalInstance.classList.add('is-active');
    lockScroll('recipe-create-modal');
  }

  if (recipe.entry_type === 'saved' && !convert) showSavedForm(recipe);
  else await showRecipeForm(recipe);
}

export function closeRecipeModal() {
  if (modalBusy) return;
  if (recipeModalInstance) {
    recipeModalInstance.classList.remove('is-active');
    unlockScroll('recipe-create-modal');
  }

  onRecipeSavedCallback = null;
  editingRecipeId = null;
  editingRecipeOriginal = null;
  resetRecipeForm();
}

function resetRecipeForm() {
  modalGeneration++;
  clearImagePreview();
  convertingSaved = false;
  disposeSavedForm?.();
  disposeSavedForm = null;
  document.getElementById('rm-original')?.replaceChildren();
  const form = document.getElementById('recipe-modal-form');
  if (form) form.reset();
  setRecipeClassification();
  setSelectValue('rm-cooking-method-select', 'rm-cooking-method', '');

  clearIngredients();
  resetVisibilityToggle();

  const booksSection = document.querySelector('.recipe-books-section');
  if (booksSection) booksSection.hidden = false;

  const bookSelector = document.getElementById('rm-book-selector');
  if (bookSelector) bookSelector.innerHTML = '';

  updateRecipeNutritionPreview();
}

async function showRecipeForm(data = null) {
  const generation = modalGeneration;
  showModalSection('recipe-modal-preview-form');
  bindIngredientBuilder();

  autoResizeTextarea(document.getElementById('rm-steps'));
  await refreshBooks();
  if (generation !== modalGeneration) return;
  const booksSection = document.querySelector('.recipe-books-section');
  if (booksSection) booksSection.hidden = !!data;

  const preselectedBookIds = data?.id ? await getRecipeBooks(data.id) : [];
  if (generation !== modalGeneration) return;
  createInlineBookSelector('rm-book-selector', preselectedBookIds);

  if (data) {
    setInputVal('rm-name', data.name_ua || data.name || data.title);
    setInputVal('rm-steps', data.steps);
    autoResizeTextarea(document.getElementById('rm-steps'));
    setInputVal('rm-total-weight', data.total_weight);
    setRecipeClassification(data);
    setRecipeSelectValue('rm-cooking-method-select', 'rm-cooking-method', data.cooking_method || '');
    setInputVal('rm-image-url', data.image);
    updateImagePreview();
    setVisibilityToggle(data.is_public ? 'public' : 'private');

    // Відкриваємо текст без автоматичного розпізнавання та червоних позначок.
    await setIngredientsFromText(data.ingredients || '');
    if (generation !== modalGeneration) return;

    // При редагуванні показуємо збережені КБЖУ. Розпізнавання — за кнопкою.
    const savedKcal = data.kcal || data.calories || 0;
    setInputVal('rm-calories', savedKcal);
    setInputVal('rm-proteins', data.proteins || data.protein);
    setInputVal('rm-fats', data.fats || data.fat);
    setInputVal('rm-carbs', data.carbs);
    updateNutritionNoteOnly(savedKcal);
  } else {
    updateRecipeNutritionPreview();
  }
  if (data?.id) {
    try {
      const source = await getRecipeSource(data.id);
      if (generation !== modalGeneration) return;
      await renderSourcePanel(document.getElementById('rm-original'), source, { original: convertingSaved, open: convertingSaved });
    } catch { if (generation === modalGeneration) showToast(sourceText('loadError'), 'error'); }
  }
}

function showModalSection(id) {
  if (id === 'recipe-create-choice') {
    for (const type of ['manual', 'saved']) {
      const choice = document.getElementById(`rm-choose-${type}`);
      if (choice) { choice.querySelector('h3').textContent = sourceText(type); choice.querySelector('p').textContent = sourceText(`${type}Hint`); }
    }
  }
  for (const name of ['recipe-create-choice', 'recipe-saved-form', 'recipe-modal-preview-form']) {
    const element = document.getElementById(name);
    if (element) element.hidden = name !== id;
  }
}

function showSavedForm(recipe = null) {
  showModalSection('recipe-saved-form');
  disposeSavedForm?.();
  disposeSavedForm = mountSavedRecipeForm(document.getElementById('recipe-saved-form'), recipe, {
    onBusy: value => { modalBusy = value; }, onCancel: closeRecipeModal,
    onSaved: data => { const callback = onRecipeSavedCallback; closeRecipeModal(); callback?.(data); },
  });
}

// Phase 18 — записуємо рецепт через сервер, який модерує САМЕ те фото, що
// зберігає (score нерозривний із записом — клієнт не може підмінити фото між
// скорингом і записом). Сервер також робить серверну валідацію public і
// перевірку власника. Повертає { recipe, flagged } або кидає при помилці.
async function saveRecipeViaServer(payload, editingId, isPublic, imageIsNew, expectedUserId) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token || session.user?.id !== expectedUserId) throw new Error('no session');

  const res = await fetch('/api/save-recipe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({
      recipe: payload,
      editingRecipeId: editingId,
      isPublicSubmission: isPublic,
      imageIsNew,
      convertSaved: convertingSaved,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || 'save_failed');
    err.code = data?.error;
    throw err;
  }
  return data; // { recipe, flagged, score, provider }
}

async function saveRecipe() {
  const generation = modalGeneration;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (generation !== modalGeneration) return;

  if (!user) {
    // Не втрачаємо введений рецепт. Логін часто редіректить на іншу сторінку,
    // тож дію в пам'яті не зберегти — пишемо чернетку у sessionStorage.
    // Після входу restorePendingRecipeDraft() (на recipes.html) відновить
    // форму. requireAuth відкриває вікно логіну.
    savePendingRecipeDraft();
    requireAuth();
    return;
  }

  if (editingRecipeId !== null && editingRecipeOriginal?.user_id !== user.id) {
    showToast(t('rmOnlyOwnEdit'), 'error');
    return;
  }

  const fileInput = document.getElementById('rm-image-file');
  const urlInput = document.getElementById('rm-image-url');
  let finalImage = '';
  // Фото вважаємо новим (потребує модерації), лише якщо юзер обрав файл або
  // ввів URL, що відрізняється від уже збереженого. Незмінене фото не рескануємо.
  let imageIsNew = false;

  if (fileInput?.files?.[0]) {
    if (fileInput.files[0].size > MAX_RECIPE_IMAGE_BYTES) {
      showToast(t('rmImageTooLarge'), 'error');
      return;
    }
    finalImage = await toBase64(fileInput.files[0]);
    if (generation !== modalGeneration) return;
    imageIsNew = true;
  } else if (urlInput?.value.trim()) {
    finalImage = urlInput.value.trim();
    imageIsNew = finalImage !== (editingRecipeOriginal?.image ?? '');
  } else if (editingRecipeOriginal?.image) {
    finalImage = editingRecipeOriginal.image;
  }

  const totals = getRecipeNutritionTotals();
  const totalWeightVal = parsePositiveNumber(document.getElementById('rm-total-weight')?.value);
  const displayedNutrition = getDisplayedNutrition(totals, totalWeightVal);

  const isPublicSubmission = recipeVisibility === 'public';
  const nameVal = document.getElementById('rm-name')?.value.trim() ?? '';
  const stepsVal = document.getElementById('rm-steps')?.value.trim() ?? '';

  // Клієнтська валідація — швидкий feedback. Сервер валідує повторно (авторитет).
  if (isPublicSubmission) {
    if (!nameVal) {
      showToast(t('rmPublishNeedsName'), 'error');
      return;
    }
    const hasIngredients = !!getIngredientsText().trim();
    if (!hasIngredients && !stepsVal) {
      showToast(t('rmNeedIngredientsOrSteps'), 'error');
      return;
    }
  }

  // Поля рецепта. user_id/status/moderation-колонки НЕ передаємо — їх вирішує
  // сервер (клієнтські значення все одно ігноруються).
  const payload = {
    name_ua: nameVal,
    kcal: parseFloat(displayedNutrition.kcal.toFixed(1)) || 0,
    protein: parseFloat(displayedNutrition.protein.toFixed(1)) || 0,
    fat: parseFloat(displayedNutrition.fat.toFixed(1)) || 0,
    carbs: parseFloat(displayedNutrition.carbs.toFixed(1)) || 0,
    fiber: parseFloat(displayedNutrition.fiber.toFixed(1)) || 0,
    total_weight: totalWeightVal,
    ...selectedRecipeClassification(),
    cooking_method: document.getElementById('rm-cooking-method')?.value || null,
    ingredients: getIngredientsText(),
    steps: stepsVal,
    image: finalImage,
  };

  let data = null;
  let imageFlagged = false;
  try {
    const result = await saveRecipeViaServer(payload, editingRecipeId, isPublicSubmission, imageIsNew, user.id);
    if (generation !== modalGeneration) return;
    data = result.recipe || null;
    imageFlagged = result.flagged === true;
  } catch (err) {
    if (generation !== modalGeneration) return;
    console.error('Помилка збереження рецепту:', err);
    // Серверні валідаційні коди → зрозумілі повідомлення.
    if (err.code === 'name_required') showToast(t('rmPublishNeedsName'), 'error');
    else if (err.code === 'content_required') showToast(t('rmNeedIngredientsOrSteps'), 'error');
    else if (err.code === 'image_too_large') showToast(t('rmImageTooLarge'), 'error');
    else if (err.code === 'rate_limited') showToast(t('rmRateLimited'), 'error');
    else showToast(t('rmSaveError'), 'error');
    return;
  }

  if (!data?.id) {
    showToast(t('rmSaveError'), 'error');
    return;
  }

  // status для фінального повідомлення беремо з того, що реально записав сервер.
  const status = data.status;

  import('./analytics.js').then(({ track }) => {
    if (editingRecipeId === null) {
      track('recipe_created', { is_public: isPublicSubmission });
    }
    // recipe_published — лише коли статус РЕАЛЬНО published (пройшло
    // модерацію/не потребує її), не при постановці в чергу. Рахуємо і нові
    // рецепти, і "Зробити публічним" на вже існуючому приватному (той шлях
    // мав editingRecipeId!==null і раніше взагалі не трекався).
    const wasPublished = editingRecipeOriginal?.status === 'published';
    if (status === 'published' && !wasPublished) {
      track('recipe_published', { status });
    } else if (status === 'pending' && editingRecipeOriginal?.status !== 'pending') {
      track('recipe_submitted_for_review', { status });
    }
  });

  const ingredients = getIngredients();

  // Нерозпізнані інгредієнти (без product_id) → у чергу для адміна:
  // популярні "червоні" продукти видно й можна додати в БД. Тихо, не блокує.
  ingredients
    .filter((ing) => !ing.id && !ing.fromBarcode)
    .forEach((ing) => {
      const raw = ing.originalQuery || ing.name_ua || ing.original;
      if (raw) {
        supabase.rpc('log_unmatched_term', {
          p_raw: raw,
          p_lang: localStorage.getItem('lang') || 'ua',
          p_source: 'recipe',
        }).catch(() => { /* необов'язкове логування */ });
      }
    });

  if (editingRecipeId !== null && data?.id && !hasUnchangedUnparsedIngredients()) {
    const { error: deleteIngredientsError } = await supabase
      .from('product_recipe')
      .delete()
      .eq('recipe_id', data.id);
    if (generation !== modalGeneration) return;

    if (deleteIngredientsError) {
      console.error('Error replacing recipe ingredients:', deleteIngredientsError);
    }
  }

  if (ingredients.length > 0 && data?.id) {
    const ingredientRows = ingredients
      .filter((ingredient) => ingredient.id)
      .map((ingredient) => ({
        recipe_id: data.id,
        ingredient_id: ingredient.id,
        amount: ingredient.weight,
        unit: ingredient.unit || 'g',
      }));

    if (ingredientRows.length > 0) {
      const { error: ingredientError } = await supabase.from('product_recipe').insert(ingredientRows);
      if (generation !== modalGeneration) return;
      if (ingredientError) {
        console.error('Помилка збереження інгредієнтів:', ingredientError);
      }
    }
  }

  // Власний рецепт завжди потрапляє в книгу: інакше «Книга рецептів» лишається
  // порожньою і юзер не розуміє, куди зберігся щойно створений рецепт.
  // Тости книг придушуємо (silent) і показуємо нижче рівно одне зведене
  // повідомлення — інакше вони накладаються один на одного (однакові координати).
  let bookSaveAttempted = false;
  let bookSaveSucceeded = false;
  let savedBookNames = [];
  const selectedBookIds = getSelectedBooksFromContainer('rm-book-selector');
  if (editingRecipeId === null && data?.id) {
    bookSaveAttempted = true;

    try {
      if (selectedBookIds.length > 0) {
        bookSaveSucceeded = await saveRecipeToBooks(data.id, selectedBookIds, true);
        if (bookSaveSucceeded) {
          savedBookNames = selectedBookIds
            .map((bookId) => getBookName(bookId))
            .filter(Boolean);
        }
      } else {
        const book = await ensureDefaultBook();
        if (generation !== modalGeneration) return;
        if (book) {
          bookSaveSucceeded = await saveRecipeToBook(data.id, book.id, book.name, true);
          if (bookSaveSucceeded) savedBookNames = [book.name];
        }
      }
    } catch (bookError) {
      console.error('Error adding created recipe to cookbook:', bookError);
    }
  }

  const bookSaveFailed = bookSaveAttempted && !bookSaveSucceeded;
  if (generation !== modalGeneration) return;

  // Phase 18 — фото модерував сервер разом із записом (imageFlagged з відповіді).
  if (imageFlagged) {
    showToast(
      t(bookSaveFailed ? 'rmImageUnderReviewBookSaveFailed' : 'rmImageUnderReview'),
      bookSaveFailed ? 'error' : 'info',
    );
    const callback = onRecipeSavedCallback;
    modalBusy = false;
    closeRecipeModal();
    callback?.(data);
    return;
  }

  if (editingRecipeId !== null) {
    const hasModeratedChanges = editingRecipeOriginal?.status === 'published' && (
      payload.name_ua !== editingRecipeOriginal?.name_ua ||
      payload.steps !== editingRecipeOriginal?.steps ||
      payload.image !== editingRecipeOriginal?.image
    );

    showToast(hasModeratedChanges ? t('rmChangesSentForReview') : t('rmRecipeUpdated'));
  } else if (status === 'pending') {
    showToast(
      t(bookSaveFailed ? 'rmRecipeModerationBookSaveFailed' : 'rmRecipeSentToModeration'),
      bookSaveFailed ? 'error' : 'success',
    );
  } else if (bookSaveFailed) {
    showToast(t('rmRecipeSavedBookSaveFailed'), 'error');
  } else if (savedBookNames.length === 1) {
    showToast(formatText('savedToBook', { book: savedBookNames[0] }));
  } else if (savedBookNames.length > 1) {
    showToast(formatText('savedToBooks', { books: savedBookNames.join(', ') }));
  } else {
    showToast(t('rmRecipeSaved'));
  }

  const callback = onRecipeSavedCallback;
  modalBusy = false;
  closeRecipeModal();
  callback?.(data);
}
