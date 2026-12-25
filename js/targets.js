import { num, validateOverride } from './calc.js';
import { h, icon, parseNumber, reducedMotion } from './dom.js';
import { openSheet } from './sheet.js';

const INFO = {
  kcal: {
    name: 'Calories', unit: 'kcal',
    note: 'BMR uses the Mifflin-St Jeor formula. It is an estimate: real needs can differ by a few hundred calories, which is why your weight trend will fine-tune it later.',
  },
  protein: {
    name: 'Protein', unit: 'g',
    note: 'Around 1.6 g per kg helps you keep or build muscle. If you have kidney disease, ask your doctor before eating this much.',
  },
  fat: { name: 'Fat', unit: 'g', note: 'The WHO advises keeping fat to 30% of your calories or less. 28% leaves a little room.' },
  carbs: { name: 'Carbs', unit: 'g', note: 'Carbs fill whatever is left, so they change when you change protein or fat.' },
  sodium: { name: 'Sodium', unit: 'mg', note: 'This is a limit, not a goal to reach. Salt in curries, achar, bread and packaged food all counts.' },
  potassium: {
    name: 'Potassium', unit: 'mg',
    note: 'This is a goal to reach. If you have kidney disease or take blood pressure medicine, ask your doctor first, because extra potassium can be dangerous.',
  },
};

let lastKcal = null;

/** Rolls the big number to its new value, but only when it has changed. */
function bigNumber(value) {
  const el = h('span.big', {}, num(value));
  const from = lastKcal ?? 0;
  lastKcal = value;
  if (from === value || reducedMotion() || document.hidden) return el;
  const start = performance.now();
  const tick = (now) => {
    const t = Math.max(0, Math.min(1, (now - start) / 600));
    el.textContent = num(Math.round(from + (value - from) * (1 - (1 - t) ** 4)));
    if (t < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return el;
}

function pace(result, profile) {
  const { weeklyKg, weeksToGoal } = result;
  const unit = profile.units.weight;
  const inUnit = (kg) => num(unit === 'lb' ? kg * 2.2046226218 : kg, 1);
  if (Math.abs(weeklyKg) < 0.05) return 'Your weight should stay about the same.';
  const change = `About ${inUnit(Math.abs(weeklyKg))} ${unit} ${weeklyKg < 0 ? 'lost' : 'gained'} a week.`;
  if (!weeksToGoal) return change;
  return `${change} ${inUnit(profile.goalWeightKg)} ${unit} in roughly ${weeksToGoal} ${weeksToGoal === 1 ? 'week' : 'weeks'} if that pace holds.`;
}

/** BMR at the left edge, maintenance as a tick, and the target as the knob. */
function scale(result) {
  const { bmr, maintenance, kcal } = result;
  const top = Math.max(maintenance, kcal.value);
  const at = (v) => `${Math.max(0, Math.min(1, (v - bmr) / (top - bmr))) * 100}%`;
  const knob = h('span.knob');
  const tick = h('span.mark');
  const label = h('span.scale-end', {}, 'Maintenance ', h('b', {}, num(maintenance)));
  knob.style.left = at(kcal.value);
  tick.style.left = at(maintenance);
  return h('div.scale', { role: 'img', 'aria-label': `Your target is ${num(kcal.value)}, between a BMR of ${num(bmr)} and maintenance of ${num(maintenance)} calories` },
    h('div.track', {}, tick, knob),
    h('div.scale-labels', {}, h('span', {}, 'BMR ', h('b', {}, num(bmr))), label));
}

function explain(key, profile, result, overrides, saveOverrides, forgetTrend) {
  const info = INFO[key];
  const target = result[key];
  openSheet(info.name, (close) => {
    const error = h('p.error', { role: 'alert', hidden: true });
    const input = h('input', { id: 'own-number', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 6, value: String(Math.round(target.value)) });
    const save = (next) => { saveOverrides(next); close(); };
    return [
      h('ol.steps', {}, target.steps.map((s) => h('li', {},
        h('span.step-label', {}, s.label), h('span.step-expr', {}, s.expr), h('span.step-value', {}, s.value)))),
      h('p.note', {}, info.note),
      h('form.own', {
        novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const value = parseNumber(input.value);
          const problem = validateOverride(key, value, profile);
          error.textContent = problem ?? '';
          error.hidden = !problem;
          if (problem) return input.focus();
          save({ ...overrides, [key]: Math.round(value) });
        },
      },
        h('label', { for: 'own-number' }, 'Use my own number'),
        h('div.own-row', {},
          h('div.number-box', {}, input, h('span.unit', { 'aria-hidden': 'true' }, info.unit)),
          h('button.primary', { type: 'submit' }, 'Save')),
        error),
      target.overridden && h('button.text', {
        type: 'button',
        onclick: () => { const { [key]: _, ...rest } = overrides; save(rest); },
      }, `Go back to the calculated ${num(target.auto)} ${info.unit}`),
      key === 'kcal' && forgetTrend && h('button.text', { type: 'button', onclick: () => { forgetTrend(); close(); } }, 'Use the formula only, without my trend'),
    ];
  });
}

/** `forgetTrend` is only given when a suggestion from the weight trend is in use. */
export function targetsView(profile, result, overrides, saveOverrides, forgetTrend) {
  const open = (key) => () => explain(key, profile, result, overrides, saveOverrides, forgetTrend);
  const share = (key, per) => (result.macroKcal ? (result[key].value * per) / result.macroKcal : 0);
  const macros = [['protein', 4], ['fat', 9], ['carbs', 4]];
  const own = (key) => result[key].overridden && h('span.own-tag', {}, 'Your number');

  const row = (key, value, detail) => h('button.row', { type: 'button', onclick: open(key) },
    h(`span.dot.${key}`), h('span.row-name', {}, INFO[key].name, own(key)),
    h('span.row-value', {}, value, h('small', {}, detail)), icon('next'));

  const split = h('div.split', { 'aria-hidden': 'true' }, macros.map(([key, per]) => {
    const part = h(`span.${key}`);
    part.style.flexGrow = String(share(key, per));
    return part;
  }));

  return h('main.view', {},
    h('h1', { tabindex: '-1' }, 'Your targets'),
    h('button.hero', { type: 'button', onclick: open('kcal') },
      h('span.hero-line', {}, bigNumber(result.kcal.value), h('span.hero-unit', {}, 'kcal a day', h('small', {}, 'estimate'))),
      h('span.hero-pace', {}, pace(result, profile)),
      scale(result),
      h('span.hero-link', {}, own('kcal'), h('span.link-text', {}, 'How this was calculated', icon('next')))),
    result.warnings.map((w) => h(`p.notice.${w.level}`, {}, icon(w.level), h('span', {}, w.text))),
    h('section', {}, h('h2', {}, 'Macros'), split, h('div.rows', {}, macros.map(([key, per]) =>
      row(key, `${num(result[key].value)} g`, `${Math.round(share(key, per) * 100)}%`)))),
    h('section', {}, h('h2', {}, 'Minerals'), h('div.rows', {},
      row('sodium', `${num(result.sodium.value)} mg`, 'at most'),
      row('potassium', `${num(result.potassium.value)} mg`, 'at least'))),
    h('p.note', {}, 'All of these are estimates.'),
  );
}

export const resetNumber = () => { lastKcal = null; };
