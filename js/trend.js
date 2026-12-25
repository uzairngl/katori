// Trends and target suggestions. Pure functions, checked by tests/trend.test.js.
//
// Energy in minus energy stored is energy burned. So the average of the food log,
// corrected by how fast weight moves, gives maintenance calories for this person.
// If the log always misses a little, maintenance comes out just as much too low, and
// the target still works, because it is compared with the same log.
//   Method checked against lab measurements: doi.org/10.3945/ajcn.115.111070
//   7700 kcal per kg is too high for lean people: doi.org/10.1038/sj.ijo.0803720
import { bmrOf, calculate, KCAL_PER_KG, RANGES } from './calc.js';
import { addDays, dateOf } from './nutrition.js';

export const NEED = { days: 21, weighIns: 8, logged: 0.75 };
const WINDOW = 28;
const SETTLE = 5; // after a diet starts or changes, the first days are mostly water
const TARGET_MOVED = 150;
const SMALLEST_CHANGE = 100;
const BIGGEST_CHANGE = 300; // one step at a time
const SNOOZE = 14;
const DRIFT_KG = 2;

/** Whole days since 1970, so gaps are right across months and clock changes. */
export const dayNumber = (day) => {
  const d = dateOf(day);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
};
const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const byDay = (a, b) => (a.day < b.day ? -1 : 1);

/** Weighted straight line through the points: its height at `x` and its slope. */
function line(xs, ys, weights, x) {
  const total = weights.reduce((a, b) => a + b, 0);
  const mx = xs.reduce((a, v, i) => a + v * weights[i], 0) / total;
  const my = ys.reduce((a, v, i) => a + v * weights[i], 0) / total;
  let sxx = 0;
  let sxy = 0;
  xs.forEach((v, i) => { sxx += weights[i] * (v - mx) ** 2; sxy += weights[i] * (v - mx) * (ys[i] - my); });
  const slope = sxx > 1e-9 ? sxy / sxx : 0;
  return { at: my + slope * (x - mx), slope, mx, my, sxx };
}

/** Smooths out daily ups and downs. `points` are { day, value }; near ones count most. */
export function smooth(points, width = 14) {
  const xs = points.map((p) => dayNumber(p.day));
  const ys = points.map((p) => p.value);
  return points.map((p, i) => {
    const weights = xs.map((x) => (1 - Math.min(1, Math.abs(x - xs[i]) / width) ** 3) ** 3);
    return { ...p, trend: line(xs, ys, weights, xs[i]).at };
  });
}

/** Straight-line change per day, with how unsure it is (one standard error). */
export function slopeOf(points) {
  if (points.length < 3) return null;
  const xs = points.map((p) => dayNumber(p.day));
  const ys = points.map((p) => p.value);
  const fit = line(xs, ys, xs.map(() => 1), 0);
  if (fit.sxx < 1e-9) return null;
  const off = ys.reduce((a, y, i) => a + (y - (fit.my + fit.slope * (xs[i] - fit.mx))) ** 2, 0);
  return { perDay: fit.slope, error: Math.sqrt(off / (xs.length - 2) / fit.sxx), span: Math.max(...xs) - Math.min(...xs) };
}

/** One kind of measurement as { day, value }, oldest first. */
export const series = (body, key) =>
  body.filter((b) => Number.isFinite(b[key])).sort(byDay).map((b) => ({ day: b.day, value: b[key] }));

/** First day whose food and weight can be compared: past the watery start of a diet. */
function settledFrom(logged, today) {
  let from = addDays(logged[0].day, SETTLE);
  logged.forEach((t, i) => {
    if (i && Math.abs(t.target - logged[i - 1].target) >= TARGET_MOVED) from = addDays(t.day, SETTLE);
  });
  const earliest = addDays(today, -WINDOW);
  return from > earliest ? from : earliest;
}

/**
 * Compares the food log with the weight trend. `totals` come from dailyTotals and
 * `state` holds profile (with today's age), overrides, learned and snoozedOn.
 *
 * `status` is one of:
 *   waiting  not enough data yet; `progress` says what is missing
 *   noisy    enough data, but too scattered to trust
 *   missing  the log is so low that food must be missing from it
 *   steady   the target is right, within the margin of error
 *   suggest  a better target; `next` is what to save if the user agrees
 */
export function assess({ body, totals, state, today }) {
  const { profile, overrides, learned, snoozedOn } = state;
  const current = calculate(profile, overrides, learned);
  const bmr = bmrOf(profile);
  const weights = series(body, 'weightKg').filter((p) => p.day <= today);
  const recent = weights.filter((p) => p.day >= addDays(today, -WINDOW));
  const found = { status: 'waiting', current, weightNow: null, perWeek: null, tooFast: false, drift: null };
  found.snoozed = Boolean(snoozedOn) && daysBetween(snoozedOn, today) < SNOOZE;

  if (weights.length) found.weightNow = smooth(weights).at(-1).trend;
  const pace = slopeOf(recent);
  if (pace && pace.span >= 10 && recent.length >= 4) found.perWeek = pace.perDay * 7;
  // Twice the error, so a watery week doesn't raise an alarm.
  if (pace && pace.span >= 14 && recent.length >= NEED.weighIns)
    found.tooFast = -(pace.perDay + 2 * pace.error) * 7 > Math.min(found.weightNow * 0.01, 0.9);

  const inRange = found.weightNow >= RANGES.weightKg[0] && found.weightNow <= RANGES.weightKg[1];
  if (recent.length >= 3 && inRange && Math.abs(found.weightNow - profile.weightKg) >= DRIFT_KG) {
    const moved = { ...profile, weightKg: Math.round(found.weightNow * 10) / 10 };
    found.drift = { profile: moved, result: calculate(moved, overrides, learned) };
  }

  // Today isn't finished. Days far below what a body burns at rest look half-logged.
  const logged = totals.filter((t) => t.day < today).sort(byDay);
  const settled = logged.length ? settledFrom(logged, today) : today;
  const inside = weights.filter((p) => p.day >= settled);
  // Food and weight must cover the same days, so start at the first weigh-in.
  const from = inside[0]?.day ?? today;
  const length = Math.max(0, daysBetween(from, today));
  const full = logged.filter((t) => t.day >= from && t.n[0] >= bmr * 0.5);
  const span = inside.length > 1 ? daysBetween(inside[0].day, inside.at(-1).day) : 0;
  found.progress = [
    { name: 'days', have: Math.min(length, NEED.days), need: NEED.days },
    { name: 'weighIns', have: inside.length, need: NEED.weighIns },
    { name: 'logged', have: full.length, need: Math.ceil(Math.max(length, NEED.days) * NEED.logged) },
  ];
  found.enough = found.progress.every((p) => p.have >= p.need);
  if (!found.enough || span < NEED.days - 3) return { ...found, spreadOut: found.enough };

  const slope = slopeOf(inside);
  const eaten = full.map((t) => t.n[0]);
  const average = mean(eaten);
  const stored = slope.perDay * KCAL_PER_KG;
  const scatter = Math.sqrt(eaten.reduce((a, v) => a + (v - average) ** 2, 0) / (eaten.length - 1));
  const unlogged = Math.max(0, 1 - eaten.length / length);
  // 90% sure, from three things: the weight line, 7700 not being exact, and days without a log.
  const margin = 1.64 * Math.hypot(slope.error * KCAL_PER_KG, 0.1 * stored, (scatter / Math.sqrt(eaten.length)) * Math.sqrt(unlogged));
  const burned = average - stored;
  Object.assign(found, { average, burned, margin, days: length, slopePerWeek: slope.perDay * 7 });

  if (burned < bmr) return { ...found, status: 'missing' };
  if (margin > 400 || burned > bmr * 2.5) return { ...found, status: 'noisy' };

  const moved = { ...profile, weightKg: Math.round(found.weightNow * 10) / 10 };
  const { kcal: _own, ...others } = overrides;
  const plan = (maintenance) => {
    const offset = Math.round(maintenance - calculate(moved, others).formulaMaintenance);
    return { learned: { offset, on: today }, result: calculate(moved, others, { offset }) };
  };
  let next = plan(burned);
  const now = current.kcal.value;
  const change = next.result.kcal.value - now;
  if (Math.abs(change) < Math.max(SMALLEST_CHANGE, margin)) return { ...found, status: 'steady' };
  const capped = Math.abs(change) > BIGGEST_CHANGE;
  if (capped) next = plan(burned - change + Math.sign(change) * BIGGEST_CHANGE);
  if (Math.abs(next.result.kcal.value - now) < SMALLEST_CHANGE) return { ...found, status: 'steady' };
  return {
    ...found, status: 'suggest', capped, change: next.result.kcal.value - now,
    next: { profile: moved, overrides: others, ...next },
  };
}

/** Weight holding while the waist shrinks: what losing fat and keeping muscle looks like. */
export function isRecomposing(body, today) {
  const since = addDays(today, -56);
  const pace = (key) => { const p = series(body, key).filter((x) => x.day >= since); const s = slopeOf(p); return s && s.span >= 21 ? s : null; };
  const [weight, waist] = [pace('weightKg'), pace('waistCm')];
  return Boolean(weight && waist) && Math.abs(weight.perDay * 7) < 0.15 && (waist.perDay + waist.error) * 7 < -0.15;
}
