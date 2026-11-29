// Options for the recipe filters and manual recipe form.
import { MEAL_TYPES, DISH_TYPES } from './recipe-classification-values.js';
import {
  iconSunrise, iconSun, iconMoon, iconApple, iconCakeSlice, iconMug, iconBread,
  iconPorridge, iconSoup, iconSalad, iconSideDish, iconPlate, iconPasta, iconSauce,
  iconSandwich, iconCasserole, iconPancakes, iconOmelet, iconBoil,
  iconOven, iconSteam, iconGrill, iconStew, iconSoak, iconLeafRaw,
} from './icons.js';

const MEAL_ICONS = { breakfast: iconSunrise, lunch: iconSun, dinner: iconMoon, snack: iconApple };
const DISH_ICONS = {
  porridge: iconPorridge, soup: iconSoup, salad: iconSalad, side_dish: iconSideDish,
  main_course: iconPlate, pasta: iconPasta, sauce: iconSauce, sandwich: iconSandwich,
  casserole: iconCasserole, pancakes: iconPancakes, egg_dishes: iconOmelet, drinks: iconMug,
  dessert: iconCakeSlice, bakery: iconBread, appetizer: iconSideDish, pizza: iconPlate,
};

export const RECIPE_FILTER_GROUPS = [
  {
    id: 'meal_types',
    labelKey: 'filterGroupMealType',
    options: MEAL_TYPES.map(option => ({ ...option, icon: MEAL_ICONS[option.value] })),
  },
  {
    id: 'dish_types',
    labelKey: 'filterGroupDishType',
    options: DISH_TYPES.map(option => ({ ...option, icon: DISH_ICONS[option.value] })),
  },
  {
    id: 'cooking_method',
    labelKey: 'filterGroupCookingMethod',
    options: [
      { value: 'boiling',  ua: 'Варіння',          en: 'Boiling',   pl: 'Gotowanie',  icon: iconBoil },
      { value: 'frying',   ua: 'Смаження',         en: 'Frying',    pl: 'Smażenie',   icon: iconOmelet },
      { value: 'baking',   ua: 'Запікання',        en: 'Baking',    pl: 'Pieczenie',  icon: iconOven },
      { value: 'steaming', ua: 'На парі',          en: 'Steaming',  pl: 'Na parze',   icon: iconSteam },
      { value: 'grilling', ua: 'На грилі',         en: 'Grilling',  pl: 'Grillowanie', icon: iconGrill },
      { value: 'stewing',  ua: 'Тушкування',       en: 'Stewing',   pl: 'Duszenie',   icon: iconStew },
      { value: 'soaking',  ua: 'Замочування',      en: 'Soaking',   pl: 'Namaczanie', icon: iconSoak },
      { value: 'fresh',    ua: 'Без термообробки', en: 'Fresh/Raw', pl: 'Bez obróbki', icon: iconLeafRaw },
    ],
  },
];
