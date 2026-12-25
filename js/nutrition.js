// Food sums and search. Pure functions, checked by tests/nutrition.test.js.
// Nutrient lists are always [kcal, protein g, fat g, carbs g, sodium mg, potassium mg].

export const NUTRIENTS = ['kcal', 'protein', 'fat', 'carbs', 'sodium', 'potassium'];
export const GHEE = [876, 0.28, 99.5, 0, 2, 5];
export const OILINESS = { light: 0.6, usual: 1, oily: 1.5 };
export const DEFAULT_KITCHEN = { katoriMl: 200, rotiCm: 20, oiliness: 'usual' };
export const KITCHEN_RANGES = { katoriMl: [50, 800], rotiCm: [8, 45] };
export const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };
export const MAX_GRAMS = 5000;

const ROTI_GRAMS_PER_CM2 = 0.17; // about 35 g for a 16.5 cm (6.5 inch) roti

/**
 * Nutrients in 100 g. Home dishes store `n` without the cooking fat, and `ghee`
 * as grams of it in 100 g of the usual dish, so the amount can be changed.
 */
export function per100(food, oiliness = 'usual') {
  if (!food.ghee) return food.n;
  const fat = food.ghee * OILINESS[oiliness];
  const share = fat / (100 - food.ghee + fat);
  return food.n.map((v, i) => v * (1 - share) + GHEE[i] * share);
}

export function nutrientsFor(food, grams, oiliness) {
  return per100(food, oiliness).map((v) => (v * grams) / 100);
}

/** The ways this food can be measured, with grams for one of each. */
export function unitsOf(food, kitchen = DEFAULT_KITCHEN) {
  const units = food.portions.map(([name, size]) => {
    if (size === 'katori') return { name, grams: kitchen.katoriMl * (food.density ?? 1) };
    if (size === 'roti') return { name, grams: Math.PI * (kitchen.rotiCm / 2) ** 2 * ROTI_GRAMS_PER_CM2 };
    return { name, grams: size };
  });
  if (!food.custom) units.push({ name: 'grams', grams: 1 });
  return units;
}

export const sum = (lists) =>
  lists.reduce((total, n) => total.map((v, i) => v + n[i]), [0, 0, 0, 0, 0, 0]);

/** Lowest and highest likely calories, to the nearest 10. */
export function likelyRange(items) {
  let low = 0;
  let high = 0;
  for (const { kcal, spread } of items) {
    low += kcal * (1 - spread);
    high += kcal * (1 + spread);
  }
  return [Math.round(low / 10) * 10, Math.round(high / 10) * 10];
}

export function mealAt(date) {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour >= 4 && hour < 11.5) return 'breakfast';
  if (hour >= 11.5 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 18.5) return 'snack';
  return 'dinner';
}

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function dateOf(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(day, count) {
  const d = dateOf(day);
  d.setDate(d.getDate() + count);
  return dayKey(d);
}

// Search. Roman Urdu has no fixed spelling, so words are flattened first:
// daal = dal, karhai = karahi, qeema = keema.
export const flatten = (text) =>
  text.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/q/g, 'k').replace(/ph/g, 'f').replace(/h/g, '').replace(/w/g, 'v')
    .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/(.)\1+/g, '$1').trim();

function oneTypoApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (a.length === b.length)
    return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

export function searchFoods(foods, query, limit = 40) {
  const wanted = flatten(query).split(/\s+/).filter(Boolean);
  if (!wanted.length) return [];
  const found = [];
  for (const food of foods) {
    const name = flatten(food.name);
    const inName = name.split(/\s+/);
    const others = flatten(food.alt ?? '').split(/\s+/);
    let score = name.startsWith(wanted.join(' ')) ? 3 : 0;
    const all = wanted.every((w) => {
      if (inName.includes(w)) score += 4;
      else if (inName.some((x) => x.startsWith(w))) score += 3;
      else if (others.some((x) => x.startsWith(w))) score += 2;
      else if (w.length >= 4 && [...inName, ...others].some((x) => oneTypoApart(w, x))) score += 1;
      else return false;
      return true;
    });
    if (all) found.push({ food, score: score - inName.length * 0.1 });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.food);
}
