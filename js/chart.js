// A small line chart: a dot for each measurement and a smooth line through them.
import { num } from './calc.js';
import { h, s } from './dom.js';
import { dateOf } from './nutrition.js';
import { dayNumber } from './trend.js';

export const shortDate = (day) => dateOf(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Round numbers for the scale. A minimum height stops tiny changes looking huge. */
export function scaleFor(values, least) {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const extra = Math.max(0, least - (hi - lo)) / 2;
  lo -= extra;
  hi += extra;
  const step = [0.5, 1, 2, 5, 10, 20, 50].find((v) => (hi - lo) / v <= 3) ?? 100;
  const from = Math.floor(lo / step + 1e-9) * step;
  const to = Math.ceil(hi / step - 1e-9) * step;
  const ticks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  return { from, to, ticks };
}

/**
 * `points` are { day, value, trend } in the unit shown, two or more, oldest first.
 * `onPick` gets the touched point, or null when the finger leaves.
 */
export function lineChart({ name, unit, points, goal, least, onPick }) {
  const first = dayNumber(points[0].day);
  const span = dayNumber(points.at(-1).day) - first;
  const values = points.flatMap((p) => [p.value, p.trend]);
  // A far-off goal would squash the line, so it only shows once it is close.
  const showGoal = goal != null && goal > Math.min(...values) - least * 1.5 && goal < Math.max(...values) + least * 1.5;
  const { from, to, ticks } = scaleFor(showGoal ? [...values, goal] : values, least);
  const x = (p) => ((dayNumber(p.day) - first) / span) * 100;
  const y = (v) => (1 - (v - from) / (to - from)) * 100;
  const at = (p, v) => `${x(p).toFixed(2)} ${y(v).toFixed(2)}`;
  const line = (d, cls) => s('path', { d, class: cls, 'vector-effect': 'non-scaling-stroke' });

  const svg = s('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    ...ticks.map((t) => line(`M0 ${y(t)}H100`, 'grid')),
    ...(showGoal ? [line(`M0 ${y(goal)}H100`, 'goal')] : []),
    // Very short strokes with round ends stay round however wide the chart is.
    line(points.map((p) => `M${at(p, p.value)}h0.01`).join(''), 'dots'),
    line(`M${points.map((p) => at(p, p.trend)).join('L')}`, 'trend'));

  const cross = h('span.cross', { hidden: true });
  const mark = h('span.cross-dot', { hidden: true });
  const say = (p) => `${shortDate(p.day)}: ${num(p.value, 1)} ${unit}, trend ${num(p.trend, 1)}`;
  let index = points.length - 1;

  const plot = h('div.chart-plot', {
    role: 'slider', tabindex: 0, 'aria-label': `${name} over time`, 'aria-valuemin': 1, 'aria-valuemax': points.length,
    'aria-valuenow': points.length, 'aria-valuetext': say(points.at(-1)),
    onpointerdown: (e) => follow(e), onpointermove: (e) => follow(e),
    onpointerleave: () => clear(), onpointercancel: () => clear(), onblur: () => clear(),
    onkeydown: (e) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[e.key];
      if (!step) return;
      e.preventDefault();
      pick(Math.max(0, Math.min(points.length - 1, index + step)));
    },
  }, svg, cross, mark, ticks.map((t) => {
    const label = h('span.tick-label', { 'aria-hidden': 'true' }, num(t, 1));
    label.style.top = `${y(t)}%`;
    return label;
  }));
  if (showGoal) {
    const label = h('span.goal-label', { 'aria-hidden': 'true' }, `Goal ${num(goal, 1)}`);
    label.style.top = `${y(goal)}%`;
    plot.append(label);
  }

  function pick(i) {
    index = i;
    const p = points[i];
    cross.hidden = mark.hidden = false;
    cross.style.left = mark.style.left = `${x(p)}%`;
    mark.style.top = `${y(p.trend)}%`;
    plot.setAttribute('aria-valuenow', i + 1);
    plot.setAttribute('aria-valuetext', say(p));
    onPick(p);
  }
  function follow(e) {
    const box = plot.getBoundingClientRect();
    const where = ((e.clientX - box.left) / box.width) * 100;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p) - where) < Math.abs(x(points[best]) - where)) best = i; });
    pick(best);
  }
  function clear() {
    cross.hidden = mark.hidden = true;
    onPick(null);
  }

  return h('div.chart', {}, plot,
    h('div.chart-dates', { 'aria-hidden': 'true' }, h('span', {}, shortDate(points[0].day)), h('span', {}, shortDate(points.at(-1).day))));
}
