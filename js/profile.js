// =====================================
// PROFILE — SUPABASE + AUTH VERSION
// =====================================

import { supabase } from './supabaseClient.js';
import {
  iconWalk, iconRun, iconBike, iconSwim, iconYoga, iconGym, iconDance,
  iconHike, iconTennis, iconBall, iconStretch, iconGarden, iconElliptical,
  iconPlus, iconBarChart, iconCheckCircle, iconAlert, iconXCircle,
  iconSalad, iconScale, iconCalendar, iconTarget, iconFlame,
  iconUser, iconSettings,
} from './icons.js';
import { initAuth, getCurrentUser, openAuthModal, signOut } from './auth.js';
import { showToast, pluralUA, setButtonLoading, startProgress, doneProgress } from './utils.js';
import { t, formatText } from './i18n-apply.js';
import {
  setTheme,
  getLang,
  setLang,
  getWaterNorm,
  getMeasurementSystem,
  setMeasurementSystem,
  getAccountItem,
  setAccountItem,
  cacheHealthNorms,
  STORAGE_KEYS,
} from './storage.js';
import { initCustomSelect, setSelectValue, initSelectsGlobalListener, showConfirmModal } from './ui-components.js';
import { calcDailyNorm } from './health-core.js';
import { isDisplayNameAvailable, saveProfileFields } from './profile-flags.js';

// =====================================
// DOM ELEMENTS
// =====================================

const form = document.getElementById('profileForm');

const resultEl = document.getElementById('dailyCalories');
const normProteinEl = document.getElementById('normProtein');
const normFatEl = document.getElementById('normFat');
const normCarbsEl = document.getElementById('normCarbs');
const normWaterEl = document.getElementById('normWater');

const genderInput = document.getElementById('genderInput');
const activityInput = document.getElementById('activityInput');
const goalInput = document.getElementById('goalInput');

const bmiValueEl = document.getElementById('bmiValue');
const bmiStatusEl = document.getElementById('bmiStatus');
const bmiPointer = document.getElementById('bmiPointer');
const bmiAdviceEl = document.getElementById('bmiAdvice');

const targetWeightInput = document.getElementById('targetWeight');
const weightNowInput = document.getElementById('currentWeightInput');
const recordWeightBtn = document.getElementById('saveWeightBtn');

// =====================================
// CONSTANTS
// =====================================

// Виправлено: об'єкт активностей з name та caloriesPerMinute
// label через t() — обчислюється раз при завантаженні модуля; перемикач
// мови робить location.reload(), тож мова фіксована на момент load.
const ACTIVITIES = {
  walking:    { icon: iconWalk,       label: t('actWalking'),    caloriesPerMinute: 4 },
  running:    { icon: iconRun,        label: t('actRunning'),    caloriesPerMinute: 10 },
  cycling:    { icon: iconBike,       label: t('actCycling'),    caloriesPerMinute: 8 },
  swimming:   { icon: iconSwim,       label: t('actSwimming'),   caloriesPerMinute: 9 },
  yoga:       { icon: iconYoga,       label: t('actYoga'),       caloriesPerMinute: 3 },
  bodyweight: { icon: iconStretch,    label: t('actBodyweight'), caloriesPerMinute: 5 },
  fitness:    { icon: iconGym,        label: t('actFitness'),    caloriesPerMinute: 7 },
  dancing:    { icon: iconDance,      label: t('actDancing'),    caloriesPerMinute: 6 },
  hiking:     { icon: iconHike,       label: t('actHiking'),     caloriesPerMinute: 6 },
  tennis:     { icon: iconTennis,     label: t('actTennis'),     caloriesPerMinute: 8 },
  basketball: { icon: iconBall,       label: t('actBasketball'), caloriesPerMinute: 9 },
  football:   { icon: iconBall,       label: t('actFootball'),   caloriesPerMinute: 9 },
  stretching: { icon: iconStretch,    label: t('actStretching'), caloriesPerMinute: 2 },
  cleaning:   { icon: iconGym,        label: t('actCleaning'),   caloriesPerMinute: 3 },
  gardening:  { icon: iconGarden,     label: t('actGardening'),  caloriesPerMinute: 4 },
  gym:        { icon: iconGym,        label: t('actGym'),        caloriesPerMinute: 7 },
  pilates:    { icon: iconYoga,       label: t('actPilates'),    caloriesPerMinute: 3 },
  elliptical: { icon: iconElliptical, label: t('actElliptical'), caloriesPerMinute: 7 },
  other:      { icon: iconPlus,       label: t('actOther'),      caloriesPerMinute: 5 },
};

// Активності з альтернативним полем вводу замість часу.
// metric — який input/поле показувати; calc — ккал за вписаною метрикою з урахуванням ваги.
// Якщо метрика порожня — падаємо назад на розрахунок за хвилинами (caloriesPerMinute).
const ACTIVITY_METRICS = {
  // ~0.00057 ккал на крок·кг → 10000 кроків при 70 кг ≈ 400 ккал
  walking: {
    metric: 'steps',
    fieldId: 'activityStepsField',
    inputId: 'activitySteps',
    calc: (value, weight) => Math.round(value * weight * 0.00057),
  },
  // ~0.5 ккал на км·кг → 20 км при 70 кг ≈ 700 ккал
  cycling: {
    metric: 'distance',
    fieldId: 'activityDistanceField',
    inputId: 'activityDistance',
    calc: (value, weight) => Math.round(value * weight * 0.5),
  },
};

// Вага користувача (кг) для розрахунку калорій; 70 кг — розумний дефолт.
function getUserWeightKg() {
  const storedWeight = parseInputNumber(getAccountItem(STORAGE_KEYS.USER_WEIGHT));
  if (Number.isFinite(storedWeight)) return storedWeight;

  const formWeight = displayWeightToKg(document.getElementById('weight')?.value, currentMeasurementSystem);
  return Number.isFinite(formWeight) ? formWeight : 70;
}

const GDPR_I18N = {
  ua: {
    cardTitle: 'GDPR і приватність',
    cardNote: 'Тут можна завантажити копію своїх даних у JSON і перевірити статус запиту на видалення акаунту.',
    deletionTitle: 'Статус видалення акаунту',
    deletionIdle: 'Запит ще не створено.',
    deletionScheduled: 'Заплановано на {date}. Після цієї дати дані будуть безповоротно видалені.',
    exportBtn: 'Завантажити мої дані',
    exportBusy: 'Готуємо експорт...',
    exportReady: 'Експорт даних розпочато.',
    exportError: 'Не вдалося завантажити експорт даних.',
    deleteBtn: 'Запросити видалення акаунту',
    deleteScheduledBtn: 'Видалення заплановано',
    deleteConfirmTitle: 'Запросити видалення акаунту?',
    deleteConfirmMessage: 'Ми створимо GDPR-запит і заплануємо hard delete через 30 днів. Цю дію не варто запускати випадково.',
    deleteConfirmYes: 'Так, запросити',
    deleteRequested: 'Запит на видалення акаунту створено.',
    deleteError: 'Не вдалося створити GDPR-запит на видалення.',
    dangerText: 'Видалення акаунту створює GDPR-запит і запускає 30-денний grace period перед безповоротним hard delete. Після підтвердження кнопка стане недоступною.',
  },
  pl: {
    cardTitle: 'RODO i prywatnosc',
    cardNote: 'Tutaj mozesz pobrac kopie swoich danych w JSON i sprawdzic status wniosku o usuniecie konta.',
    deletionTitle: 'Status usuniecia konta',
    deletionIdle: 'Wniosek nie zostal jeszcze utworzony.',
    deletionScheduled: 'Zaplanowano na {date}. Po tej dacie dane zostana bezpowrotnie usuniete.',
    exportBtn: 'Pobierz moje dane',
    exportBusy: 'Przygotowujemy eksport...',
    exportReady: 'Eksport danych zostal rozpoczety.',
    exportError: 'Nie udalo sie pobrac eksportu danych.',
    deleteBtn: 'Popros o usuniecie konta',
    deleteScheduledBtn: 'Usuniecie zaplanowane',
    deleteConfirmTitle: 'Poprosic o usuniecie konta?',
    deleteConfirmMessage: 'Utworzymy wniosek RODO i zaplanujemy hard delete za 30 dni. Tej akcji nie warto uruchamiac przypadkiem.',
    deleteConfirmYes: 'Tak, utworz wniosek',
    deleteRequested: 'Wniosek o usuniecie konta zostal utworzony.',
    deleteError: 'Nie udalo sie utworzyc wniosku RODO o usuniecie.',
    dangerText: 'Usuniecie konta tworzy wniosek RODO i uruchamia 30-dniowy grace period przed nieodwracalnym hard delete. Po potwierdzeniu przycisk stanie sie niedostepny.',
  },
  en: {
    cardTitle: 'GDPR and privacy',
    cardNote: 'Here you can download a JSON copy of your data and check the status of your account deletion request.',
    deletionTitle: 'Account deletion status',
    deletionIdle: 'No request has been created yet.',
    deletionScheduled: 'Scheduled for {date}. After that date your data will be permanently deleted.',
    exportBtn: 'Download my data',
    exportBusy: 'Preparing export...',
    exportReady: 'Data export has started.',
    exportError: 'Could not download your data export.',
    deleteBtn: 'Request account deletion',
    deleteScheduledBtn: 'Deletion scheduled',
    deleteConfirmTitle: 'Request account deletion?',
    deleteConfirmMessage: 'We will create a GDPR request and schedule hard delete in 30 days. This action should not be started by accident.',
    deleteConfirmYes: 'Yes, request deletion',
    deleteRequested: 'The account deletion request has been created.',
    deleteError: 'Could not create the GDPR deletion request.',
    dangerText: 'Account deletion creates a GDPR request and starts a 30-day grace period before irreversible hard delete. After confirmation the button becomes unavailable.',
  },
};

function gdprText(key, vars = {}) {
  const lang = getLang() === 'uk' ? 'ua' : getLang();
  const dict = GDPR_I18N[lang] || GDPR_I18N.ua;

  return Object.entries(vars).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    dict[key] || GDPR_I18N.ua[key] || key,
  );
}

// Локаль для дат/часу — залежить від поточної мови інтерфейсу.
function dateLocale() {
  const lang = getLang() === 'uk' ? 'ua' : getLang();
  return lang === 'pl' ? 'pl-PL' : lang === 'en' ? 'en-US' : 'uk-UA';
}

// =====================================
// CHART INSTANCES
// =====================================

let weightChart = null;
let weightChart2 = null;
let activityChart = null;
let currentPeriod = 'week'; // Додано: змінна для періоду
let activityCache = []; // дзеркало user_activities з Supabase (синхронний доступ для рендера)

let statisticsCharts = {
  balancePieChart: null,
  kbjuLineChart: null,
  usefulnessBarChart: null,
  lastWeekChart: null,
  thisWeekChart: null,
};

const MEASUREMENT_SYSTEMS = {
  METRIC: 'metric',
  IMPERIAL: 'imperial',
};

const KG_TO_LBS = 2.2046226218;
const CM_TO_FT = 0.03280839895;

let currentMeasurementSystem = MEASUREMENT_SYSTEMS.METRIC;

function parseInputNumber(value) {
  const parsed = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeMeasurementSystem(system) {
  return system === MEASUREMENT_SYSTEMS.IMPERIAL
    ? MEASUREMENT_SYSTEMS.IMPERIAL
    : MEASUREMENT_SYSTEMS.METRIC;
}

function formatMeasurementValue(value, decimals = 1) {
  if (!Number.isFinite(value)) return '';
  return String(Number(value.toFixed(decimals)));
}

function getWeightUnitLabel(system = currentMeasurementSystem) {
  return system === MEASUREMENT_SYSTEMS.IMPERIAL ? 'lbs' : t('kgUnit');
}

function getHeightUnitLabel(system = currentMeasurementSystem) {
  return system === MEASUREMENT_SYSTEMS.IMPERIAL ? 'ft' : t('cmUnit');
}

function kgToDisplayWeight(weightKg, system = currentMeasurementSystem) {
  return system === MEASUREMENT_SYSTEMS.IMPERIAL ? weightKg * KG_TO_LBS : weightKg;
}

function displayWeightToKg(weightValue, system = currentMeasurementSystem) {
  const parsed = parseInputNumber(weightValue);
  if (!Number.isFinite(parsed)) return null;
  return system === MEASUREMENT_SYSTEMS.IMPERIAL ? parsed / KG_TO_LBS : parsed;
}

function cmToDisplayHeight(heightCm, system = currentMeasurementSystem) {
  return system === MEASUREMENT_SYSTEMS.IMPERIAL ? heightCm * CM_TO_FT : heightCm;
}

function displayHeightToCm(heightValue, system = currentMeasurementSystem) {
  const parsed = parseInputNumber(heightValue);
  if (!Number.isFinite(parsed)) return null;
  return system === MEASUREMENT_SYSTEMS.IMPERIAL ? parsed / CM_TO_FT : parsed;
}

function formatDisplayWeight(weightKg, system = currentMeasurementSystem, decimals = 1) {
  if (!Number.isFinite(weightKg)) return '';
  return formatMeasurementValue(kgToDisplayWeight(weightKg, system), decimals);
}

function formatDisplayHeight(heightCm, system = currentMeasurementSystem) {
  if (!Number.isFinite(heightCm)) return '';
  return formatMeasurementValue(
    cmToDisplayHeight(heightCm, system),
    system === MEASUREMENT_SYSTEMS.IMPERIAL ? 2 : 0,
  );
}

function stripUnitSuffix(text) {
  return String(text || '').replace(/\s*\([^)]*\)\s*$/, '');
}

function setMeasurementInputValue(input, metricValue, type, system = currentMeasurementSystem) {
  if (!input || !Number.isFinite(metricValue)) return;

  if (type === 'height') {
    input.value = formatDisplayHeight(metricValue, system);
    return;
  }

  input.value = formatDisplayWeight(metricValue, system);
}

function convertMeasurementInput(input, type, fromSystem, toSystem) {
  if (!input || input.value === '') return;

  const metricValue =
    type === 'height'
      ? displayHeightToCm(input.value, fromSystem)
      : displayWeightToKg(input.value, fromSystem);

  if (!Number.isFinite(metricValue)) return;

  setMeasurementInputValue(input, metricValue, type, toSystem);
}

function updateMeasurementLabels() {
  const settingsUnitsSub = document.querySelector('[data-i18n="settingsUnitsSub"]');
  if (settingsUnitsSub) settingsUnitsSub.textContent = t('settingsUnitsSub');

  const heightLabel = document.querySelector('label[for="height"]');
  if (heightLabel) heightLabel.textContent = `${t('height')} (${getHeightUnitLabel()})`;

  const weightLabel = document.querySelector('label[for="weight"]');
  if (weightLabel) weightLabel.textContent = `${t('weight')} (${getWeightUnitLabel()})`;

  document.querySelectorAll('label[data-i18n="targetWeight"]').forEach((label) => {
    label.textContent = `${stripUnitSuffix(t('targetWeight'))} (${getWeightUnitLabel()})`;
  });

  document.querySelectorAll('label[data-i18n="todayWeight"]').forEach((label) => {
    label.textContent = `${stripUnitSuffix(t('todayWeight'))} (${getWeightUnitLabel()})`;
  });
}

function updateMeasurementInputAttributes() {
  if (form?.height) {
    if (currentMeasurementSystem === MEASUREMENT_SYSTEMS.IMPERIAL) {
      form.height.min = '3.28';
      form.height.max = '8.20';
      form.height.step = '0.01';
      form.height.placeholder = '5.58';
    } else {
      form.height.min = '100';
      form.height.max = '250';
      form.height.step = '1';
      form.height.placeholder = '';
    }
  }

  [form?.weight,
    document.getElementById('targetWeight'),
    document.getElementById('targetWeight2'),
    document.getElementById('currentWeightInput'),
    document.getElementById('currentWeightInput2')]
    .filter(Boolean)
    .forEach((input) => {
      input.step = '0.1';

      if (input === form?.weight) {
        if (currentMeasurementSystem === MEASUREMENT_SYSTEMS.IMPERIAL) {
          input.min = '66';
          input.max = '661';
        } else {
          input.min = '30';
          input.max = '300';
        }
      }

      if (input.id === 'currentWeightInput' || input.id === 'currentWeightInput2') {
        input.placeholder = currentMeasurementSystem === MEASUREMENT_SYSTEMS.IMPERIAL ? '163.1' : '74.0';
      }
    });
}

function syncUnitBtns() {
  document.querySelectorAll('.settings-unit-btn').forEach((btn) => {
    const isActive = btn.dataset.unit === currentMeasurementSystem;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function applyMeasurementSystem(nextSystem) {
  const normalizedNext = normalizeMeasurementSystem(nextSystem);
  const previousSystem = currentMeasurementSystem;

  [
    [form?.height, 'height'],
    [form?.weight, 'weight'],
    [document.getElementById('targetWeight'), 'weight'],
    [document.getElementById('targetWeight2'), 'weight'],
    [document.getElementById('currentWeightInput'), 'weight'],
    [document.getElementById('currentWeightInput2'), 'weight'],
  ].forEach(([input, type]) => convertMeasurementInput(input, type, previousSystem, normalizedNext));

  currentMeasurementSystem = normalizedNext;
  updateMeasurementLabels();
  updateMeasurementInputAttributes();
  syncUnitBtns();

  const metricWeight =
    parseInputNumber(getAccountItem(STORAGE_KEYS.USER_WEIGHT)) ||
    displayWeightToKg(form?.weight?.value, currentMeasurementSystem);
  const metricHeight =
    parseInputNumber(getAccountItem(STORAGE_KEYS.USER_HEIGHT)) ||
    displayHeightToCm(form?.height?.value, currentMeasurementSystem);
  if (Number.isFinite(metricWeight) && Number.isFinite(metricHeight)) {
    updateBMI(metricWeight, metricHeight);
  }

  generateWeightAdvice();
  void initWeightChart();
  void initWeightChart2();
}

function renderStatsEmptyState(container, message, compact = false) {
  if (!container) return;

  container.innerHTML = `
    <div class="stats-empty-state${compact ? ' stats-empty-state--compact' : ''}">
      <span class="stats-empty-state__text">${message}</span>
    </div>
  `;
}

// =====================================
// WEIGHT CHART
// =====================================

// =====================================
// WEIGHT — SUPABASE HELPERS
// =====================================

async function saveWeightToSupabase(userId, weight) {
  const date = new Date().toISOString().slice(0, 10);
  const { error } = await supabase
    .from('weight_records')
    .upsert({ user_id: userId, date, weight }, { onConflict: 'user_id,date' });
  if (error) console.warn('weight_records upsert:', error.message);
  else import('./analytics.js').then(({ track }) => track('weight_logged'));
  return !error;
}

async function loadWeightFromSupabase(userId) {
  const { data, error } = await supabase
    .from('weight_records')
    .select('date, weight')
    .eq('user_id', userId)
    .order('date', { ascending: true });
  if (error) {
    console.warn('weight_records fetch:', error.message);
    return null;
  }
  return data || [];
}

// =====================================
// ACTIVITY — SUPABASE HELPERS
// =====================================

// Рядок БД → формат, який очікують рендер-функції (date/dateFormatted/time)
function mapActivityRow(row) {
  const d = new Date(row.performed_at);
  return {
    id: row.id,
    type: row.type,
    label: row.label,
    icon: row.icon,
    duration: row.duration,
    steps: row.steps,
    distance: row.distance_km,
    calories: row.calories,
    date: row.performed_at,
    dateFormatted: d.toLocaleDateString(dateLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }),
    time: d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }),
  };
}

async function loadActivitiesFromSupabase(userId) {
  const { data, error } = await supabase
    .from('user_activities')
    .select('id, type, label, icon, duration, steps, distance_km, calories, performed_at')
    .eq('user_id', userId)
    .order('performed_at', { ascending: false });
  if (error) {
    console.warn('user_activities fetch:', error.message);
    return false;
  }
  activityCache = (data || []).map(mapActivityRow);
  return true;
}

async function saveActivityToSupabase(activity) {
  const user = await getCurrentUser();
  if (!user) return false;
  const { data, error } = await supabase
    .from('user_activities')
    .insert({
      user_id: user.id,
      type: activity.type,
      label: activity.label,
      icon: activity.icon,
      duration: activity.duration,
      steps: activity.steps ?? null,
      distance_km: activity.distance ?? null,
      calories: activity.calories,
      performed_at: activity.date,
    })
    .select('id, type, label, icon, duration, steps, distance_km, calories, performed_at')
    .single();
  if (error) {
    console.warn('user_activities insert:', error.message);
    return false;
  }
  activityCache.unshift(mapActivityRow(data));
  return true;
}

async function deleteActivityFromSupabase(activityId) {
  const { error } = await supabase.from('user_activities').delete().eq('id', activityId);
  if (error) {
    console.warn('user_activities delete:', error.message);
    return false;
  }
  activityCache = activityCache.filter((a) => a.id !== activityId);
  return true;
}

// Синхронний доступ до історії для рендер-функцій (читає кеш)
function getActivityHistory() {
  return activityCache;
}

function buildWeightChart(canvasId, history, chartRef) {
  const container = document.getElementById(canvasId);
  if (!container) return null;
  if (chartRef) chartRef.destroy();

  const labels = history.map((r) => {
    const [, m, d] = r.date.split('-');
    return `${d}.${m}`;
  });
  const weights = history.map((r) => kgToDisplayWeight(Number(r.weight)));
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  const chart = new ApexCharts(container, {
    series: [{ name: t('weightLabel'), data: weights }],
    chart: {
      type: 'area',
      height: 220,
      toolbar: { show: false },
      background: 'transparent',
      fontFamily: 'inherit',
      animations: { enabled: true, speed: 500, easing: 'easeinout' },
      dropShadow: { enabled: true, top: 5, left: 0, blur: 10, opacity: 0.2, color: '#4ab584' },
    },
    fill: {
      type: 'gradient',
      gradient: { shadeIntensity: 1, opacityFrom: 0.4, opacityTo: 0.02, stops: [0, 100] },
    },
    stroke: { curve: 'smooth', width: 2.5, colors: ['#4ab584'] },
    colors: ['#4ab584'],
    dataLabels: { enabled: false },
    xaxis: {
      categories: labels,
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: { style: { colors: '#9ca3af', fontSize: '11px' } },
    },
    yaxis: {
      labels: {
        formatter: (v) => `${formatMeasurementValue(v, 1)} ${getWeightUnitLabel()}`,
        style: { colors: '#9ca3af', fontSize: '11px' },
      },
    },
    grid: { borderColor: 'rgba(156,163,175,0.12)', strokeDashArray: 3 },
    markers: { size: 4, colors: ['#4ab584'], strokeColors: '#fff', strokeWidth: 2 },
    tooltip: {
      theme: isDark ? 'dark' : 'light',
      y: { formatter: (v) => `${formatMeasurementValue(v, 1)} ${getWeightUnitLabel()}` },
    },
    noData: { text: t('noData'), style: { color: '#9ca3af', fontSize: '14px' } },
  });
  chart.render();
  return chart;
}

async function initWeightChart() {
  const user = await getCurrentUser();
  if (!user) return;

  const history = await loadWeightFromSupabase(user.id);
  if (history === null) return;

  weightChart = buildWeightChart('weightChartCanvas', history, weightChart);
}

async function initWeightChart2() {
  const user = await getCurrentUser();
  if (!user) return;

  const history = await loadWeightFromSupabase(user.id);
  if (history === null) return;

  weightChart2 = buildWeightChart('weightChartCanvas2', history, weightChart2);
  generateWeightProgress(history);
}

async function recordNewWeight() {
  if (!weightNowInput || !weightNowInput.value) return;

  const displayWeight = parseInputNumber(weightNowInput.value);
  const weight = displayWeightToKg(displayWeight);
  if (!Number.isFinite(weight) || weight < 20 || weight > 400) {
    showToast(t('weightInvalid'), 'error');
    return;
  }

  const user = await getCurrentUser();
  if (!user) {
    showToast(t('signInRequired'), 'error');
    return;
  }

  const ok = await saveWeightToSupabase(user.id, weight);
  if (!ok) {
    showToast(t('saveError'), 'error');
    return;
  }

  weightNowInput.value = '';
  showToast(
    formatText('weightSaved', {
      weight: formatMeasurementValue(kgToDisplayWeight(weight), 1),
      unit: getWeightUnitLabel(),
    }),
  );

  await initWeightChart();
}

function generateWeightProgress(history) {
  const progressContainer = document.getElementById('weightProgressContent');
  if (!progressContainer || history.length === 0) return;

  const latest = history[history.length - 1]?.weight;
  const targetEl = document.getElementById('targetWeight2');
  const target = targetEl ? displayWeightToKg(targetEl.value) : null;

  if (!latest) return;

  const latestDisplay = formatDisplayWeight(latest);

  let html = `
    <div class="progress-status progress-status--success">
      <span class="progress-status__icon">${iconScale}</span>
      <div>
        <div style="font-weight:700;font-size:1.1rem;color:var(--color-text-primary)">${latestDisplay} ${getWeightUnitLabel()}</div>
        <div style="font-size:12px;color:var(--color-text-secondary)">${t('lastRecord')}</div>
      </div>
    </div>`;

  if (target && latest) {
    const diff = Math.abs(latest - target).toFixed(1);
    const pct = Math.min(
      100,
      Math.round((1 - Math.abs(latest - target) / Math.max(Math.abs(latest), 1)) * 100),
    );
    const targetDisplay = formatDisplayWeight(target);
    const diffDisplay = formatDisplayWeight(Number(diff));
    html += `
      <div>
        <div class="progress-header">
          <span>${t('progGoal')} <strong>${targetDisplay} ${getWeightUnitLabel()}</strong></span>
          <span class="progress-percent">${pct}%</span>
        </div>
        <div class="progress-bar-container">
          <div class="progress-bar" style="width:${pct}%"></div>
        </div>
        <div class="progress-footer">
          <span>${t('progCurrent')} <strong>${latestDisplay} ${getWeightUnitLabel()}</strong></span>
          <span>${t('progLeft')} <strong>${diffDisplay} ${getWeightUnitLabel()}</strong></span>
        </div>
      </div>`;
  }

  progressContainer.innerHTML = html;
}

// =====================================
// STATISTICS CHARTS
// =====================================

async function initStatisticsCharts() {
  Object.values(statisticsCharts).forEach((chart) => {
    if (chart) chart.destroy();
  });

  const user = await getCurrentUser();
  if (!user) return;

  // Діапазон: сьогодні - 13 днів (2 тижні)
  const today = new Date();
  const fmt = (d) => d.toISOString().slice(0, 10);
  const dateFrom = fmt(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13));
  const dateTo = fmt(today);

  const { data: meals, error: mealsError } = await supabase
    .from('meals')
    .select('date, meal_type, kcal, protein, fat, carbs, name, weight')
    .eq('user_id', user.id)
    .gte('date', dateFrom)
    .lte('date', dateTo)
    .order('date', { ascending: true });

  if (mealsError) {
    console.warn('meals fetch:', mealsError.message);
  }

  const rows = meals || [];
  const hasStatisticsData = rows.length > 0;

  // ─── Розбивка по тижнях ──────────────────────────────────
  const thisWeekStart = fmt(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6));
  const thisWeek = rows.filter((r) => r.date >= thisWeekStart);
  const lastWeek = rows.filter((r) => r.date < thisWeekStart);
  const thisWeekDaysLogged = new Set(thisWeek.map((r) => r.date)).size;
  const hasThisWeekData = thisWeek.length > 0;
  const hasLastWeekData = lastWeek.length > 0;

  // ─── Підсумок макро ──────────────────────────────────────
  function sumMacros(list) {
    return list.reduce(
      (a, r) => ({
        kcal: a.kcal + (Number(r.kcal) || 0),
        protein: a.protein + (Number(r.protein) || 0),
        fat: a.fat + (Number(r.fat) || 0),
        carbs: a.carbs + (Number(r.carbs) || 0),
      }),
      { kcal: 0, protein: 0, fat: 0, carbs: 0 },
    );
  }

  const thisTotals = sumMacros(thisWeek);
  const lastTotals = sumMacros(lastWeek);

  // ─── Калорії по днях (останні 7 днів) ────────────────────
  const dayLabels = [];
  const dayKcal = [];
  const DAY_NAMES = [
    t('daySun'), t('dayMon'), t('dayTue'), t('dayWed'), t('dayThu'), t('dayFri'), t('daySat'),
  ];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    dayLabels.push(DAY_NAMES[d.getDay()]);
    const dateStr = fmt(d);
    const dayTotal = rows
      .filter((r) => r.date === dateStr)
      .reduce((s, r) => s + (Number(r.kcal) || 0), 0);
    dayKcal.push(Math.round(dayTotal));
  }

  // ─── Прийоми їжі по типах (цей тиждень) ─────────────────
  const mealTypeLabels = {
    breakfast: t('breakfast'),
    lunch: t('lunch'),
    dinner: t('dinner'),
    snack: t('snack'),
  };
  const mealTypeCounts = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 };
  thisWeek.forEach((r) => {
    if (r.meal_type in mealTypeCounts) mealTypeCounts[r.meal_type]++;
  });

  // ─── Топи тижня (топ-3 найчастіших страв) ────────────────
  const dishStats = {};
  thisWeek.forEach((r) => {
    if (!r.name) return;
    if (!dishStats[r.name]) dishStats[r.name] = { count: 0, weight: Number(r.weight) || 0 };
    dishStats[r.name].count++;
  });
  const topDishes = Object.entries(dishStats)
    .map(([name, s]) => ({ name, count: s.count, weight: s.weight }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const maxTopCount = topDishes[0]?.count || 1;

  const setEl = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  const topsListEl = document.getElementById('statsTopsListEl');
  if (topsListEl) {
    if (mealsError) {
      topsListEl.innerHTML =
        `<li class="stats-tops__empty">${t('topsLoadError')}</li>`;
    } else if (topDishes.length > 0) {
      topsListEl.innerHTML = topDishes
        .map((d, i) => {
          const rankClass = i === 0 ? 'stats-tops__rank--gold' : '';
          const rankContent = i === 0 ? '★' : i + 1;
          const pct = Math.round((d.count / maxTopCount) * 100);
          const weightLabel = d.weight > 0 ? ` · ${Math.round(d.weight)} ${t('gramsLabel')}` : '';
          return `
            <li class="stats-tops__item">
              <span class="stats-tops__rank ${rankClass}">${rankContent}</span>
              <div class="stats-tops__body">
                <div class="stats-tops__row">
                  <span class="stats-tops__name">${d.name}${weightLabel}</span>
                  <span class="stats-tops__count">${d.count}×</span>
                </div>
                <div class="stats-tops__bar">
                  <span class="stats-tops__fill" style="width:${pct}%"></span>
                </div>
              </div>
            </li>`;
        })
        .join('');
    } else {
      topsListEl.innerHTML =
        `<li class="stats-tops__empty">${t('topsEmpty')}</li>`;
    }
  }

  // ─── Легенда макро ───────────────────────────────────────
  const { protein: tp, fat: tf, carbs: tc } = thisTotals;
  const gUnit = ' ' + t('gramsLabel');
  setEl('legendProtein', Math.round(tp) + gUnit);
  setEl('legendFat', Math.round(tf) + gUnit);
  setEl('legendCarbs', Math.round(tc) + gUnit);

  // ─── Дельта порівняння ───────────────────────────────────
  const thisTotal = thisTotals.kcal;
  const lastTotal = lastTotals.kcal;
  const deltaKcal = Math.round(thisTotal - lastTotal);
  const deltaPct = lastTotal > 0 ? Math.round((deltaKcal / lastTotal) * 100) : 0;
  const deltaEl = document.getElementById('compareDelta');
  const pctEl = document.getElementById('comparePct');
  if (deltaEl) {
    if (hasThisWeekData || hasLastWeekData) {
      deltaEl.textContent = (deltaKcal >= 0 ? '+' : '') + deltaKcal + ' ' + t('kcalShort');
      deltaEl.className = 'profile-compare__delta ' + (deltaKcal >= 0 ? 'pos' : 'neg');
    } else {
      deltaEl.textContent = '—';
      deltaEl.className = 'profile-compare__delta';
    }
  }
  if (pctEl) {
    pctEl.textContent = hasThisWeekData || hasLastWeekData ? (deltaPct >= 0 ? '+' : '') + deltaPct + '%' : '—';
  }

  // ─── Рекомендації ────────────────────────────────────────
  const tipsList = document.getElementById('statsTipsList');
  if (tipsList && mealsError) {
    const iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/></svg>`;
    tipsList.innerHTML = `<li class="stats-tips__item"><span class="stats-tips__icon">${iconSvg}</span><span class="stats-tips__text">${t('tipsLoadError')}</span></li>`;
  } else if (tipsList && hasThisWeekData) {
    const tips = [];
    const { protein: tp2, fat: tf2, carbs: tc2, kcal: tk2 } = thisTotals;
    const macroTotal = tp2 + tf2 + tc2;
    if (macroTotal > 0) {
      const protPct = tp2 / macroTotal;
      const fatPct = tf2 / macroTotal;
      if (protPct >= 0.25 && fatPct <= 0.35)
        tips.push({ title: t('tipBalanceTitle'), sub: t('tipBalanceSub') });
      if (protPct < 0.2)
        tips.push({ title: t('tipProteinTitle'), sub: t('tipProteinSub') });
      if (fatPct > 0.4)
        tips.push({ title: t('tipFatTitle'), sub: t('tipFatSub') });
    }
    const avgKcal = thisWeekDaysLogged > 0 ? tk2 / thisWeekDaysLogged : 0;
    if (avgKcal > 0 && avgKcal < 1200)
      tips.push({ title: t('tipKcalTitle'), sub: t('tipKcalSubA') + Math.round(avgKcal) + t('tipKcalSubB') });
    if (thisWeekDaysLogged >= 4 && mealTypeCounts.dinner < 3)
      tips.push({ title: t('tipVegTitle'), sub: t('tipVegSub') });
    tips.push({ title: t('tipWaterTitle'), sub: t('tipWaterSubA') + getWaterNorm().toFixed(1) + t('tipWaterSubB') });
    if (!tips.length) {
      tips.push({ title: t('tipEvenTitle'), sub: t('tipEvenSub') });
    }

    const iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/><path d="m9 12 2 2 4-4"/></svg>`;
    tipsList.innerHTML = tips
      .map(
        (t) =>
          `<li class="stats-tips__item"><span class="stats-tips__icon">${iconSvg}</span><span class="stats-tips__text"><strong>${t.title}</strong>${t.sub ? '<br><small>' + t.sub + '</small>' : ''}</span></li>`,
      )
      .join('');
  } else if (tipsList) {
    const iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/></svg>`;
    tipsList.innerHTML = `<li class="stats-tips__item"><span class="stats-tips__icon">${iconSvg}</span><span class="stats-tips__text">${t('tipEmptyState')}</span></li>`;
  }

  const COLORS = ['#6fcfba', '#f5a623', '#7b9cda'];
  const LABELS = [t('proteins'), t('fats'), t('carbsFull')];
  const APEX_GRID = { borderColor: 'rgba(156,163,175,0.08)', strokeDashArray: 4 };
  const APEX_TEXT = { colors: '#9ca3af', fontSize: '11px', fontFamily: 'inherit' };
  const NO_DATA = { text: t('noData'), style: { color: '#9ca3af', fontSize: '14px' } };

  // Колір зазорів = фон картки (світла/темна тема)
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const CARD_BG = isDark ? '#162e28' : '#c8ead5';
  const VALUE_COLOR = isDark ? '#eaf4ee' : '#1c3a2e';
  const LABEL_COLOR = isDark ? '#9bb3a8' : '#5b7468';

  function donutConfig(series, height, totalLabel) {
    const big = height >= 260;
    return {
      series,
      chart: {
        type: 'donut',
        height,
        toolbar: { show: false },
        background: 'transparent',
        animations: {
          enabled: true,
          easing: 'easeinout',
          speed: 750,
          animateGradually: { enabled: true, delay: 90 },
          dynamicAnimation: { enabled: true, speed: 400 },
        },
        dropShadow: {
          enabled: true,
          top: 0,
          left: 0,
          blur: 18,
          opacity: 0.35,
          color: '#6fcfba',
        },
      },
      labels: LABELS,
      colors: COLORS,
      // Кожен сегмент — м'який вертикальний градієнт від насиченого до трохи світлішого
      fill: {
        type: 'gradient',
        gradient: {
          type: 'vertical',
          shade: 'dark',
          shadeIntensity: 0,
          inverseColors: false,
          gradientToColors: ['#8fdcc6', '#f7bc5a', '#9bb6e6'],
          opacityFrom: 1,
          opacityTo: 1,
          stops: [0, 100],
        },
      },
      plotOptions: {
        pie: {
          // менший % = товще кільце
          donut: {
            size: big ? '54%' : '58%',
            labels: {
              show: true,
              name: {
                show: true,
                offsetY: big ? -14 : -11,
                fontSize: big ? '13px' : '11px',
                fontWeight: '600',
                color: LABEL_COLOR,
                fontFamily: 'inherit',
              },
              value: {
                show: true,
                offsetY: big ? 8 : 6,
                fontSize: big ? '36px' : '26px',
                fontWeight: '800',
                color: VALUE_COLOR,
                fontFamily: 'inherit',
                formatter: (v) => Math.round(v) + ' ' + t('gramsLabel'),
              },
              total: {
                show: true,
                label: totalLabel || t('pfcShort'),
                color: LABEL_COLOR,
                fontSize: big ? '13px' : '11px',
                fontWeight: '600',
                fontFamily: 'inherit',
                formatter: (w) =>
                  Math.round(w.globals.seriesTotals.reduce((a, b) => a + b, 0)) + ' ' + t('gramsLabel'),
              },
            },
          },
        },
      },
      // Тонкі зазори між сегментами кольором фону картки
      stroke: { width: 2, colors: [CARD_BG], lineCap: 'round' },
      dataLabels: { enabled: false },
      legend: { show: false },
      states: {
        hover: { filter: { type: 'lighten', value: 0.06 } },
        active: { filter: { type: 'none' } },
      },
      // Кастомний тултіп: ● Назва · 250 г · 28 %
      tooltip: {
        enabled: true,
        custom: ({ series, seriesIndex, w }) => {
          const total = series.reduce((a, b) => a + b, 0);
          const val = Math.round(series[seriesIndex]);
          const pct = total > 0 ? Math.round((series[seriesIndex] / total) * 100) : 0;
          const label = w.globals.labels[seriesIndex];
          const color = w.globals.colors[seriesIndex];
          return (
            '<div class="stats-donut-tip">' +
            `<span class="stats-donut-tip__dot" style="background:${color}"></span>` +
            `<span class="stats-donut-tip__name">${label}</span>` +
            `<span class="stats-donut-tip__sep">·</span>` +
            `<span class="stats-donut-tip__val">${val} ${t('gramsLabel')}</span>` +
            `<span class="stats-donut-tip__sep">·</span>` +
            `<span class="stats-donut-tip__pct">${pct} %</span>` +
            '</div>'
          );
        },
      },
      noData: NO_DATA,
    };
  }

  // Кастомний SVG-донат: заокруглені кінці сегментів, що накладаються (як у дизайні)
  function renderSvgDonut(el, series, size, totalLabel) {
    const total = series.reduce((a, b) => a + b, 0) || 1;
    const cx = size / 2;
    const cy = size / 2;
    const sw = size * 0.16; // товщина кільця
    const r = (size - sw) / 2 - 2; // радіус по центру штриха
    const C = 2 * Math.PI * r;
    const gapDeg = 4; // візуальний зазор між сегментами
    const overlapDeg = 7; // на скільки кінець наповзає на сусіда

    // м'які градієнти на сегмент (насичений → трохи світліший)
    const grads = [
      ['#6fcfba', '#8fdcc6'],
      ['#f5a623', '#f7bc5a'],
      ['#7b9cda', '#9bb6e6'],
    ];

    let defs = '';
    let arcs = '';
    let angle = -90; // старт зверху

    series.forEach((val, i) => {
      const frac = val / total;
      const sweep = frac * 360;
      // ефективні кути дуги: подовжуємо на overlap, лишаючи зазор
      const start = angle + gapDeg / 2 - overlapDeg;
      const end = angle + sweep - gapDeg / 2 + overlapDeg;
      const arcLen = ((end - start) / 360) * C;

      // dash: малюємо тільки потрібну дугу, решта прозора
      const rot = start; // поворот старту дуги
      const gid = `donutGrad${i}`;
      defs +=
        `<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0%" stop-color="${grads[i][0]}"/>` +
        `<stop offset="100%" stop-color="${grads[i][1]}"/>` +
        `</linearGradient>`;

      arcs +=
        `<circle class="svg-donut__seg" data-i="${i}" cx="${cx}" cy="${cy}" r="${r}" fill="none" ` +
        `stroke="url(#${gid})" stroke-width="${sw}" stroke-linecap="round" ` +
        `stroke-dasharray="${arcLen} ${C}" ` +
        `transform="rotate(${rot} ${cx} ${cy})" ` +
        `style="filter:drop-shadow(0 0 6px ${grads[i][0]}66);cursor:pointer;transition:opacity .2s"/>`;

      angle += sweep;
    });

    // розміри тексту пропорційні до розміру донату (база 260px)
    const k = size / 260;
    const labelFs = Math.round(13 * k);
    const valueFs = Math.round(34 * k);
    const labelDy = 8 * k;
    const valueDy = 24 * k;

    el.style.position = 'relative';
    el.innerHTML =
      `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" ` +
      `style="display:block;margin:0 auto;overflow:visible">` +
      `<defs>${defs}</defs>` +
      // легке загальне світіння під кільцем
      `<g style="filter:drop-shadow(0 0 14px rgba(111,207,186,.3))">${arcs}</g>` +
      // центральний текст
      `<text x="${cx}" y="${cy - labelDy}" text-anchor="middle" ` +
      `fill="${LABEL_COLOR}" font-size="${labelFs}" font-weight="600" font-family="inherit">${totalLabel}</text>` +
      `<text x="${cx}" y="${cy + valueDy}" text-anchor="middle" ` +
      `fill="${VALUE_COLOR}" font-size="${valueFs}" font-weight="800" font-family="inherit">${Math.round(total)} ${t('gramsLabel')}</text>` +
      `</svg>` +
      `<div class="svg-donut-tip" hidden></div>`;

    // ── інтерактив: hover / tap по сегменту показує плашку ──
    const tip = el.querySelector('.svg-donut-tip');
    const segs = el.querySelectorAll('.svg-donut__seg');
    const baseColors = ['#6fcfba', '#f5a623', '#7b9cda'];

    const showTip = (i, clientX, clientY) => {
      const val = Math.round(series[i]);
      const pct = Math.round((series[i] / total) * 100);
      tip.innerHTML =
        '<div class="stats-donut-tip">' +
        `<span class="stats-donut-tip__dot" style="background:${baseColors[i]}"></span>` +
        `<span class="stats-donut-tip__name">${LABELS[i]}</span>` +
        `<span class="stats-donut-tip__sep">·</span>` +
        `<span class="stats-donut-tip__val">${val} ${t('gramsLabel')}</span>` +
        `<span class="stats-donut-tip__sep">·</span>` +
        `<span class="stats-donut-tip__pct">${pct} %</span>` +
        '</div>';
      const rect = el.getBoundingClientRect();
      tip.style.left = clientX - rect.left + 'px';
      tip.style.top = clientY - rect.top + 'px';
      tip.hidden = false;
      segs.forEach((s) => (s.style.opacity = s.dataset.i == i ? '1' : '0.35'));
    };
    const hideTip = () => {
      tip.hidden = true;
      segs.forEach((s) => (s.style.opacity = '1'));
    };

    segs.forEach((seg) => {
      const i = +seg.dataset.i;
      seg.addEventListener('pointermove', (e) => showTip(i, e.clientX, e.clientY));
      seg.addEventListener('pointerenter', (e) => showTip(i, e.clientX, e.clientY));
      seg.addEventListener('pointerleave', hideTip);
    });
    // тап поза сегментами ховає плашку (для тачу)
    el.addEventListener('pointerdown', (e) => {
      if (!e.target.classList.contains('svg-donut__seg')) hideTip();
    });
  }

  // ─── 1. Баланс макро (цей тиждень) ───────────────────────
  const balanceEl = document.getElementById('balancePieChart');
  if (balanceEl) {
    const { protein: p, fat: f, carbs: c } = thisTotals;
    if (p + f + c > 0) {
      renderSvgDonut(balanceEl, [Math.round(p), Math.round(f), Math.round(c)], 260, t('pfcShort'));
    } else {
      renderStatsEmptyState(balanceEl, mealsError ? t('balanceLoadError') : t('noDataThisWeek'));
    }
  }

  // ─── 2. Динаміка калорій (7 днів) ────────────────────────
  const kbjuEl = document.getElementById('kbjuLineChart');
  if (kbjuEl) {
    statisticsCharts.kbjuLineChart = new ApexCharts(kbjuEl, {
      series: hasStatisticsData ? [{ name: t('caloriesFull'), data: dayKcal }] : [],
      chart: {
        type: 'area',
        height: 260,
        toolbar: { show: false },
        background: 'transparent',
        fontFamily: 'inherit',
        animations: {
          enabled: true,
          easing: 'easeinout',
          speed: 900,
          animateGradually: { enabled: true, delay: 100 },
        },
        dropShadow: { enabled: true, top: 8, left: 0, blur: 16, opacity: 0.25, color: '#4ab584' },
        sparkline: { enabled: false },
      },
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 1,
          type: 'vertical',
          colorStops: [
            { offset: 0, color: '#4ab584', opacity: 0.4 },
            { offset: 100, color: '#4ab584', opacity: 0.02 },
          ],
        },
      },
      stroke: { curve: 'straight', width: 3, colors: ['#4ab584'] },
      colors: ['#4ab584'],
      dataLabels: { enabled: false },
      xaxis: {
        categories: dayLabels,
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { style: APEX_TEXT },
      },
      yaxis: {
        min: 0,
        labels: { formatter: (v) => Math.round(v), style: APEX_TEXT },
      },
      grid: APEX_GRID,
      markers: {
        size: 5,
        colors: ['#4ab584'],
        strokeColors: '#1a2332',
        strokeWidth: 2,
        hover: { size: 7 },
      },
      tooltip: {
        theme: 'dark',
        style: { fontSize: '13px', fontFamily: 'inherit' },
        y: { formatter: (v) => Math.round(v) + ' ' + t('kcalShort') },
      },
      noData: NO_DATA,
    });
    statisticsCharts.kbjuLineChart.render();
  }

  // ─── 3. Прийоми їжі по типах ─────────────────────────────
  const usefulnessEl = document.getElementById('usefulnessBarChart');
  if (usefulnessEl) {
    const counts = Object.values(mealTypeCounts);
    const maxCount = Math.max(...counts, 1);
    statisticsCharts.usefulnessBarChart = new ApexCharts(usefulnessEl, {
      series: hasThisWeekData ? [{ name: t('timesLabel'), data: counts }] : [],
      chart: {
        type: 'bar',
        height: 260,
        toolbar: { show: false },
        background: 'transparent',
        fontFamily: 'inherit',
        animations: {
          enabled: true,
          easing: 'easeinout',
          speed: 700,
          animateGradually: { enabled: true, delay: 120 },
        },
        dropShadow: { enabled: true, top: 6, blur: 10, opacity: 0.15 },
      },
      plotOptions: {
        bar: {
          borderRadius: 10,
          borderRadiusApplication: 'end',
          distributed: true,
          columnWidth: '50%',
        },
      },
      fill: {
        type: 'gradient',
        gradient: {
          shade: 'dark',
          type: 'vertical',
          shadeIntensity: 0.3,
          opacityFrom: 1,
          opacityTo: 0.65,
          stops: [0, 100],
        },
      },
      colors: COLORS.concat(['#a78bfa']),
      dataLabels: { enabled: false },
      xaxis: {
        categories: Object.values(mealTypeLabels),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { style: APEX_TEXT },
      },
      yaxis: {
        min: 0,
        tickAmount: Math.min(maxCount, 10),
        labels: { formatter: (v) => Math.round(v), style: APEX_TEXT },
      },
      grid: APEX_GRID,
      legend: { show: false },
      tooltip: {
        theme: 'dark',
        style: { fontSize: '13px', fontFamily: 'inherit' },
        y: { formatter: (v) => Math.round(v) + ' ' + t('timesUnit') },
      },
      noData: NO_DATA,
    });
    statisticsCharts.usefulnessBarChart.render();
  }

  // ─── 4 & 5. Порівняння тижнів ────────────────────────────
  const lastWeekEl = document.getElementById('lastWeekChart');
  if (lastWeekEl) {
    const { protein: p, fat: f, carbs: c } = lastTotals;
    if (p + f + c > 0) {
      renderSvgDonut(lastWeekEl, [Math.round(p), Math.round(f), Math.round(c)], 190, t('pfcShort'));
    } else {
      renderStatsEmptyState(lastWeekEl, mealsError ? t('loadError') : t('noData'), true);
    }
  }

  const thisWeekEl = document.getElementById('thisWeekChart');
  if (thisWeekEl) {
    const { protein: p, fat: f, carbs: c } = thisTotals;
    if (p + f + c > 0) {
      renderSvgDonut(thisWeekEl, [Math.round(p), Math.round(f), Math.round(c)], 190, t('pfcShort'));
    } else {
      renderStatsEmptyState(thisWeekEl, mealsError ? t('loadError') : t('noData'), true);
    }
  }
}



// =====================================
// BMI CALCULATIONS
// =====================================

function updateBMI(weight, height) {
  if (!weight || !height || !bmiValueEl) return;

  const h = height / 100;
  const bmi = (weight / (h * h)).toFixed(1);

  if (bmiValueEl) bmiValueEl.textContent = bmi;

  let percent = ((bmi - 15) / 20) * 100;
  percent = Math.min(95, Math.max(5, percent));

  if (bmiPointer) bmiPointer.style.left = percent + '%';

  if (bmiStatusEl) {
    bmiStatusEl.textContent =
      bmi < 18.5
        ? t('bmiUnder')
        : bmi < 25
          ? t('bmiNormal')
          : bmi < 30
            ? t('bmiOver')
            : t('bmiObese');
  }

  if (bmiAdviceEl) {
    const idealMin = Math.round(20 * h * h);
    const idealMax = Math.round(24 * h * h);
    let html = formatText('bmiIdealWeight', {
      min: formatDisplayWeight(idealMin, currentMeasurementSystem, 0),
      max: formatDisplayWeight(idealMax, currentMeasurementSystem, 0),
      kg: getWeightUnitLabel(),
    });
    if (bmi < 18.5) {
      html += `<div class="weight-goal-warning weight-goal-warning--bmi">
        ${t('bmiUnderWarning')}
      </div>`;
    }
    bmiAdviceEl.innerHTML = html;
  }
}

function renderAll(data) {
  if (resultEl) resultEl.textContent = `${data.calories} ${t('kcalShort')}`;
  if (normProteinEl) normProteinEl.textContent = data.protein;
  if (normFatEl) normFatEl.textContent = data.fat;
  if (normCarbsEl) normCarbsEl.textContent = data.carbs;
  if (normWaterEl) normWaterEl.textContent = data.water;

  updateBMI(data.weight, data.height);

  cacheHealthNorms(data);
  setAccountItem(STORAGE_KEYS.USER_WEIGHT, data.weight);
  setAccountItem(STORAGE_KEYS.USER_HEIGHT, data.height);
  setAccountItem(STORAGE_KEYS.USER_GOAL, data.goal);
}

// =====================================
// SUPABASE — LOAD PROFILE
// =====================================

async function loadProfileFromSupabase(user) {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('age, height, weight, gender, activity, goal, calories, protein, fat, carbs, water, target_weight')
    .eq('user_id', user.id)
    .maybeSingle();
  if (getCurrentUser()?.id !== user.id) return;

  const serverProfile = error ? null : data;
  const saved = serverProfile ?? getAccountItem(STORAGE_KEYS.USER_PROFILE);
  if (!saved) return;

  fillForm(saved);
  renderAll(saved);
  if (serverProfile) {
    setAccountItem(STORAGE_KEYS.USER_PROFILE, serverProfile);
    void updateProfileHeader(user);
  }
}

function fillForm(data) {
  if (!form) return;

  if (form.age) form.age.value = data.age || '';
  if (form.height) setMeasurementInputValue(form.height, Number(data.height), 'height');
  if (form.weight) setMeasurementInputValue(form.weight, Number(data.weight), 'weight');

  if (data.gender) setSelectValue('genderSelect', 'genderInput', data.gender);
  if (data.activity) setSelectValue('activitySelect', 'activityInput', String(data.activity));
  if (data.goal) setSelectValue('goalSelect', 'goalInput', data.goal);

  if (targetWeightInput && data.target_weight) {
    setMeasurementInputValue(targetWeightInput, Number(data.target_weight), 'weight');
    setMeasurementInputValue(document.getElementById('targetWeight2'), Number(data.target_weight), 'weight');
    checkTargetWeightWarning(targetWeightInput.value);
  }
}

// =====================================
// PROFILE HEADER
// =====================================

async function updateProfileHeader(user) {
  if (!user) return;

  const { data: profileData } = await supabase
    .from('profiles')
    .select('display_name, full_name')
    .eq('id', user.id)
    .maybeSingle();
  if (getCurrentUser()?.id !== user.id) return;

  const name =
    profileData?.display_name ||
    profileData?.full_name ||
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split('@')[0] ||
    t('userDefault');
  const email = user.email || '';
  const avatar = user.user_metadata?.avatar_url || '';

  const profileNameEl = document.querySelector('.profile-header__name');
  const profileEmailEl = document.querySelector('.profile-header__email');
  const profileAvatarEl = document.querySelector('.profile-header__avatar');

  if (profileNameEl) profileNameEl.textContent = name;
  if (profileEmailEl) profileEmailEl.textContent = email;

  if (profileAvatarEl && avatar) {
    profileAvatarEl.style.backgroundImage = `url(${avatar})`;
    profileAvatarEl.style.backgroundSize = 'cover';
    profileAvatarEl.style.backgroundPosition = 'center';
    profileAvatarEl.style.backgroundRepeat = 'no-repeat';
  } else if (profileAvatarEl && !avatar) {
    const initials = name
      .split(' ')
      .map((word) => word[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
    profileAvatarEl.textContent = initials;
    profileAvatarEl.style.display = 'flex';
    profileAvatarEl.style.alignItems = 'center';
    profileAvatarEl.style.justifyContent = 'center';
    profileAvatarEl.style.fontSize = '24px';
    profileAvatarEl.style.fontWeight = '700';
  }
}

// =====================================
// SUPABASE — SAVE PROFILE
// =====================================

async function saveProfileToSupabase(data, user) {
  const payload = {
    user_id: user.id,
    name: user.user_metadata?.full_name || user.user_metadata?.name || '',
    email: user.email || '',
    age: data.age,
    height: data.height,
    weight: data.weight,
    gender: data.gender,
    activity: data.activity,
    goal: data.goal,
    calories: data.calories,
    protein: data.protein,
    fat: data.fat,
    carbs: data.carbs,
    water: data.water,
    target_weight: data.target_weight || null,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase.from('user_profiles').upsert(payload, { onConflict: 'user_id' });
  if (getCurrentUser()?.id !== user.id) return;

  if (error) {
    console.error('Помилка збереження профілю:', error);
    showToast(t('saveError'), 'error');
    return;
  }

  setAccountItem(STORAGE_KEYS.USER_PROFILE, data);
  showToast(t('profileSaved'));
}

// =====================================
// WEIGHT ADVICE — ПЕРСОНАЛЬНІ ПОРАДИ
// =====================================

function generateWeightAdvice() {
  const adviceContainer = document.getElementById('weightAdviceContent');
  const progressContainer = document.getElementById('weightProgressContent');

  if (!adviceContainer) return;

  const weight = parseFloat(
    getAccountItem(STORAGE_KEYS.USER_WEIGHT) ||
      displayWeightToKg(document.getElementById('weight')?.value, currentMeasurementSystem) ||
      0,
  );
  const height = parseFloat(
    getAccountItem(STORAGE_KEYS.USER_HEIGHT) ||
      displayHeightToCm(document.getElementById('height')?.value, currentMeasurementSystem) ||
      0,
  );
  const goal =
    getAccountItem(STORAGE_KEYS.USER_GOAL) || document.getElementById('goalInput')?.value || 'maintain';
  const targetWeight =
    displayWeightToKg(
      document.getElementById('targetWeight')?.value ||
        document.getElementById('targetWeight2')?.value ||
        0,
      currentMeasurementSystem,
    ) || 0;

  const h = height / 100;
  const bmi = h > 0 ? (weight / (h * h)).toFixed(1) : 0;
  const idealWeightMin = Math.round(18.5 * h * h);
  const idealWeightMax = Math.round(24.9 * h * h);
  const weightDiff = targetWeight > 0 ? (weight - targetWeight).toFixed(1) : 0;

  let adviceHTML = '';
  let progressHTML = '';

  // ІМТ статус
  const bmiLabel = t('bmiYour').replace('{bmi}', bmi);
  const idealRange = (key) =>
    t(key)
      .replace('{min}', formatDisplayWeight(idealWeightMin, currentMeasurementSystem, 0))
      .replace('{max}', formatDisplayWeight(idealWeightMax, currentMeasurementSystem, 0))
      .replace(/\bkg\b|кг/gi, getWeightUnitLabel());
  if (bmi < 18.5) {
    adviceHTML += `<div class="advice-item advice-item--info"><span class="advice-icon">${iconBarChart}</span><div class="advice-text"><strong>${bmiLabel}</strong> ${idealRange('adviceUnder')}</div></div>`;
  } else if (bmi >= 18.5 && bmi < 25) {
    adviceHTML += `<div class="advice-item advice-item--success"><span class="advice-icon">${iconCheckCircle}</span><div class="advice-text"><strong>${bmiLabel}</strong> ${t('adviceNormal')}</div></div>`;
  } else if (bmi >= 25 && bmi < 30) {
    adviceHTML += `<div class="advice-item advice-item--warning"><span class="advice-icon">${iconAlert}</span><div class="advice-text"><strong>${bmiLabel}</strong> ${idealRange('adviceOver')}</div></div>`;
  } else if (bmi >= 30) {
    adviceHTML += `<div class="advice-item advice-item--alert"><span class="advice-icon">${iconXCircle}</span><div class="advice-text"><strong>${bmiLabel}</strong> ${t('adviceObese')}</div></div>`;
  }

  // Поради по цілі
  if (goal === 'lose') {
    adviceHTML += `<div class="advice-item"><span class="advice-icon">${iconSalad}</span><div class="advice-text"><strong>${t('goalLoseTitle')}</strong> ${t('goalLoseTip')}</div></div>`;
    adviceHTML += `<div class="advice-item"><span class="advice-icon">${iconWalk}</span><div class="advice-text">${t('goalWalkTip')}</div></div>`;
  } else if (goal === 'gain') {
    adviceHTML += `<div class="advice-item"><span class="advice-icon">${iconFlame}</span><div class="advice-text"><strong>${t('goalGainTitle')}</strong> ${t('goalGainTip')}</div></div>`;
  } else {
    adviceHTML += `<div class="advice-item"><span class="advice-icon">${iconScale}</span><div class="advice-text"><strong>${t('goalMaintainTitle')}</strong> ${t('goalMaintainTip')}</div></div>`;
  }

  // Прогрес
  if (targetWeight > 0 && weight > 0) {
    const diff = Math.abs(weightDiff);
    const direction = weightDiff > 0 ? t('goalLoseVerb') : t('goalGainVerb');
    const startWeight = parseFloat(getAccountItem(STORAGE_KEYS.START_WEIGHT) || weight);
    const totalToLose = Math.abs(startWeight - targetWeight);
    const alreadyLost = Math.abs(startWeight - weight);
    const progressPercent =
      totalToLose > 0 ? Math.min(100, Math.round((alreadyLost / totalToLose) * 100)) : 0;

    const weeksStr = `${Math.ceil(diff / 0.5)} ${t('progWeeks')}`;
    const unit = getWeightUnitLabel();
    progressHTML = `
      <div class="progress-status">
        <div class="progress-header"><span>${t('progCurrent')} <strong>${formatDisplayWeight(weight)} ${unit}</strong></span><span>${t('progGoal')} <strong>${formatDisplayWeight(targetWeight)} ${unit}</strong></span></div>
        <div class="progress-bar-container"><div class="progress-bar" style="width: ${progressPercent}%"></div></div>
        <div class="progress-footer"><span>${t('progRemaining').replace('{dir}', direction)} <strong>${formatDisplayWeight(Number(diff))} ${unit}</strong></span><span class="progress-percent">${progressPercent}%</span></div>
      </div>
      <div class="progress-estimate"><span class="progress-icon">${iconCalendar}</span><div class="progress-text">${t('progEstimate').replace('{weeks}', weeksStr)}</div></div>
    `;
  } else {
    progressHTML = `<div class="progress-status progress-status--empty"><span class="progress-icon">${iconTarget}</span><div class="progress-text">${t('progSetGoal')}</div></div>`;
  }

  adviceContainer.innerHTML = adviceHTML;
  if (progressContainer) progressContainer.innerHTML = progressHTML;
}

// =====================================
// SYNC WEIGHT INPUTS BETWEEN TABS
// =====================================

function checkTargetWeightWarning(value) {
  const weightKg = displayWeightToKg(value, currentMeasurementSystem);
  const dangerous = weightKg > 0 && weightKg < 17;
  ['targetWeightWarning', 'targetWeightWarning2'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = !dangerous;
  });
}

function syncWeightInputs() {
  const targetWeight1 = document.getElementById('targetWeight');
  const targetWeight2 = document.getElementById('targetWeight2');
  const currentWeight1 = document.getElementById('currentWeightInput');
  const currentWeight2 = document.getElementById('currentWeightInput2');

  if (targetWeight1 && targetWeight2) {
    targetWeight1.addEventListener('input', () => {
      targetWeight2.value = targetWeight1.value;
      checkTargetWeightWarning(targetWeight1.value);
      generateWeightAdvice();
    });
    targetWeight2.addEventListener('input', () => {
      targetWeight1.value = targetWeight2.value;
      checkTargetWeightWarning(targetWeight2.value);
      generateWeightAdvice();
    });
  }

  if (currentWeight1 && currentWeight2) {
    currentWeight1.addEventListener('input', () => {
      currentWeight2.value = currentWeight1.value;
    });
    currentWeight2.addEventListener('input', () => {
      currentWeight1.value = currentWeight2.value;
    });
  }

  const saveBtn2 = document.getElementById('saveWeightBtn2');
  if (saveBtn2) {
    saveBtn2.addEventListener('click', async () => {
      if (currentWeight2 && currentWeight1) currentWeight1.value = currentWeight2.value;
      await recordNewWeight();
      await initWeightChart2();
      generateWeightAdvice();
    });
  }
}

// =====================================
// ACTIVITY TRACKER
// =====================================

let activityTrackerInitialized = false;

async function initActivityTracker() {
  const user = await getCurrentUser();
  if (user) await loadActivitiesFromSupabase(user.id);

  if (activityTrackerInitialized) {
    updateTodayStats();
    renderActivityHistory(currentPeriod);
    initActivityChart();
    return;
  }

  setupActivitySelect();
  setupActivityForm();
  setupPeriodFilter();
  updateTodayStats();
  renderActivityHistory('week');
  initActivityChart();

  activityTrackerInitialized = true;
}

function injectActivityIcons() {
  const iconMap = {
    walking:    iconWalk,
    running:    iconRun,
    cycling:    iconBike,
    gym:        iconGym,
    bodyweight: iconStretch,
    yoga:       iconYoga,
    dancing:    iconDance,
    swimming:   iconSwim,
    stretching: iconStretch,
    pilates:    iconYoga,
    elliptical: iconElliptical,
    other:      iconPlus,
  };

  document.querySelectorAll('#activityTypeSelect .custom-select__option').forEach(opt => {
    const icon = iconMap[opt.dataset.value];
    const label = ACTIVITIES[opt.dataset.value]?.label ?? opt.textContent.replace(/^\S+\s*/, '').trim();
    // Завжди перебудовуємо: HTML-опції містять UA-текст, ACTIVITIES.label
    // локалізований через t() — інакше PL/EN-опції лишались би українськими.
    if (icon) {
      opt.innerHTML = `<span class="nav-icon">${icon}</span>${label}`;
    }
  });
}

function setupActivitySelect() {
  injectActivityIcons();
  const select = document.getElementById('activityTypeSelect');
  const input = document.getElementById('activityTypeInput');
  const durationInput = document.getElementById('activityDuration');

  if (!select || !input) {
    console.warn('Activity select not found');
    return;
  }

  // Спільний компонент (initCustomSelect тепер переносить innerHTML опції в
  // тригер → іконка .nav-icon зберігається). Викликається один раз — guard
  // activityTrackerInitialized гарантує відсутність дублів listeners.
  initCustomSelect('activityTypeSelect', 'activityTypeInput', (value) => {
    const otherInput = document.getElementById('otherActivityInput');
    if (otherInput) otherInput.hidden = value !== 'other';
    updateActivityFields(value);
    updateCaloriesPreview();
  });

  if (durationInput) {
    durationInput.addEventListener('input', updateCaloriesPreview);
  }

  // Listeners на альтернативні метрики (кроки/км)
  ['activitySteps', 'activityDistance'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', updateCaloriesPreview);
  });
}

// Показує/ховає поле метрики (кроки/км) залежно від типу активності.
// Для активностей без метрики лишається лише поле «Хвилин».
function updateActivityFields(activityType) {
  const config = ACTIVITY_METRICS[activityType];
  const stepsField = document.getElementById('activityStepsField');
  const distanceField = document.getElementById('activityDistanceField');

  if (stepsField) stepsField.hidden = config?.metric !== 'steps';
  if (distanceField) distanceField.hidden = config?.metric !== 'distance';
}

// Єдиний розрахунок калорій для preview і збереження.
// Повертає { calories, duration, steps, distance } або null, якщо даних бракує.
// Метрика (кроки/км) у пріоритеті; якщо вона порожня — рахуємо за хвилинами.
function computeActivityCalories(activityType) {
  if (!activityType) return null;

  const duration = parseInt(document.getElementById('activityDuration')?.value || 0, 10) || 0;
  const config = ACTIVITY_METRICS[activityType];
  let metricValue = 0;

  if (config) {
    metricValue = parseFloat(document.getElementById(config.inputId)?.value || 0) || 0;
  }

  // Розрахунок за метрикою (кроки/км) — у пріоритеті
  if (config && metricValue > 0) {
    const calories = config.calc(metricValue, getUserWeightKg());
    return {
      calories,
      duration,
      steps: config.metric === 'steps' ? Math.round(metricValue) : null,
      distance: config.metric === 'distance' ? metricValue : null,
    };
  }

  // Інакше — за часом
  if (duration > 0) {
    const caloriesPerMin = ACTIVITIES[activityType]?.caloriesPerMinute ?? 5;
    return { calories: Math.round(caloriesPerMin * duration), duration, steps: null, distance: null };
  }

  return null;
}

function updateCaloriesPreview() {
  const activityType = document.getElementById('activityTypeInput')?.value;
  const previewEl = document.getElementById('previewCalories');

  if (!previewEl) return;

  const result = computeActivityCalories(activityType);

  if (result) {
    previewEl.textContent = `${result.calories} ${t('kcalShort')}`;
    previewEl.classList.add('has-value');
  } else {
    previewEl.textContent = '— ' + t('kcalShort');
    previewEl.classList.remove('has-value');
  }
}

function setupActivityForm() {
  const addBtn = document.getElementById('addActivityBtn');

  if (!addBtn) return;

  // Видаляємо старі listeners
  const newBtn = addBtn.cloneNode(true);
  addBtn.parentNode.replaceChild(newBtn, addBtn);

  newBtn.addEventListener('click', async () => {
    const activityType = document.getElementById('activityTypeInput')?.value;
    const durationEl = document.getElementById('activityDuration');

    if (!activityType) return showToast(t('selectActivityType'), 'error');

    const result = computeActivityCalories(activityType);
    // Для ходьби/велосипеда достатньо метрики (кроки/км) АБО хвилин;
    // для решти — потрібні хвилини. computeActivityCalories повертає null, якщо бракує даних.
    if (!result) {
      const config = ACTIVITY_METRICS[activityType];
      return showToast(config ? t('enterDurationOrMetric') : t('enterDuration'), 'error');
    }

    const activityData = ACTIVITIES[activityType];
    const activityLabel = activityData ? activityData.label : t('activityLabel');
    const activityIcon  = activityData ? activityData.icon  : '';
    const caloriesBurned = result.calories;
    const duration = result.duration;

    const activity = {
      id: Date.now(),
      type: activityType,
      label: activityLabel,
      icon:  activityIcon,
      duration,
      steps: result.steps,
      distance: result.distance,
      calories: caloriesBurned,
      date: new Date().toISOString(),
      dateFormatted: new Date().toLocaleDateString(dateLocale(), {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }),
      time: new Date().toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }),
    };

    const saved = await saveActivityToSupabase(activity);
    if (!saved) {
      showToast(t('activitySaveError'), 'error');
      return;
    }

    // Clear form
    if (durationEl) durationEl.value = '';
    const stepsEl = document.getElementById('activitySteps');
    const distanceEl = document.getElementById('activityDistance');
    if (stepsEl) stepsEl.value = '';
    if (distanceEl) distanceEl.value = '';
    document.getElementById('activityTypeInput').value = '';
    const triggerSpan = document.querySelector('#activityTypeSelect .custom-select__trigger span');
    if (triggerSpan) triggerSpan.textContent = t('selectActivityPlaceholder');
    document
      .querySelectorAll('#activityTypeSelect .custom-select__option')
      .forEach((o) => o.classList.remove('selected'));
    updateActivityFields('');
    updateCaloriesPreview();

    updateTodayStats();
    renderActivityHistory(currentPeriod);
    initActivityChart();

    showToast(formatText('activityBurnedToast', { label: activityLabel, calories: caloriesBurned }));
  });
}

async function deleteActivity(activityId) {
  const ok = await deleteActivityFromSupabase(activityId);
  if (!ok) {
    showToast(t('deleteError'), 'error');
    return;
  }

  updateTodayStats();
  renderActivityHistory(currentPeriod);
  initActivityChart();
}

window.deleteActivity = deleteActivity;

function updateTodayStats() {
  const history = getActivityHistory();
  const today = new Date().toDateString();

  const todayActivities = history.filter((a) => new Date(a.date).toDateString() === today);

  const totalCalories = todayActivities.reduce((sum, a) => sum + a.calories, 0);
  const totalMinutes = todayActivities.reduce((sum, a) => sum + a.duration, 0);
  const totalCount = todayActivities.length;

  const caloriesEl = document.getElementById('todayCaloriesBurned');
  const minutesEl = document.getElementById('todayActiveMinutes');
  const countEl = document.getElementById('todayActivitiesCount');

  if (caloriesEl) caloriesEl.textContent = totalCalories;
  if (minutesEl) minutesEl.textContent = totalMinutes;
  if (countEl) countEl.textContent = totalCount;

  updateCalorieImpact(totalCalories);
  setAccountItem(STORAGE_KEYS.TODAY_BURNED_CALORIES, totalCalories);
}

function updateCalorieImpact(burnedCalories) {
  const baseCalories = parseInt(getAccountItem(STORAGE_KEYS.DAILY_CALORIES, 0) ?? 0);
  const totalCalories = baseCalories + burnedCalories;

  const baseEl = document.getElementById('impactBaseCalories');
  const burnedEl = document.getElementById('impactBurnedCalories');
  const totalEl = document.getElementById('impactTotalCalories');

  const kc = t('kcalShort');
  if (baseEl) baseEl.textContent = baseCalories ? `${baseCalories} ${kc}` : '—';
  if (burnedEl) burnedEl.textContent = `${burnedCalories} ${kc}`;
  if (totalEl) totalEl.textContent = baseCalories ? `${totalCalories} ${kc}` : '—';
}

function setupPeriodFilter() {
  const buttons = document.querySelectorAll('.period-btn');

  buttons.forEach((btn) => {
    // Видаляємо старі listeners
    const newBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(newBtn, btn);

    newBtn.addEventListener('click', () => {
      document.querySelectorAll('.period-btn').forEach((b) => b.classList.remove('active'));
      newBtn.classList.add('active');
      currentPeriod = newBtn.dataset.period;
      renderActivityHistory(currentPeriod);
    });
  });
}

function renderActivityHistory(period) {
  const container = document.getElementById('activityHistoryList');
  if (!container) return;

  // Делегування кліку по кнопках видалення (без inline onclick, CSP).
  // Вішаємо один раз — рендер викликається багато разів при зміні періоду.
  if (!container.dataset.deleteDelegated) {
    container.dataset.deleteDelegated = '1';
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('.activity-item__delete');
      if (!btn) return;
      const item = btn.closest('.activity-item');
      const id = item?.dataset.id;
      if (id != null) deleteActivity(Number(id));
    });
  }

  let history = getActivityHistory();
  const now = new Date();

  if (period === 'week') {
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    history = history.filter((a) => new Date(a.date) >= weekAgo);
  } else if (period === 'month') {
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    history = history.filter((a) => new Date(a.date) >= monthAgo);
  }

  if (history.length === 0) {
    container.innerHTML = `<div class="activity-history-empty"><span class="empty-icon">${iconRun}</span><p>${t('noActivityRecords')}</p></div>`;
    return;
  }

  const grouped = {};
  history.forEach((activity) => {
    const dateKey = activity.dateFormatted;
    if (!grouped[dateKey]) grouped[dateKey] = [];
    grouped[dateKey].push(activity);
  });

  let html = '';
  for (const [date, activities] of Object.entries(grouped)) {
    const dayTotal = activities.reduce((sum, a) => sum + a.calories, 0);
    const dayMinutes = activities.reduce((sum, a) => sum + a.duration, 0);

    html += `<div class="activity-day-group"><div class="activity-day-header"><span class="activity-day-date">${date}</span><span class="activity-day-total">${dayTotal} ${t('kcalShort')} • ${dayMinutes} ${t('minShort')}</span></div><div class="activity-day-items">`;

    activities.forEach((activity) => {
      // Якщо є метрика (кроки/км) — показуємо її замість хвилин
      let metricText;
      if (activity.steps) {
        metricText = `${activity.steps} ${t('stepsShort')}`;
      } else if (activity.distance) {
        metricText = `${activity.distance} ${t('kmShort')}`;
      } else {
        metricText = `${activity.duration} ${t('minShort')}`;
      }
      html += `
        <div class="activity-item" data-id="${activity.id}">
          <div class="activity-item__icon">${activity.icon || ''}</div>
          <div class="activity-item__info">
            <span class="activity-item__name">${activity.label || activity.name || ''}</span>
            <span class="activity-item__details">${metricText} • ${activity.time}</span>
          </div>
          <div class="activity-item__calories">
            <span class="activity-item__calories-value">-${activity.calories}</span>
            <span class="activity-item__calories-label">${t('kcalShort')}</span>
          </div>
          <button class="activity-item__delete" title="${t('delete')}">${iconXCircle}</button>
        </div>
      `;
    });

    html += `</div></div>`;
  }

  container.innerHTML = html;
}

function initActivityChart() {
  const container = document.getElementById('activityChartCanvas');
  if (!container) return;

  const history = getActivityHistory();
  const now = new Date();

  const days = [];
  const caloriesData = [];

  for (let i = 29; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const dateStr = date.toDateString();
    const dateLabel = date.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' });

    days.push(dateLabel);

    const dayActivities = history.filter((a) => new Date(a.date).toDateString() === dateStr);
    const dayCalories = dayActivities.reduce((sum, a) => sum + a.calories, 0);
    caloriesData.push(dayCalories);
  }

  if (activityChart) activityChart.destroy();

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  activityChart = new ApexCharts(container, {
    series: [{ name: t('burnedKcal'), data: caloriesData }],
    chart: {
      type: 'bar',
      height: 280,
      toolbar: { show: false },
      background: 'transparent',
      fontFamily: 'inherit',
      animations: { enabled: true, speed: 400 },
      dropShadow: { enabled: true, top: 4, blur: 8, opacity: 0.12 },
    },
    plotOptions: { bar: { borderRadius: 5, columnWidth: '55%' } },
    fill: {
      type: 'gradient',
      gradient: { shade: 'light', type: 'vertical', shadeIntensity: 0.12, opacityFrom: 1, opacityTo: 0.75, stops: [0, 100] },
    },
    colors: ['#4ab584'],
    dataLabels: { enabled: false },
    xaxis: {
      categories: days,
      tickAmount: 10,
      labels: {
        rotate: -45,
        hideOverlappingLabels: true,
        style: { colors: '#9ca3af', fontSize: '9px' },
      },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      min: 0,
      labels: {
        formatter: (v) => Math.round(v) + ' ' + t('kcalShort'),
        style: { colors: '#9ca3af', fontSize: '10px' },
      },
    },
    grid: { borderColor: 'rgba(156,163,175,0.12)', strokeDashArray: 3, padding: { right: 24, left: 8 } },
    legend: { show: false },
    tooltip: { theme: isDark ? 'dark' : 'light', y: { formatter: (v) => v + ' ' + t('kcalShort') } },
    noData: { text: t('noActivities'), style: { color: '#9ca3af', fontSize: '14px' } },
  });
  activityChart.render();
}
// =====================================
// PROFILE TABS
// =====================================

function initSidebarIcons() {
  const map = {
    profileData:   { icon: iconUser,     label: t('tabMyData') },
    weightControl: { icon: iconScale,    label: t('weightControl') },
    activity:      { icon: iconRun,      label: t('tabActivity') },
    statistics:    { icon: iconBarChart, label: t('tabStatistics') },
    settings:      { icon: iconSettings, label: t('tabSettings') },
  };
  document.querySelectorAll('.profile-sidebar__item[data-tab]').forEach(btn => {
    const entry = map[btn.dataset.tab];
    if (entry && !btn.querySelector('.nav-icon')) {
      btn.innerHTML = `<span class="nav-icon">${entry.icon}</span>${entry.label}`;
    }
  });
}

function initProfileTabs() {
  const buttons = document.querySelectorAll('.profile-sidebar__item');
  const sections = document.querySelectorAll('[data-profile-section]');

  if (!buttons.length || !sections.length) {
    console.warn('initProfileTabs: не знайдено кнопок або секцій');
    return;
  }

  // Захист від подвійної ініціалізації
  if (buttons[0]?.dataset.tabInit) return;
  buttons.forEach(b => b.dataset.tabInit = '1');

  function showSection(section) {
    section.removeAttribute('hidden');
    section.style.display = '';
  }
  function hideSection(section) {
    section.setAttribute('hidden', '');
    section.style.display = 'none';
  }

  sections.forEach((section, index) => {
    if (index === 0) showSection(section);
    else hideSection(section);
  });

  buttons.forEach(b => {
    b.classList.remove('active');
    b.setAttribute('aria-selected', 'false');
  });
  buttons[0]?.classList.add('active');
  buttons[0]?.setAttribute('aria-selected', 'true');

  const nav = buttons[0]?.closest('.profile-sidebar');
  const isMobile = () => window.innerWidth <= 1000;

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const alreadyActive = btn.classList.contains('active');

      // На мобільному: тап на активний таб = відкрити/закрити список
      if (isMobile() && alreadyActive) {
        nav?.classList.toggle('open');
        return;
      }

      // Закриваємо dropdown і перемикаємо таб
      nav?.classList.remove('open');

      buttons.forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });

      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');

      const tab = btn.dataset.tab;

      sections.forEach((section) => {
        if (section.dataset.profileSection === tab) showSection(section);
        else hideSection(section);
      });

      if (tab === 'weightControl') {
        setTimeout(() => {
          initWeightChart2();
          generateWeightAdvice();
        }, 150);
      }

      if (tab === 'activity') {
        setTimeout(initActivityTracker, 150);
      }

      if (tab === 'statistics') {
        setTimeout(initStatisticsCharts, 150);
      }
    });
  });

  // Закриваємо якщо тапнули поза навом
  document.addEventListener('click', (e) => {
    if (isMobile() && nav && !nav.contains(e.target)) {
      nav.classList.remove('open');
    }
  });

  syncWeightInputs();
}

// =====================================
// NICKNAME EDITOR
// =====================================

const _NB_MIN = 2, _NB_MAX = 25;
const _NB_ALLOWED = /^[\p{L}\p{N} \-_.]{2,25}$/u;
let _nbDebounce = null;
let _nbValid = false;

function _initNicknameEditor(user) {
  const editBtn    = document.getElementById('settingsEditName');
  const editor     = document.getElementById('nicknameEditor');
  const input      = document.getElementById('nicknameInput');
  const hint       = document.getElementById('nicknameHint');
  const saveBtn    = document.getElementById('nicknameSaveBtn');
  const cancelBtn  = document.getElementById('nicknameCancelBtn');
  const nameDisplay = document.getElementById('settingsNameDisplay');
  if (!editBtn || !editor || !input) return;

  editBtn.addEventListener('click', () => {
    input.value = nameDisplay?.textContent?.trim() === '—' ? '' : (nameDisplay?.textContent?.trim() || '');
    editor.hidden = false;
    editBtn.hidden = true;
    input.focus();
    _nbValid = false;
    saveBtn.disabled = true;
    _setNbHint(hint, formatText('nickRangeHint', { min: _NB_MIN, max: _NB_MAX }), '');
  });

  cancelBtn.addEventListener('click', () => {
    editor.hidden = true;
    editBtn.hidden = false;
  });

  input.addEventListener('input', () => {
    const val = input.value.trim();
    _nbValid = false;
    saveBtn.disabled = true;
    input.style.borderColor = '#82bf99';

    if (!val) { _setNbHint(hint, formatText('nickRangeHint', { min: _NB_MIN, max: _NB_MAX }), ''); return; }
    if (val.length < _NB_MIN) { _setNbHint(hint, formatText('nickMinHint', { min: _NB_MIN }), '#e74c3c'); input.style.borderColor = '#e74c3c'; return; }
    if (!_NB_ALLOWED.test(val)) { _setNbHint(hint, t('nickOnlyChars'), '#e74c3c'); input.style.borderColor = '#e74c3c'; return; }

    _setNbHint(hint, t('nickChecking'), '#3f7558');
    clearTimeout(_nbDebounce);
    _nbDebounce = setTimeout(() => _checkNbUnique(val), 450);
  });

  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !saveBtn.disabled) saveBtn.click(); });

  saveBtn.addEventListener('click', async () => {
    const val = input.value.trim();
    if (!_nbValid || !val) return;

    setButtonLoading(saveBtn, true, t('nickSaving'));

    const ok = await saveProfileFields(user.id, { display_name: val });

    setButtonLoading(saveBtn, false);

    if (!ok) {
      _setNbHint(hint, t('saveErrorShort'), '#e74c3c');
      return;
    }

    if (nameDisplay) nameDisplay.textContent = val;
    editor.hidden = true;
    editBtn.hidden = false;
    showToast(t('nicknameSaved'));
  });
}

async function _checkNbUnique(val) {
  const input   = document.getElementById('nicknameInput');
  const hint    = document.getElementById('nicknameHint');
  const saveBtn = document.getElementById('nicknameSaveBtn');
  if (!input) return;

  const available = await isDisplayNameAvailable(val);

  if (input.value.trim() !== val) return; // stale check

  if (available !== true) {
    _setNbHint(hint, t(available === false ? 'nickTaken' : 'saveErrorShort'), '#e74c3c');
    input.style.borderColor = '#e74c3c';
    _nbValid = false;
    if (saveBtn) saveBtn.disabled = true;
  } else {
    _setNbHint(hint, t('nickFree'), '#4ab584');
    input.style.borderColor = '#4ab584';
    _nbValid = true;
    if (saveBtn) saveBtn.disabled = false;
  }
}

function _setNbHint(el, text, color) {
  if (!el) return;
  el.textContent = text;
  el.style.color = color || '#3f7558';
}

async function fetchSettingsProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('display_name, full_name, deletion_scheduled_for')
    .eq('id', userId)
    .single();

  if (error) {
    console.warn('profiles settings fetch:', error.message);
    return null;
  }

  return data;
}

function formatDeletionDate(dateIso) {
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) return dateIso;

  return date.toLocaleDateString(dateLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function applyGdprStaticText() {
  const map = [
    ['gdprCardTitle', 'cardTitle'],
    ['gdprCardNote', 'cardNote'],
    ['gdprDeletionTitle', 'deletionTitle'],
    ['gdprExportBtn', 'exportBtn'],
  ];

  map.forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = gdprText(key);
  });

  const dangerTextEl = document.querySelector('.settings-danger__text');
  if (dangerTextEl) dangerTextEl.textContent = gdprText('dangerText');
}

function updateGdprDeletionUi(scheduledFor = null) {
  const statusEl = document.getElementById('gdprDeletionStatus');
  const deleteBtn = document.getElementById('deleteAccountBtn');
  if (!statusEl || !deleteBtn) return;

  if (scheduledFor) {
    statusEl.textContent = gdprText('deletionScheduled', {
      date: formatDeletionDate(scheduledFor),
    });
    deleteBtn.textContent = gdprText('deleteScheduledBtn');
    deleteBtn.disabled = true;
    deleteBtn.setAttribute('aria-disabled', 'true');
    return;
  }

  statusEl.textContent = gdprText('deletionIdle');
  deleteBtn.textContent = gdprText('deleteBtn');
  deleteBtn.disabled = false;
  deleteBtn.removeAttribute('aria-disabled');
}

async function handleGdprExport() {
  const exportBtn = document.getElementById('gdprExportBtn');
  if (!exportBtn) return;

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    showToast(t('authLoginFirst'), 'error');
    return;
  }

  setButtonLoading(exportBtn, true, gdprText('exportBusy'));
  startProgress();

  try {
    const response = await fetch('/api/gdpr-export', {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });

    if (!response.ok) {
      throw new Error(`GDPR export failed: ${response.status}`);
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);

    link.href = url;
    link.download = match?.[1] || 'mintofood-export.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);

    showToast(gdprText('exportReady'));
  } catch (error) {
    console.error('GDPR export error:', error);
    showToast(gdprText('exportError'), 'error');
  } finally {
    doneProgress();
    setButtonLoading(exportBtn, false);
  }
}

async function requestAccountDeletion(user) {
  const deleteBtn = document.getElementById('deleteAccountBtn');
  setButtonLoading(deleteBtn, true);

  try {
    const { error } = await supabase.rpc('soft_delete_user', { p_user_id: user.id });
    if (error) throw error;

    const profileData = await fetchSettingsProfile(user.id);
    // Знімаємо loading ДО updateGdprDeletionUi — інакше відновлення
    // innerHTML затре текст "видалення заплановано".
    setButtonLoading(deleteBtn, false);
    updateGdprDeletionUi(profileData?.deletion_scheduled_for || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString());
    showToast(gdprText('deleteRequested'));
  } catch (error) {
    console.error('GDPR delete request error:', error);
    setButtonLoading(deleteBtn, false);
    showToast(gdprText('deleteError'), 'error');
  }
}

// =====================================
// SETTINGS TAB
// =====================================

function initSettings(user) {
  applyGdprStaticText();
  updateGdprDeletionUi(null);

  // Email / name display
  const emailEl = document.getElementById('settingsEmailDisplay');
  const nameEl = document.getElementById('settingsNameDisplay');
  if (emailEl && user?.email) emailEl.textContent = user.email;
  fetchSettingsProfile(user.id).then((data) => {
    if (nameEl) {
      nameEl.textContent = data?.display_name || data?.full_name || user.user_metadata?.full_name || '';
    }
    updateGdprDeletionUi(data?.deletion_scheduled_for || null);
  });

  // Theme buttons
  function syncThemeBtns() {
    const current =
      document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    document.querySelectorAll('.settings-theme-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeSet === current);
    });
  }
  syncThemeBtns();

  document.querySelectorAll('.settings-theme-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.themeSet;
      if (theme === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
        setTheme('dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
        setTheme('light');
      }
      syncThemeBtns();
    });
  });

  // Language buttons
  function syncLangBtns() {
    const current = getLang();
    document.querySelectorAll('.settings-lang-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === current);
    });
  }
  syncLangBtns();

  document.querySelectorAll('.settings-lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.lang === getLang()) return; // вже ця мова
      setLang(btn.dataset.lang);
      // reload — як footer-перемикач: чисто перемальовує весь контент
      // (статику через applyTranslations + динамічний JS-рендер профілю).
      location.reload();
    });
  });

  const savedMeasurementSystem = normalizeMeasurementSystem(getMeasurementSystem());
  applyMeasurementSystem(savedMeasurementSystem);

  document.querySelectorAll('.settings-unit-btn').forEach((btn) => {
    btn.disabled = false;
    btn.removeAttribute('aria-disabled');
    btn.addEventListener('click', () => {
      const nextSystem = normalizeMeasurementSystem(btn.dataset.unit);
      if (nextSystem === currentMeasurementSystem) return;
      setMeasurementSystem(nextSystem);
      applyMeasurementSystem(nextSystem);
    });
  });

  // Nickname editor
  _initNicknameEditor(user);

  // Sign out from settings
  document.getElementById('settingsSignOut')?.addEventListener('click', async () => {
    await signOut();
    window.location.href = 'index.html';
  });

  document.getElementById('gdprExportBtn')?.addEventListener('click', () => {
    void handleGdprExport();
  });

  document.getElementById('deleteAccountBtn')?.addEventListener('click', () => {
    showConfirmModal({
      title: gdprText('deleteConfirmTitle'),
      message: gdprText('deleteConfirmMessage'),
      confirmText: gdprText('deleteConfirmYes'),
      cancelText: t('cancel'),
      onConfirm: () => {
        void requestAccountDeletion(user);
      },
    });
  });

  // Pending controls stay disabled so the settings UI reflects the current product state.
  ['toggleMealReminders', 'toggleWaterReminders'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = true;
    el.setAttribute('aria-disabled', 'true');
  });
}

// =====================================
// INLINE CALORIES EDIT
// =====================================

function initCaloriesInlineEdit() {
  const displayEl = document.getElementById('dailyCalories');
  const inputEl = document.getElementById('caloriesInlineInput');
  if (!displayEl || !inputEl) return;

  let editing = false;

  function startEdit() {
    if (editing) return;
    editing = true;
    const current = parseInt(getAccountItem(STORAGE_KEYS.DAILY_CALORIES, 0) ?? 0);
    inputEl.value = current || '';
    inputEl.hidden = false;
    displayEl.hidden = true;
    inputEl.focus();
    inputEl.select();
  }

  async function confirmEdit() {
    if (!editing) return;
    editing = false;

    const val = parseInt(inputEl.value);
    inputEl.hidden = true;
    displayEl.hidden = false;

    const user = getCurrentUser();
    if (!user || user.id !== authenticatedProfileUserId) return;
    if (!val || val < 500 || val > 10000) return;

    displayEl.textContent = `${val} ${t('kcalShort')}`;
    setAccountItem(STORAGE_KEYS.DAILY_CALORIES, val);

    await supabase
      .from('user_profiles')
      .upsert({ user_id: user.id, calories: val }, { onConflict: 'user_id' });
    if (getCurrentUser()?.id === user.id) showToast(t('caloriesUpdated'));
  }

  function cancelEdit() {
    if (!editing) return;
    editing = false;
    inputEl.hidden = true;
    displayEl.hidden = false;
  }

  displayEl.addEventListener('click', startEdit);
  displayEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startEdit(); }
  });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmEdit();
    if (e.key === 'Escape') cancelEdit();
  });
  inputEl.addEventListener('blur', () => { if (editing) setTimeout(confirmEdit, 80); });
}

// =====================================
// INIT
// =====================================

// Локалізований лейбл серії днів: "N днів поспіль" / "N dni z rzędu" / "N days in a row"
function _streakLabel(n) {
  const lang = getLang() === 'uk' ? 'ua' : getLang();
  if (lang === 'pl') return `${n === 1 ? 'dzień' : 'dni'} z rzędu`;
  if (lang === 'en') return `${n === 1 ? 'day' : 'days'} in a row`;
  return pluralUA(n, ['день', 'дні', 'днів']) + ' поспіль';
}

async function loadProfileStreak(userId) {
  const currentEl = document.getElementById('profileCurrentStreak');
  const longestEl = document.getElementById('profileLongestStreak');
  const wordEl = document.getElementById('profileStreakWord');
  if (!currentEl) return;

  try {
    const { data } = await supabase.rpc('get_current_streak', { p_user_id: userId });
    const s = data?.[0];
    if (s) {
      currentEl.textContent = s.current_streak;
      if (wordEl) wordEl.textContent = _streakLabel(s.current_streak);
      if (longestEl) longestEl.textContent = s.longest_streak;
    }
  } catch {
    // silent fail
  }
}

let authenticatedProfileInitPromise = null;
let authenticatedProfileUserId = null;

async function initAuthenticatedProfile(user) {
  initCustomSelect('genderSelect', 'genderInput');
  initCustomSelect('activitySelect', 'activityInput');
  initCustomSelect('goalSelect', 'goalInput');

  initCaloriesInlineEdit();
  recordWeightBtn?.addEventListener('click', recordNewWeight);

  initSelectsGlobalListener();
  await loadProfileFromSupabase(user);
  if (getCurrentUser()?.id !== user.id) return;

  // Streak і checklist — незалежні блоки. Checklist не повинен зникати лише
  // через те, що RPC серії для нового акаунта відповідає із затримкою.
  // Запускаємо обидва запити паралельно й не блокуємо решту профілю.
  void loadProfileStreak(user.id);
  void initOnboardingChecklist(user);

  initWeightChart();
  initSidebarIcons();
  initProfileTabs();
  initSettings(user);
}

function ensureAuthenticatedProfile(user) {
  if (!user || getCurrentUser()?.id !== user.id) return Promise.resolve();
  if (!authenticatedProfileInitPromise) {
    authenticatedProfileUserId = user.id;
    authenticatedProfileInitPromise = initAuthenticatedProfile(user).catch((error) => {
      authenticatedProfileInitPromise = null;
      throw error;
    });
  }
  return authenticatedProfileInitPromise;
}

async function initProfile() {
  const user = await initAuth((event, user) => {
    if (user && authenticatedProfileUserId && user.id !== authenticatedProfileUserId) {
      window.location.reload();
      return;
    }

    if (event === 'SIGNED_IN' && user) {
      // Не запускаємо Supabase-запити всередині auth callback: від'єднуємо
      // повну ініціалізацію профілю від внутрішнього auth-lock.
      window.setTimeout(() => {
        void ensureAuthenticatedProfile(user).catch((error) => {
          console.error('[profile] Не вдалося ініціалізувати профіль після входу:', error);
        });
      }, 0);
    }

    if (event === 'SIGNED_OUT') {
      // Профіль містить приватні дані й не має лишатися відкритим після logout.
      // Не підставляємо кеш localStorage: це повертало на екран ім'я, email і
      // параметри щойно відключеного користувача, особливо при виході з хедера.
      window.location.replace('index.html');
    }
  });

  document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    Object.values(statisticsCharts).forEach((chart) => {
      if (chart) chart.destroy();
    });
    if (weightChart) weightChart.destroy();
    if (weightChart2) weightChart2.destroy();
    if (activityChart) activityChart.destroy();

    await signOut();
    window.location.href = 'index.html';
  });

  if (!user) {
    openAuthModal();
    return;
  }

  await ensureAuthenticatedProfile(user);
}

// =====================================
// PROGRESS CHECKLIST ПЕРШИХ КРОКІВ (Фаза 16)
// =====================================
// Стан виводиться з реальних даних (нуль нових колонок/прапорів):
// ціль = user_profiles заповнений, meal/рецепт = count>0,
// вода = >=5 різних днів. Коли все виконано — блок зникає назавжди.

async function initOnboardingChecklist(user) {
  const box = document.getElementById('onboardingChecklist');
  if (!box || !user) return;

  try {
    const [profileRes, mealsRes, recipesRes, waterRes] = await Promise.all([
      supabase.from('user_profiles').select('age, height, weight').eq('user_id', user.id).maybeSingle(),
      supabase.from('meals').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
      supabase.from('recipes').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
      supabase.from('water').select('date').eq('user_id', user.id).limit(1000),
    ]);

    const p = profileRes.data;
    const waterDays = new Set((waterRes.data || []).map((r) => r.date)).size;

    const items = [
      { key: 'chkGoal',   done: !!(p && p.age && p.height && p.weight), href: null },
      { key: 'chkMeal',   done: (mealsRes.count ?? 0) > 0,   href: 'index.html' },
      { key: 'chkRecipe', done: (recipesRes.count ?? 0) > 0, href: 'recipes.html' },
      { key: 'chkWater',  done: waterDays >= 5,              href: 'index.html', progress: `${Math.min(waterDays, 5)}/5` },
    ];

    const doneCount = items.filter((i) => i.done).length;
    if (doneCount === items.length) return; // все зроблено — не показуємо

    box.innerHTML = `
      <div class="profile-checklist__title">
        <span>${t('chkTitle')}</span>
        <span class="profile-checklist__count">${doneCount}/${items.length}</span>
      </div>
      <ul class="profile-checklist__list">
        ${items.map((i) => {
          const label = `${t(i.key)}${!i.done && i.progress ? ` · ${i.progress}` : ''}`;
          const inner = `<span class="profile-checklist__mark" aria-hidden="true">${i.done ? '✓' : ''}</span><span>${label}</span>`;
          return `<li class="profile-checklist__item ${i.done ? 'profile-checklist__item--done' : ''}">
            ${!i.done && i.href ? `<a href="${i.href}">${inner}</a>` : inner}
          </li>`;
        }).join('')}
      </ul>
    `;

    // "Налаштувати ціль" веде на вкладку "Мої дані" цієї ж сторінки
    if (!items[0].done) {
      const firstItem = box.querySelector('.profile-checklist__item');
      firstItem.style.cursor = 'pointer';
      firstItem.addEventListener('click', () => {
        document.querySelector('.profile-sidebar__item[data-tab="profileData"]')?.click();
        document.getElementById('profileDataSection')?.scrollIntoView({ behavior: 'smooth' });
      });
    }

    box.hidden = false;
  } catch (e) {
    console.warn('[checklist] не вдалося зібрати стан:', e);
  }
}

// =====================================
// FORM SUBMIT
// =====================================

if (form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = getCurrentUser();
    if ((user?.id ?? null) !== authenticatedProfileUserId) return;

    const age = +form.age.value;
    const height = displayHeightToCm(form.height.value, currentMeasurementSystem);
    const weight = displayWeightToKg(form.weight.value, currentMeasurementSystem);

    // Розрахунок добової норми — через спільний health-core (єдине джерело
    // формули для Food + Fit, див. docs/minto-food-fit-shared-health-plan.md).
    const norm = calcDailyNorm({
      gender: genderInput.value,
      age,
      height,
      weight,
      activity: activityInput.value,
      goal: goalInput.value,
    });

    const data = {
      gender: genderInput.value,
      activity: activityInput.value,
      goal: goalInput.value,
      age,
      height,
      weight,
      calories: norm.calories,
      protein: norm.protein,
      fat: norm.fat,
      carbs: norm.carbs,
      water: norm.water,
      target_weight: targetWeightInput
        ? displayWeightToKg(targetWeightInput.value, currentMeasurementSystem)
        : null,
    };

    renderAll(data);
    if (user) await saveProfileToSupabase(data, user);
  });
}

document.addEventListener('DOMContentLoaded', initProfile);
