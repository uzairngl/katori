// The Progress screen: food history on one side, weight and waist on the other.
import { estimateBodyFat, num, validateProfile } from './calc.js';
import { lineChart, shortDate } from './chart.js';
import { h, icon } from './dom.js';
import { measureField, segmented, showError } from './fields.js';
import { addDays, dayKey } from './nutrition.js';
import { openSheet } from './sheet.js';
import { dayName } from './today.js';
import { isRecomposing, series, slopeOf, smooth } from './trend.js';
import { showWaist, showWeight } from './you.js';

const PAGE = 20;
const LB = 2.2046226218;
let mode = 'food';
let range = 90;
export const showBody = () => { mode = 'body'; };

export function progressView({ food, body }) {
  const slot = h('div.stack.side');
  const draw = () => slot.replaceChildren(...(mode === 'food' ? food() : body()).flat(Infinity).filter(Boolean));
  draw();
  return h('main.view', {}, h('h1', { tabindex: '-1' }, 'Progress'),
    segmented('Show', [{ value: 'food', name: 'Food' }, { value: 'body', name: 'Body' }], mode, (v) => { mode = v; draw(); }),
    slot);
}

/** "Down 0.4 kg a week", or that it is holding. */
function paceText(perWeek, unit, smallest) {
  if (perWeek == null) return null;
  if (Math.abs(perWeek) < smallest) return 'Holding steady';
  return `${perWeek < 0 ? 'Down' : 'Up'} ${num(Math.abs(perWeek), 1)} ${unit} a week`;
}

/** Slower things need a longer look: waist and body fat use eight weeks. */
function slowPace(points, today) {
  const slope = slopeOf(points.filter((p) => p.day >= addDays(today, -56)));
  return slope && slope.span >= 14 ? slope.perDay * 7 : null;
}

function measureSection({ name, unit, points, pace, smallest, least, goal, note, width }) {
  if (!points.length) return null;
  const all = smooth(points, width);
  const since = range ? addDays(dayKey(), -range) : '';
  const shown = all.filter((p) => p.day >= since);
  const last = all.at(-1);
  const readout = h('p.readout');
  const say = (p) => {
    const q = p ?? last;
    readout.textContent = `${p ? shortDate(q.day) : `Latest, ${shortDate(q.day)}`}: ${num(q.value, 1)}${unit === '%' ? '%' : ` ${unit}`}`;
  };
  say(null);
  return h('section.measure', {},
    h('div.measure-head', {}, h('h2', {}, name), pace && h('span', {}, paceText(pace.value, pace.unit ?? unit, smallest))),
    h('p.measure-now', {}, h('b', {}, num(last.trend, 1)), unit === '%' ? '%' : ` ${unit}`, all.length > 1 && h('small', {}, 'trend')),
    readout,
    shown.length > 1
      ? lineChart({ name, unit, points: shown, goal, least, onPick: say })
      : h('p.note', {}, all.length > 1 ? 'Not enough measurements in this time. Try a longer one.' : 'Measure once more on another day to see a line.'),
    note && h('p.note', {}, note));
}

const PROGRESS_NAMES = { days: 'Days to compare', weighIns: 'Weigh-ins', logged: 'Days of food logged' };

/** Says where the comparison of food and weight stands. */
function targetCheck(check, units, onReview) {
  const now = num(check.current.kcal.value);
  const about = check.burned && `You seem to burn about ${num(Math.round(check.burned / 10) * 10)} kcal a day, give or take ${num(Math.ceil(check.margin / 10) * 10)}`;
  const part = {
    waiting: () => [
      h('p.note', {}, check.spreadOut
        ? 'Your weigh-ins are bunched together. Spread them over three weeks or more.'
        : 'After three weeks the app compares your weight with your food log. If a different target would suit you better, it asks you first. The first few days are left out, because that change is mostly water.'),
      h('div.meters', {}, check.progress.map((p) => {
        const fill = h('span.potassium');
        fill.style.transform = `scaleX(${Math.min(1, p.have / p.need)})`;
        return h('div.meter', {}, h('div.meter-top', {}, h('span', {}, PROGRESS_NAMES[p.name]), h('span', {}, h('b', {}, num(Math.min(p.have, p.need))), ` of ${num(p.need)}`)), h('div.meter-track', {}, fill));
      })),
    ],
    noisy: () => h('p.note', {}, 'Your weight and food log jump around too much to be sure yet, so your target stays as it is. Weighing yourself most mornings helps most.'),
    missing: () => h('p.notice.caution', {}, icon('caution'), h('span', {},
      `You logged about ${num(check.average)} kcal a day, which doesn't fit your weight trend. Some food is probably missing from the log: oil, drinks and snacks are the usual ones. Your target stays as it is.`)),
    steady: () => h('p.note', {}, `Your target of ${now} kcal fits. ${about}, from your weight trend and food log.`),
    suggest: () => [
      h('p.note', {}, `${about}, so a different target may suit you better. Nothing changes unless you say so.`),
      h('div.rows', {}, h('button.row', { type: 'button', onclick: onReview },
        h('span.row-name', {}, 'Suggested target'), h('span.row-value', {}, `${num(check.next.result.kcal.value)} kcal`), icon('next'))),
    ],
  }[check.status]();
  return h('section', {}, h('h2', {}, 'Is your target right?'), part);
}

function notices(check, profile, body, onUpdateWeight) {
  const { units, goal, goalWeightKg } = profile;
  const list = [];
  const say = (level, text) => list.push(h(`p.notice.${level}`, {}, icon(level), h('span', {}, text)));
  if (check.tooFast)
    say('danger', `You're losing about ${showWeight(Math.abs(check.perWeek), units)} a week, which is too fast. Eat closer to maintenance, ${num(check.current.maintenance)} kcal. If you didn't mean to lose weight, please see a doctor.`);
  const reached = goalWeightKg != null && check.weightNow != null
    && ((goal === 'lose' && check.weightNow <= goalWeightKg) || (goal === 'gain' && check.weightNow >= goalWeightKg));
  if (reached) say('info', `Your trend has reached your goal of ${showWeight(goalWeightKg, units)}. To stay here, change your goal to Maintain on the You screen.`);
  if (isRecomposing(body, dayKey())) say('info', 'Your weight is holding while your waist shrinks. That is what losing fat and keeping muscle looks like.');
  if (check.drift && check.status !== 'suggest' && !check.snoozed)
    list.push(h('button.notice.info', { type: 'button', onclick: onUpdateWeight }, icon('info'),
      h('span', {}, `Your trend is ${showWeight(check.weightNow, units)}, but your targets still use ${showWeight(profile.weightKg, units)}. `, h('b', {}, 'See updated targets'))));
  return list;
}

export function bodySide({ body, profile, check, onLog, onEdit, onReview, onUpdateWeight }) {
  const today = dayKey();
  const { units } = profile;
  const lb = units.weight === 'lb';
  const cm = units.waist === 'cm';
  const scaled = (points, factor) => points.map((p) => ({ ...p, value: p.value * factor }));
  const weight = scaled(series(body, 'weightKg'), lb ? LB : 1);
  const waistCm = series(body, 'waistCm');
  const waist = scaled(waistCm, cm ? 1 : 1 / 2.54);
  const fat = waistCm.map((p) => ({ day: p.day, value: estimateBodyFat({ ...profile, waistCm: p.value }) })).filter((p) => p.value !== null);
  const log = h('button.primary', { type: 'button', onclick: onLog }, 'Log weight or waist');

  if (!body.length) {
    return [h('p.intro', {}, 'Weigh yourself most mornings, before eating, and measure your waist once a week. The trend line smooths out the daily ups and downs.'),
      log, targetCheck(check, units, onReview)];
  }

  const charts = h('div.stack');
  const drawCharts = () => charts.replaceChildren(...[
    measureSection({
      name: 'Weight', unit: lb ? 'lb' : 'kg', points: weight, smallest: lb ? 0.2 : 0.1, least: lb ? 4 : 2,
      pace: { value: check.perWeek == null ? null : check.perWeek * (lb ? LB : 1) },
      goal: profile.goalWeightKg == null ? null : profile.goalWeightKg * (lb ? LB : 1),
    }),
    measureSection({ name: 'Waist', unit: cm ? 'cm' : 'in', points: waist, smallest: cm ? 0.1 : 0.05, least: cm ? 4 : 2, width: 28, pace: { value: slowPace(waist, today) } }),
    measureSection({
      name: 'Body fat, estimated', unit: '%', points: fat, smallest: 0.05, least: 4, width: 28, pace: { value: slowPace(fat, today), unit: 'points' },
      note: 'Worked out from your waist and height. It can be off by several points, so the direction matters more than the number.',
    }),
  ].filter(Boolean));
  drawCharts();

  const rows = h('div.rows');
  const newest = [...body].sort((a, b) => (a.day < b.day ? 1 : -1));
  const more = h('button.text', { type: 'button', onclick: () => fill() }, 'Show more');
  let count = 0;
  function fill() {
    rows.append(...newest.slice(count, count + PAGE).map((b) => h('button.row', { type: 'button', onclick: () => onEdit(b) },
      h('span.row-name', {}, dayName(b.day)),
      h('span.row-value', {}, [b.weightKg && showWeight(b.weightKg, units), b.waistCm && showWaist(b.waistCm, units)].filter(Boolean).join(', ')), icon('next'))));
    count += PAGE;
    more.hidden = count >= newest.length;
  }
  fill();

  return [
    notices(check, profile, body, onUpdateWeight), log,
    check.status === 'suggest' && targetCheck(check, units, onReview),
    body.length > 1 && segmented('Time shown', [{ value: 30, name: '1 month' }, { value: 90, name: '3 months' }, { value: 0, name: 'All' }], range, (v) => { range = v; drawCharts(); }),
    body.length > 1 && h('p.chart-key', { 'aria-hidden': 'true' }, h('span.key-dot'), 'Each measurement', h('span.key-line'), 'Trend'),
    charts,
    check.status !== 'suggest' && targetCheck(check, units, onReview),
    h('section', {}, h('h2', {}, 'Every measurement'), rows, more),
  ];
}

/** Adds a measurement, or edits `record`. `onSave` returns true once it is saved. */
export function openMeasure({ record, profile, weightNow, onSave, onRemove }) {
  const today = dayKey();
  const draft = { weightKg: record?.weightKg ?? null, waistCm: record?.waistCm ?? null, units: structuredClone(profile.units) };
  openSheet(record ? dayName(record.day) : 'Log weight or waist', (close) => {
    const date = h('input', { id: 'measure-day', type: 'date', value: today, max: today });
    const error = h('p.error', { role: 'alert', hidden: true });
    let sure = null;
    const fail = (text) => { error.textContent = text; error.hidden = false; };
    const form = h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        error.hidden = true;
        const problems = validateProfile({ ...profile, weightKg: draft.weightKg ?? profile.weightKg, waistCm: draft.waistCm });
        for (const key of ['weightKg', 'waistCm']) {
          const box = form.querySelector(`[data-field="${key}"]`);
          showError(box, problems[key]);
          if (problems[key]) return box.querySelector('input').focus();
        }
        if (draft.weightKg == null && draft.waistCm == null) return fail('Enter your weight, your waist, or both.');
        const day = record?.day ?? date.value;
        if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > today) return fail('Choose today or an earlier day.');
        // A typing slip here would bend the whole trend.
        if (draft.weightKg != null && weightNow && sure !== draft.weightKg && Math.abs(draft.weightKg - weightNow) > weightNow * 0.06) {
          sure = draft.weightKg;
          return fail(`That is ${showWeight(Math.abs(draft.weightKg - weightNow), draft.units)} away from your trend. If it's right, tap Save again.`);
        }
        const next = { day };
        if (draft.weightKg != null) next.weightKg = draft.weightKg;
        if (draft.waistCm != null) next.waistCm = draft.waistCm;
        if (await onSave(next, draft.units)) close();
        else fail("That couldn't be saved. Check that your phone has free space.");
      },
    },
      !record && h('div.field', {}, h('div.field-top', {}, h('label', { for: 'measure-day' }, 'Day')), h('div.number-box.date', {}, date)),
      measureField('weight', 'weightKg', 'Weight', draft, record ? null : 'Morning is best'),
      measureField('waist', 'waistCm', 'Waist', draft, 'Once a week is enough'),
      h('p.note', {}, 'For your waist, measure over bare skin just above the top of your hip bones, after a normal breath out.'),
      error,
      h('button.primary', { type: 'submit' }, 'Save'),
      record && h('button.text.danger', { type: 'button', onclick: () => { onRemove(record); close(); } }, 'Remove'));
    return form;
  });
}

/** Shows why, and what would change. Only the button at the end changes anything. */
export function openSuggestion({ check, next, units, isWeightOnly, hadOwn, onAccept, onLater }) {
  const { current } = check;
  openSheet(isWeightOnly ? 'Update your targets?' : 'A better target?', (close) => {
    const change = [['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['fat', 'Fat', 'g'], ['carbs', 'Carbs', 'g']]
      .filter(([key]) => current[key].value !== next.result[key].value)
      .map(([key, name, unit]) => h('div.row.fact', {}, h('dt.row-name', {}, name),
        h('dd.row-value', {}, `${num(current[key].value)} to `, h('b', {}, `${num(next.result[key].value)} ${unit}`))));
    const why = (label, expr, value) => h('li', {}, h('span.step-label', {}, label), h('span.step-expr', {}, expr), h('span.step-value', {}, value));
    const pace = check.slopePerWeek;
    return [
      isWeightOnly
        ? h('p', {}, `Your trend weight is now ${showWeight(check.weightNow, units)}. A body of a different size needs a different amount of food.`)
        : h('ol.steps', {},
          why('What you logged', `Average over ${num(check.days)} days`, `${num(check.average)} kcal`),
          why('What your weight did', 'From the trend, not single days', Math.abs(pace) < 0.05 ? 'Steady' : `${pace < 0 ? '−' : '+'}${showWeight(Math.abs(pace), units)} a week`),
          why('So you burn about', `Give or take ${num(Math.ceil(check.margin / 10) * 10)} kcal`, `${num(Math.round(check.burned / 10) * 10)} kcal`)),
      h('dl.rows', {}, change),
      next.result.warnings.filter((w) => w.level !== 'info').map((w) => h(`p.notice.${w.level}`, {}, icon(w.level), h('span', {}, w.text))),
      !isWeightOnly && check.capped && h('p.note', {}, 'The full change would be bigger. The app moves about 300 kcal at a time, then checks again after a few weeks.'),
      !isWeightOnly && hadOwn && h('p.note', {}, 'This replaces the calorie target you typed in yourself.'),
      h('p.note', {}, isWeightOnly ? 'These are estimates.' : 'This is an estimate. If you often forget a little food, it still works, because the target is compared with your own log.'),
      h('button.primary', { type: 'button', onclick: () => { onAccept(); close(); } }, 'Use the new target'),
      h('button.text', { type: 'button', onclick: () => { onLater(); close(); } }, 'Keep my current one'),
    ].flat();
  });
}
