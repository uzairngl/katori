import { num } from './calc.js';
import { h, icon } from './dom.js';
import { addDays, dateOf, dayKey, sum } from './nutrition.js';
import { dayName } from './today.js';

const PAGE = 30;

/** One total per logged day, newest first. */
export function dailyTotals(entries, days, target) {
  const targets = new Map(days.map((d) => [d.day, d.kcal]));
  const byDay = new Map();
  for (const e of entries) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e.n]);
  return [...byDay].map(([day, lists]) => ({ day, n: sum(lists), target: targets.get(day) ?? target }))
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** The food side of the Progress screen, as a list of parts. */
export function foodSide({ totals, target, onDay }) {
  if (!totals.length) return [h('p.intro', {}, 'Your days will show up here once you log something.')];

  const today = dayKey();
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const found = new Map(totals.map((t) => [t.day, t]));
  const logged = week.map((d) => found.get(d)).filter(Boolean);
  // Today isn't finished, so it would drag the average down.
  const finished = logged.filter((t) => t.day !== today);
  const mean = (i) => finished.reduce((a, t) => a + t.n[i], 0) / finished.length;
  const top = Math.max(target, ...logged.map((t) => t.n[0])) * 1.08;

  const chart = h('div.week', {}, week.map((day) => {
    const kcal = found.get(day)?.n[0] ?? 0;
    const column = h('span.column');
    column.style.transform = `scaleY(${kcal / top})`;
    return h('button', { type: 'button', 'aria-label': `${dayName(day)}, ${kcal ? `${num(kcal)} calories` : 'nothing logged'}`, onclick: () => onDay(day) },
      h('span.plot', {}, column), h('span', { 'aria-hidden': 'true' }, dateOf(day).toLocaleDateString('en-GB', { weekday: 'narrow' })));
  }));
  const line = h('span.target-line', { 'aria-hidden': 'true' }, h('span', {}, `Target ${num(target)}`));
  line.style.setProperty('--at', String(target / top));
  chart.append(line);

  const rows = h('div.rows');
  const more = h('button.text', { type: 'button', onclick: () => fill() }, 'Show more');
  let count = 0;
  function fill() {
    rows.append(...totals.slice(count, count + PAGE).map((t) => {
      const gap = Math.round(t.n[0] - t.target);
      return h('button.row', { type: 'button', onclick: () => onDay(t.day) },
        h('span.row-name', {}, dayName(t.day), h('small', {}, `${num(t.n[1])} g protein, ${num(t.n[4])} mg sodium`)),
        h('span.row-value', {}, num(t.n[0]), h('small', {}, gap > 0 ? `${num(gap)} over` : `${num(-gap)} under`)), icon('next'));
    }));
    count += PAGE;
    more.hidden = count >= totals.length;
  }
  fill();

  return [
    h('section', {}, h('h2', {}, 'Last 7 days'), chart,
      h('p.note', {}, finished.length
        ? `Average of ${finished.length} finished ${finished.length === 1 ? 'day' : 'days'}: ${num(mean(0))} kcal, ${num(mean(1))} g protein.`
        : 'Your average appears after your first full day.')),
    h('section', {}, h('h2', {}, 'Every day'), rows, more),
    h('p.note', {}, 'All of these are estimates.'),
  ];
}
