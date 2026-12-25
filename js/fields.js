// The profile questions. Setup shows them as pages, the You screen as sheets.
import { ACTIVITY, GOALS, validateProfile } from './calc.js';
import { h, parseNumber } from './dom.js';

const LB = 2.2046226218;
const IN = 2.54;
const tidy = (n) => String(Math.round(n * 10) / 10);
let ids = 0;

export function showError(box, text) {
  const message = box.querySelector('.error');
  message.textContent = text ?? '';
  message.hidden = !text;
  for (const input of box.querySelectorAll('input[type=text]')) {
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}

function field(key, label, control, hint) {
  // An error goes away as soon as the answer is being changed.
  return h('div.field', { 'data-field': key, oninput: (e) => showError(e.currentTarget, null) },
    h('div.field-top', {}, label, hint && h('span.hint', {}, hint)),
    control,
    h('p.error', { role: 'alert', hidden: true }),
  );
}

function numberBox({ id, value, unit, label, max = 6, oninput }) {
  return h('div.number-box', {},
    h('input', {
      id, value: value ?? '', type: 'text', inputmode: 'decimal', autocomplete: 'off',
      maxlength: max, 'aria-label': label, oninput: (e) => oninput(parseNumber(e.target.value)),
    }),
    h('span.unit', { 'aria-hidden': 'true' }, unit),
  );
}

/** A row of choices with a pill that glides to the chosen one. */
export function segmented(label, options, value, onpick) {
  const name = `seg-${(ids += 1)}`;
  const el = h('div.segmented', { role: 'radiogroup', 'aria-label': label });
  const move = (i) => {
    el.style.setProperty('--index', i);
    el.classList.toggle('empty', i < 0);
  };
  el.style.setProperty('--count', options.length);
  el.append(h('span.pill'), ...options.map((o, i) =>
    h('label', {},
      h('input', { type: 'radio', name, value: String(o.value), checked: o.value === value, onchange: () => { move(i); onpick(o.value); } }),
      h('span', {}, o.name, o.sub && h('small', {}, o.sub)),
    )));
  move(options.findIndex((o) => o.value === value));
  return el;
}

function cards(label, options, value, onpick) {
  const name = `card-${(ids += 1)}`;
  return h('div.cards', { role: 'radiogroup', 'aria-label': label }, Object.entries(options).map(([key, o]) =>
    h('label.card', {},
      h('input', { type: 'radio', name, value: key, checked: key === value, onchange: () => onpick(key) }),
      h('span.card-text', {}, h('strong', {}, o.name), h('span', {}, o.hint)),
      h('span.tick', { 'aria-hidden': 'true' }),
    )));
}

const MEASURES = {
  weight: { units: ['kg', 'lb'], other: 'lb', factor: LB, words: { kg: 'kilograms', lb: 'pounds' } },
  waist: { units: ['in', 'cm'], other: 'in', factor: 1 / IN, words: { in: 'inches', cm: 'centimetres' } },
};

/** A weight or length with a unit switch. The draft always holds kg or cm. */
export function measureField(kind, key, label, draft, hint) {
  const { units, other, factor, words } = MEASURES[kind];
  const id = `f-${(ids += 1)}`;
  const slot = h('div.with-unit');
  const draw = () => {
    const unit = (draft.units[kind] ??= units[0]);
    const metric = draft[key];
    const shown = Number.isFinite(metric) ? tidy(unit === other ? metric * factor : metric) : '';
    slot.replaceChildren(
      numberBox({ id, value: shown, unit, label: `${label} in ${words[unit]}`, oninput: (n) => { draft[key] = n && unit === other ? n / factor : n; } }),
      segmented(`${label} unit`, units.map((u) => ({ value: u, name: u })), unit, (u) => { draft.units[kind] = u; draw(); }),
    );
  };
  draw();
  return field(key, h('label', { for: id }, label), slot, hint);
}

function heightField(draft) {
  const id = `f-${(ids += 1)}`;
  const slot = h('div.with-unit');
  const draw = () => {
    const unit = draft.units.height;
    const cm = Number.isFinite(draft.heightCm) ? draft.heightCm : null;
    let boxes;
    if (unit === 'cm') {
      boxes = numberBox({ id, value: cm && tidy(cm), unit, label: 'Height in centimetres', oninput: (n) => { draft.heightCm = n; } });
    } else {
      const inches = cm && Math.round(cm / IN);
      const now = { ft: cm ? Math.floor(inches / 12) : null, in: cm ? inches % 12 : null };
      const set = (part) => (n) => {
        now[part] = n;
        draft.heightCm = now.ft == null ? null : (now.ft * 12 + (now.in ?? 0)) * IN;
      };
      boxes = h('div.two', {},
        numberBox({ id, value: now.ft, unit: 'ft', max: 1, label: 'Height, feet', oninput: set('ft') }),
        numberBox({ value: now.in, unit: 'in', max: 4, label: 'Height, inches', oninput: set('in') }));
    }
    slot.replaceChildren(boxes,
      segmented('Height unit', [{ value: 'cm', name: 'cm' }, { value: 'ft', name: 'ft' }], unit, (u) => { draft.units.height = u; draw(); }));
  };
  draw();
  return field('heightCm', h('label', { for: id }, 'Height'), slot);
}

function simpleNumber(key, label, unit, draft, hint) {
  const id = `f-${(ids += 1)}`;
  const value = Number.isFinite(draft[key]) ? tidy(draft[key]) : '';
  return field(key, h('label', { for: id }, label),
    numberBox({ id, value, unit, max: 5, label: null, oninput: (n) => { draft[key] = n; } }), hint);
}

function goalStep(draft) {
  const pace = h('div.pace');
  const draw = () => {
    const goal = GOALS[draft.goal];
    if (!goal?.paces.length) return pace.replaceChildren();
    if (!goal.paces.some((p) => p.value === draft.pace)) draft.pace = goal.defaultPace;
    pace.replaceChildren(h('p.pace-label', {}, 'Calories against maintenance, each day'),
      segmented('Pace', goal.paces.map((p) => ({ ...p, sub: p.value === 0 ? '0' : `${p.value < 0 ? '−' : '+'}${Math.abs(p.value)}` })),
        draft.pace, (v) => { draft.pace = v; }));
  };
  draw();
  return [
    field('goal', null, cards('Goal', GOALS, draft.goal, (g) => { draft.goal = g; draft.pace = GOALS[g].defaultPace; draw(); })),
    pace,
  ];
}

export const STEPS = [
  {
    id: 'about', title: 'About you', keys: ['age', 'sex'],
    intro: 'These go into the formula for how much energy your body uses.',
    render: (d) => [
      simpleNumber('age', 'Age', 'years', d),
      field('sex', h('span', {}, 'Sex'), segmented('Sex', [{ value: 'male', name: 'Male' }, { value: 'female', name: 'Female' }], d.sex, (v) => { d.sex = v; })),
      h('p.note', {}, 'If you are pregnant or breastfeeding, this formula does not fit you. Please ask your doctor for a target.'),
    ],
  },
  {
    id: 'body', title: 'Height and weight', keys: ['heightCm', 'weightKg'],
    intro: 'Weigh yourself in the morning if you can. You can change these any time.',
    render: (d) => [heightField(d), measureField('weight', 'weightKg', 'Weight', d)],
  },
  {
    id: 'activity', title: 'A normal week', keys: ['activity'],
    intro: 'Most people pick one too high. If you are unsure, choose the lower one.',
    render: (d) => [field('activity', null, cards('Activity level', ACTIVITY, d.activity, (v) => { d.activity = v; }))],
  },
  { id: 'goal', title: 'Your goal', keys: ['goal'], intro: 'You can switch goals later.', render: goalStep },
  {
    id: 'extras', title: 'Optional extras', keys: ['goalWeightKg', 'waistCm', 'bodyFat'],
    intro: 'Leave these empty if you are not sure.',
    render: (d) => [
      measureField('weight', 'goalWeightKg', 'Goal weight', d, 'Optional'),
      measureField('waist', 'waistCm', 'Waist', d, 'Optional'),
      h('p.note', {}, 'Your waist lets the app estimate your body fat. Measure over bare skin, just above the top of your hip bones, tape level and snug, after a normal breath out.'),
      simpleNumber('bodyFat', 'Body fat', '%', d, 'From a scan or device'),
    ],
  },
];

export const newDraft = () => ({ units: { height: 'ft', weight: 'kg' } });

/** Shows this step's problems next to their fields. Returns true if it is fine. */
export function checkStep(step, draft, root) {
  const errors = validateProfile(draft);
  let first = null;
  for (const key of step.keys) {
    const box = root.querySelector(`[data-field="${key}"]`);
    showError(box, errors[key]);
    if (errors[key]) first ??= box;
  }
  first?.querySelector('input')?.focus();
  first?.scrollIntoView({ block: 'nearest' });
  return !first;
}
