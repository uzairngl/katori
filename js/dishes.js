// Saved dishes. Pure functions, checked by tests/dishes.test.js.
// A saved dish has the same shape as a food, so it is measured and logged the
// same way. `n` is per 100 g with the ghee already in it. A dish with no known
// weight has `custom: true` and counts one portion as 100 g.
import { flatten } from './nutrition.js';

export const USUAL = 'usual portion';
export const isDish = (food) => food.src === 'dish';
export const isDishId = (id) => typeof id === 'string' && id.startsWith('dish-');
export const usualGrams = (dish) => dish.portions[0][1];

/** `numbers` are the nutrients in one usual portion of `grams`. */
export function makeDish({ id, name, from, numbers, grams }) {
  const size = from.custom ? 100 : grams;
  return {
    id, name,
    ...(from.custom && { custom: true }),
    ...(from.density && { density: from.density }),
    n: numbers.map((v) => (v * 100) / size),
    portions: [[USUAL, size], ...(from.custom ? [] : from.portions.filter(([unit]) => unit !== USUAL))],
    spread: from.spread, src: 'dish',
  };
}

/**
 * Suggests the rest when the weight or calories of a portion are corrected.
 * A new weight scales everything. New calories scale protein, fat and carbs, but
 * not salt and potassium, because extra ghee doesn't add those.
 */
export function rescale(original, originalGrams, grams, kcal) {
  const scaled = original.map((v) => (v * grams) / originalGrams);
  if (kcal == null || !scaled[0]) return scaled;
  const share = kcal / scaled[0];
  return [kcal, scaled[1] * share, scaled[2] * share, scaled[3] * share, scaled[4], scaled[5]];
}

/** Calories the protein, fat and carbs add up to, if that is far from what was typed. */
export function macroMismatch([kcal, protein, fat, carbs]) {
  const added = protein * 4 + fat * 9 + carbs * 4;
  return added > 0 && Math.abs(added - kcal) > Math.max(50, kcal * 0.25) ? Math.round(added) : null;
}

/** Dishes usually eaten at this meal come first, then the latest used. */
export function rankDishes(dishes, entries, meal) {
  const use = new Map(dishes.map((d) => [d.id, { here: 0, last: 0 }]));
  for (const e of entries) {
    const u = use.get(e.foodId);
    if (!u) continue;
    if (e.meal === meal) u.here += 1;
    u.last = Math.max(u.last, e.at);
  }
  return [...dishes].sort((a, b) => {
    const [x, y] = [use.get(a.id), use.get(b.id)];
    return y.here - x.here || y.last - x.last || a.name.localeCompare(b.name);
  });
}

export const sameName = (a, b) => flatten(a) === flatten(b);

export const nameTaken = (dishes, name, ownId) =>
  dishes.some((d) => d.id !== ownId && d.name.trim().toLowerCase() === name.trim().toLowerCase());
