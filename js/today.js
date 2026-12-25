import { describe } from './add.js';
import { num } from './calc.js';
import { h, icon, reducedMotion, s } from './dom.js';
import { addDays, dateOf, dayKey, likelyRange, MEALS, sum } from './nutrition.js';

const RADIUS = 88;
const LENGTH = 2 * Math.PI * RADIUS;
const SPRING_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

export function dayName(day) {
  const today = dayKey();
  if (day === today) return 'Today';
  if (day === addDays(today, -1)) return 'Yesterday';
  return dateOf(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

// What the ring and bars showed last, so they move on from there when a meal is saved.
let shown = null;
export const forgetDay = () => { shown = null; };

function ring(kcal, target, from, isNew) {
  const part = (v) => Math.min(1, v / target);
  const arc = (cls) => s('circle', { cx: 100, cy: 100, r: RADIUS, class: cls, 'stroke-dasharray': LENGTH });
  const fill = arc('ring-fill');
  const offset = (v) => String(LENGTH * (1 - part(v)));
  fill.style.strokeDashoffset = offset(kcal);
  if (kcal <= 0) fill.style.opacity = '0';
  if (kcal > target) fill.classList.add('over');
  if (from !== kcal && !reducedMotion()) {
    fill.animate([{ strokeDashoffset: offset(from), opacity: from > 0 ? 1 : 0.2 }, { strokeDashoffset: offset(kcal), opacity: kcal > 0 ? 1 : 0 }],
      { duration: 700, easing: SPRING_OUT });
  }
  const svg = s('svg', { viewBox: '0 0 200 200', class: 'ring', 'aria-hidden': 'true' }, arc('ring-track'), fill);
  // The one celebratory moment: a soft pulse as a new meal lands.
  if (isNew && !reducedMotion())
    svg.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.035)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 520, easing: SPRING_OUT });
  return svg;
}

function bar(name, key, value, target, unit, limit, from) {
  const width = (v) => `scaleX(${Math.min(1, v / target)})`;
  const fill = h(`span.${key}`);
  fill.style.transform = width(value);
  if (from !== value && !reducedMotion()) fill.animate([{ transform: width(from) }, { transform: width(value) }], { duration: 600, easing: SPRING_OUT });
  const over = limit && value > target;
  return h('div.meter', {},
    h('div.meter-top', {}, h('span', {}, name), h('span', {}, h('b', {}, num(value)), ` / ${num(target)} ${unit}`, over && h('em', {}, ' over the limit'))),
    h(over ? 'div.meter-track.over' : 'div.meter-track', {}, fill));
}

export function todayView({ day, entries, result, onDay, onEdit, isNew, alert }) {
  const total = sum(entries.map((e) => e.n));
  const target = result.kcal.value;
  const left = target - total[0];
  const from = shown?.day === day ? shown.total : [0, 0, 0, 0, 0, 0];
  shown = { day, total };
  const isToday = day === dayKey();
  const [low, high] = likelyRange(entries.map((e) => ({ kcal: e.n[0], spread: e.spread })));
  const leftText = left >= 0 ? `${num(left)} left` : `${num(-left)} over`;

  const meals = Object.entries(MEALS).map(([key, name]) => {
    const items = entries.filter((e) => e.meal === key).sort((a, b) => a.at - b.at);
    if (!items.length) return null;
    return h('section', {},
      h('div.meal-head', {}, h('h2', {}, name), h('span', {}, `${num(sum(items.map((e) => e.n))[0])} kcal`)),
      h('div.rows', {}, items.map((e) => h('button.row', { type: 'button', onclick: () => onEdit(e) },
        h('span.row-name', {}, e.name, h('small', {}, describe(e))), h('span.row-value', {}, num(e.n[0])), icon('next')))));
  });

  return h('main.view', {},
    h('header.day-head', {},
      h('button.round', { type: 'button', 'aria-label': 'Day before', onclick: () => onDay(addDays(day, -1)) }, icon('back')),
      h('h1', { tabindex: '-1' }, dayName(day)),
      h(isToday ? 'button.round.gone' : 'button.round', { type: 'button', 'aria-label': 'Day after', onclick: () => onDay(addDays(day, 1)) }, icon('next'))),
    h('div.ring-box', { role: 'img', 'aria-label': `${num(total[0])} of ${num(target)} calories, ${leftText}. Estimate.` },
      ring(total[0], target, from[0], isNew),
      h('div.ring-text', {}, h('span.ring-number', {}, num(total[0])), h('span', {}, `of ${num(target)} kcal`), h('b', {}, leftText))),
    entries.length > 0
      ? h('p.note.center', {}, `Estimate. Likely between ${num(low)} and ${num(high)} kcal.`)
      : h('p.note.center', {}, isToday ? 'Nothing logged yet. Tap + to add what you ate.' : 'Nothing logged on this day.'),
    isToday && alert && h(`button.notice.${alert.level}`, { type: 'button', onclick: alert.open }, icon(alert.level), h('span', {}, `${alert.text} `, h('b', {}, 'See why'))),
    h('div.meters', {},
      bar('Protein', 'protein', total[1], result.protein.value, 'g', false, from[1]),
      bar('Fat', 'fat', total[2], result.fat.value, 'g', false, from[2]),
      bar('Carbs', 'carbs', total[3], result.carbs.value, 'g', false, from[3]),
      bar('Sodium', 'sodium', total[4], result.sodium.value, 'mg', true, from[4]),
      bar('Potassium', 'potassium', total[5], result.potassium.value, 'mg', false, from[5])),
    meals);
}
