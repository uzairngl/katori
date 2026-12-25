// The backup file. Pure functions, checked by tests/backup.test.js.
// A backup is someone else's file until proven otherwise, so every value is
// checked and only known fields are kept. An API key must never be added here.
import { OVERRIDE_RANGES, RANGES, validateProfile } from './calc.js';
import { isDishId, USUAL } from './dishes.js';
import { DEFAULT_KITCHEN, KITCHEN_RANGES, MAX_GRAMS, MEALS, OILINESS } from './nutrition.js';

const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);
const between = (n, lo, hi) => isNumber(n) && n >= lo && n <= hi;
const isText = (t, max) => typeof t === 'string' && t.length > 0 && t.length <= max;
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const isNutrients = (n) => Array.isArray(n) && n.length === 6 && n.every((v) => between(v, 0, 100000));
const isObject = (o) => typeof o === 'object' && o !== null && !Array.isArray(o);

// 1: before saved dishes. 2: with them. 3: with weight and waist.
const VERSION = 3;

export function makeBackup({ profile, overrides, kitchen, learned, log, days, dishes, body }, now = new Date()) {
  return JSON.stringify({ app: 'katori', version: VERSION, savedAt: now.toISOString(), profile, overrides, kitchen, learned, log, days, dishes, body });
}

function cleanFood(f) {
  if (!isObject(f) || !isText(f.name, 80) || !isNutrients(f.n) || !Array.isArray(f.portions)) return null;
  const id = String(f.id).slice(0, 80);
  if (f.guessed === true) { // named and estimated by the AI, with a weight
    const [unit, size] = f.portions[0] ?? [];
    if (!isText(unit, 40) || !between(size, 0.01, MAX_GRAMS) || !between(f.spread, 0, 1)) return null;
    return { id, name: f.name, guessed: true, n: f.n, portions: [[unit, size]], spread: f.spread, src: 'yours' };
  }
  return { id, name: f.name, custom: true, n: f.n, portions: [['portion', 100]], spread: 0.1, src: 'yours' };
}

function cleanEntry(e) {
  const fine = isObject(e) && isText(e.id, 80) && isDay(e.day) && isNumber(e.at) && Object.hasOwn(MEALS, e.meal ?? '')
    && isText(e.name, 80) && isText(e.unit, 40) && between(e.qty, 0.01, MAX_GRAMS) && between(e.grams, 0.01, MAX_GRAMS)
    && isNutrients(e.n) && between(e.spread, 0, 1);
  if (!fine) return null;
  const { id, day, at, meal, name, unit, qty, grams, n, spread } = e;
  const entry = { id, day, at, meal, name, unit, qty, grams, n, spread };
  if (isText(e.foodId, 80)) entry.foodId = e.foodId;
  if (Object.hasOwn(OILINESS, e.oiliness ?? '')) entry.oiliness = e.oiliness;
  if (e.custom === true) entry.custom = true;
  if (e.food) {
    entry.food = cleanFood(e.food);
    if (!entry.food) return null;
  }
  return entry;
}

function cleanDish(d) {
  const portion = (p) => Array.isArray(p) && isText(p[0], 40) && (between(p[1], 0.01, MAX_GRAMS) || p[1] === 'katori' || p[1] === 'roti');
  const fine = isObject(d) && isDishId(d.id) && isText(d.id, 80) && isText(d.name, 80) && isNutrients(d.n) && between(d.spread, 0, 1)
    && (d.density == null || between(d.density, 0.1, 3))
    && Array.isArray(d.portions) && d.portions.length > 0 && d.portions.length <= 12 && d.portions.every(portion)
    && d.portions[0][0] === USUAL && isNumber(d.portions[0][1]);
  if (!fine) return null;
  return {
    id: d.id, name: d.name, ...(d.custom === true && { custom: true }), ...(d.density && { density: d.density }),
    n: d.n, portions: d.portions.map(([name, size]) => [name, size]), spread: d.spread, src: 'dish',
  };
}

function cleanBody(b) {
  if (!isObject(b) || !isDay(b.day)) return null;
  const record = { day: b.day };
  for (const key of ['weightKg', 'waistCm']) {
    if (b[key] == null) continue;
    if (!between(b[key], ...RANGES[key])) return null;
    record[key] = b[key];
  }
  return Object.keys(record).length > 1 ? record : null;
}

function cleanProfile(p) {
  if (!isObject(p) || Object.keys(validateProfile(p)).length || !isObject(p.units) || !isDay(p.ageSetOn)) return null;
  const { age, sex, heightCm, weightKg, activity, goal, pace, goalWeightKg, bodyFat, waistCm, ageSetOn } = p;
  const units = {
    height: p.units.height === 'cm' ? 'cm' : 'ft',
    weight: p.units.weight === 'lb' ? 'lb' : 'kg',
    waist: p.units.waist === 'cm' ? 'cm' : 'in',
  };
  return { age, sex, heightCm, weightKg, activity, goal, pace: isNumber(pace) ? pace : 0, goalWeightKg, bodyFat, waistCm, ageSetOn, units, v: 1 };
}

/** Returns { settings, log, days, dishes, body, savedAt } ready to store, or { error }. */
export function readBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "That file isn't a Katori backup." };
  }
  if (!isObject(data) || data.app !== 'katori') return { error: "That file isn't a Katori backup." };
  if (data.version > VERSION) return { error: 'That backup was made by a newer version of Katori. Update the app first.' };
  const dishes = data.version === 1 ? [] : Array.isArray(data.dishes) ? data.dishes.map(cleanDish) : [null];
  const body = !(data.version >= 3) ? [] : Array.isArray(data.body) ? data.body.map(cleanBody) : [null];
  const profile = cleanProfile(data.profile);
  if (!profile || !Array.isArray(data.log) || !Array.isArray(data.days)) return { error: 'That backup is damaged, so nothing was changed.' };
  const log = data.log.map(cleanEntry);
  if (log.includes(null)) return { error: 'Some entries in that backup are damaged, so nothing was changed.' };

  if (dishes.includes(null)) return { error: 'Some saved dishes in that backup are damaged, so nothing was changed.' };
  if (body.includes(null)) return { error: 'Some measurements in that backup are damaged, so nothing was changed.' };

  const overrides = {};
  for (const [key, range] of Object.entries({ kcal: [500, 6000], ...OVERRIDE_RANGES }))
    if (between(data.overrides?.[key], ...range)) overrides[key] = data.overrides[key];
  const kitchen = { ...DEFAULT_KITCHEN };
  for (const [key, range] of Object.entries(KITCHEN_RANGES))
    if (between(data.kitchen?.[key], ...range)) kitchen[key] = data.kitchen[key];
  if (Object.hasOwn(OILINESS, data.kitchen?.oiliness ?? '')) kitchen.oiliness = data.kitchen.oiliness;
  const days = data.days.filter((d) => isObject(d) && isDay(d.day) && between(d.kcal, 0, 10000)).map(({ day, kcal }) => ({ day, kcal }));
  const learned = isObject(data.learned) && between(data.learned.offset, -3000, 3000) && isDay(data.learned.on)
    ? { offset: data.learned.offset, on: data.learned.on } : null;
  return { settings: { profile, overrides, kitchen, learned }, log, days, dishes, body, savedAt: isText(data.savedAt, 40) ? data.savedAt : null };
}
