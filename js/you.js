import { ACTIVITY, GOALS, num } from './calc.js';
import { h, icon } from './dom.js';
import { checkStep, STEPS } from './fields.js';
import { openSheet } from './sheet.js';

const HOLD_MS = 1500;

export function showWeight(kg, units) {
  return units.weight === 'lb' ? `${num(kg * 2.2046226218, 1)} lb` : `${num(kg, 1)} kg`;
}
function showHeight(cm, units) {
  if (units.height === 'cm') return `${num(cm, 1)} cm`;
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
}
export function showWaist(cm, units) {
  return units.waist === 'cm' ? `${num(cm, 1)} cm` : `${num(cm / 2.54, 1)} in`;
}

function edit(id, profile, save) {
  const step = STEPS.find((s) => s.id === id);
  const draft = structuredClone(profile);
  openSheet(step.title, (close) => {
    const form = h('form', {
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        if (!checkStep(step, draft, form)) return;
        save(draft);
        close();
      },
    }, h('p.intro', {}, step.intro), step.render(draft), h('button.primary', { type: 'submit' }, 'Save'));
    return form;
  });
}

/** Must be held, so a stray tap can't wipe everything. Works with a keyboard too. */
function holdButton(label, run) {
  let timer = null;
  const cancel = () => { clearTimeout(timer); timer = null; button.classList.remove('holding'); };
  const start = () => {
    if (timer) return;
    button.classList.add('holding');
    timer = setTimeout(() => { cancel(); run(); }, HOLD_MS);
  };
  const isKey = (e) => e.key === ' ' || e.key === 'Enter';
  const button = h('button.hold', {
    type: 'button',
    onpointerdown: (e) => { if (e.button === 0) start(); },
    onpointerup: cancel, onpointerleave: cancel, onpointercancel: cancel, onblur: cancel,
    onkeydown: (e) => { if (isKey(e)) { e.preventDefault(); start(); } },
    onkeyup: (e) => { if (isKey(e)) cancel(); },
    oncontextmenu: (e) => e.preventDefault(),
  }, h('span', {}, label));
  return button;
}

export function youView(profile, result, { saveProfile, startOver, kitchen, onKitchen, dishCount, onDishes, hasKey, onPhotos, onExport, onImport }) {
  const { units } = profile;
  const row = (id, name, value, open = () => edit(id, profile, saveProfile)) => h('button.row', { type: 'button', onclick: open },
    h('span.row-name', {}, name), h('span.row-value', {}, value), icon('next'));
  const fact = (name, value) => h('div.row.fact', {}, h('dt.row-name', {}, name), h('dd.row-value', {}, value));
  const { bodyComp } = result;

  return h('main.view', {},
    h('h1', { tabindex: '-1' }, 'You'),
    h('div.rows', {},
      row('goal', 'Goal', GOALS[profile.goal].name),
      row('activity', 'Activity', ACTIVITY[profile.activity].name),
      row('body', 'Weight for targets', showWeight(profile.weightKg, units)),
      row('body', 'Height', showHeight(profile.heightCm, units)),
      row('about', 'Age and sex', `${profile.age}, ${profile.sex}`),
      row('extras', 'Goal weight', profile.goalWeightKg == null ? 'Not set' : showWeight(profile.goalWeightKg, units)),
      row('extras', 'Waist', profile.waistCm == null ? 'Not set' : showWaist(profile.waistCm, units)),
      row('kitchen', 'My kitchen', `${num(kitchen.katoriMl)} ml katori`, onKitchen),
      row('dishes', 'Saved dishes', dishCount ? num(dishCount) : 'None yet', onDishes),
      row('photos', 'Photo reading', hasKey ? 'On' : 'Off', onPhotos)),
    h('section', {}, h('h2', {}, 'Good to know'),
      h('dl.rows', {},
        fact('BMI', num(result.bmi, 1)),
        bodyComp && fact(bodyComp.estimated ? 'Body fat, estimated' : 'Body fat, measured', `${num(bodyComp.fatPercent, bodyComp.estimated ? 0 : 1)}%`),
        bodyComp && fact('Lean weight', showWeight(bodyComp.leanKg, units)),
        bodyComp && fact('BMR from body fat', `${num(bodyComp.katchBmr)} kcal`)),
      bodyComp?.estimated && h('p.note', {}, 'Body fat comes from your waist and height (the Relative Fat Mass formula). It can be off by several points, and it was not tested on South Asian people, so watch how it changes rather than the number itself.'),
      h('p.note', {}, bodyComp
        ? `The second BMR uses the Katch-McArdle formula as a cross-check. Your targets use ${num(result.bmr)} kcal from Mifflin-St Jeor.`
        : 'BMI is a rough guide and cannot tell muscle from fat. Add your waist to see a body fat estimate.')),
    h('section', {}, h('h2', {}, 'Your data'),
      h('p.note', {}, 'Everything is saved on this phone only. The one thing that leaves it is a photo you ask the app to read. Deleting the app deletes your data too, so save a backup every week or two.'),
      h('div.rows', {},
        h('button.row', { type: 'button', onclick: onExport }, h('span.row-name', {}, 'Save a backup'), icon('next')),
        h('button.row', { type: 'button', onclick: onImport }, h('span.row-name', {}, 'Restore a backup'), icon('next'))),
      holdButton('Hold to erase and start over', startOver)),
  );
}
