// Forms with typed nutrition numbers: a packet or menu, and a saved dish.
import { num } from './calc.js';
import { isDish, macroMismatch, makeDish, nameTaken, rescale, usualGrams } from './dishes.js';
import { h, icon, parseNumber } from './dom.js';
import { MAX_GRAMS, nutrientsFor } from './nutrition.js';
import { openSheet } from './sheet.js';

// Label, unit, highest value allowed, decimals shown
const FIELDS = [
  ['Calories', 'kcal', 5000, 0], ['Protein', 'g', 500, 1], ['Fat', 'g', 500, 1],
  ['Carbs', 'g', 1000, 1], ['Sodium', 'mg', 20000, 0], ['Potassium', 'mg', 20000, 0],
];
const newId = (kind) => `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function box({ id, label, unit, value = '', max = 6, words = false, oninput }) {
  const error = h('p.error', { role: 'alert', hidden: true });
  const input = h('input', {
    id, value, type: 'text', inputmode: words ? null : 'decimal', autocomplete: 'off', maxlength: max,
    oninput: () => { problem(null); oninput?.(input.value); },
  });
  function problem(text) {
    error.textContent = text ?? '';
    error.hidden = !text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
  const el = h('div.field', {},
    h('div.field-top', {}, h('label', { for: id }, label)),
    h(words ? 'div.number-box.words' : 'div.number-box', {}, input, unit && h('span.unit', { 'aria-hidden': 'true' }, unit)),
    error);
  return { el, input, problem };
}

const nameBox = (value) => box({ id: 'dish-name', label: 'Name', words: true, max: 60, value });

/** The six nutrient boxes. Untouched ones keep their exact value, not the rounded one shown. */
function nutrientBoxes(values, onchange) {
  const now = [...values];
  const touched = new Set();
  const show = (i) => (now[i] == null ? '' : String(Number(now[i].toFixed(FIELDS[i][3]))));
  const boxes = FIELDS.map(([label, unit], i) => box({
    id: `n-${i}`, label, unit, value: show(i),
    oninput: (text) => { now[i] = parseNumber(text); touched.add(i); onchange?.(i); },
  }));
  return {
    boxes, now, touched,
    /** Fills in the boxes that haven't been typed in. */
    suggest(next) {
      next.forEach((v, i) => {
        if (touched.has(i)) return;
        now[i] = v;
        boxes[i].input.value = show(i);
        boxes[i].problem(null);
      });
    },
    check() {
      let first = null;
      FIELDS.forEach(([, , max], i) => {
        const missing = i === 0 && now[0] == null;
        if (!missing && (now[i] == null || (now[i] >= 0 && now[i] <= max))) return;
        boxes[i].problem(missing ? 'Enter the calories.' : `Enter a number from 0 to ${num(max)}.`);
        first ??= boxes[i].input;
      });
      return first;
    },
    read: () => now.map((v) => v ?? 0),
  };
}

function checkName(field, dishes, ownId) {
  const name = field.input.value.trim();
  let text = null;
  if (!name) text = 'Give it a name.';
  else if (dishes && nameTaken(dishes, name, ownId)) text = 'You already have a dish with this name.';
  field.problem(text);
  return text ? field.input : null;
}

/** For a packet or a menu that gives its own numbers. `label` holds what was read from a photo. */
export function ownNumbersPage(name, next, label = null) {
  const title = nameBox(label?.name || name);
  const sums = h('p.note', { role: 'status', hidden: true });
  const compare = () => {
    const added = macroMismatch(block.read());
    sums.textContent = added ? `Protein, fat and carbs add up to about ${num(added)} kcal. Check for a reading or typing slip.` : '';
    sums.hidden = !added;
  };
  const block = nutrientBoxes(label?.numbers ?? FIELDS.map(() => null), compare);
  let size = label?.grams;
  const portion = label?.per100 && box({
    id: 'label-size', label: 'How much you had', unit: 'g or ml', value: String(Math.round(size)),
    oninput: (text) => {
      size = parseNumber(text);
      if (size > 0) block.suggest(label.per100.map((v) => (v === null ? null : (v * size) / 100)));
      compare();
    },
  });
  compare();
  const [kcal, protein, fat, carbs, sodium, potassium] = block.boxes.map((b) => b.el);
  return h('form', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      const problems = [checkName(title), block.check()].filter(Boolean);
      if (portion && !(size >= 1 && size <= MAX_GRAMS)) {
        portion.problem(`Enter a number from 1 to ${num(MAX_GRAMS)}.`);
        problems.push(portion.input);
      }
      if (problems.length) return problems[0].focus();
      next({ id: newId('own'), name: title.input.value.trim(), custom: true, n: block.read(), portions: [['portion', 100]], spread: 0.1, src: 'yours' });
    },
  },
    h('p.intro', {}, !label ? 'Copy these from the packet or menu, for one portion.'
      : portion ? 'Read from your photo. Set how much you had, then check the numbers against the packet.' : 'Read from your photo, for one portion. Check each number against the packet.'),
    title.el, portion?.el, kcal, h('div.pair', {}, protein, fat), h('div.pair', {}, carbs, sodium), potassium, sums,
    h('p.note', {}, 'Anything you leave empty counts as 0. Potassium is often not listed.'),
    h('button.primary', { type: 'submit' }, 'Next'));
}

/**
 * Saves a food as a dish, or changes a saved one. `numbers` and `grams` describe
 * one usual portion. `onSave` resolves to false if the phone couldn't save it.
 */
export function dishPage({ from, numbers, grams, dishes, onSave, onDelete }) {
  const isNew = !(isDish(from) && dishes.some((d) => d.id === from.id));
  const id = isNew ? newId('dish') : from.id;
  const title = nameBox(from.name);
  let size = grams;
  let saving = false;
  const sums = h('p.note', { role: 'status' });
  const block = nutrientBoxes(numbers, (i) => { if (i === 0) refill(); compare(); });

  function refill() {
    const typed = block.touched.has(0) ? block.now[0] : null;
    if (size > 0 && !Number.isNaN(typed)) block.suggest(rescale(numbers, grams, size, typed));
  }
  function compare() {
    const added = macroMismatch(block.read());
    sums.textContent = added ? `Protein, fat and carbs add up to about ${num(added)} kcal. Check for a typing slip.` : '';
    sums.hidden = !added;
  }
  const weight = !from.custom && box({
    id: 'dish-weight', label: 'Weight', unit: 'g', value: String(Math.round(grams)),
    oninput: (text) => { size = parseNumber(text); refill(); compare(); },
  });
  const failed = h('p.error', { role: 'alert', hidden: true }, "That couldn't be saved. Check that your phone has free space.");
  const [kcal, protein, fat, carbs, sodium, potassium] = block.boxes.map((b) => b.el);
  compare();

  return h('form', {
    novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (saving) return;
      const problems = [checkName(title, dishes, id), block.check()].filter(Boolean);
      if (weight && !(size >= 1 && size <= MAX_GRAMS)) {
        weight.problem(`Enter a number from 1 to ${num(MAX_GRAMS)}.`);
        problems.push(weight.input);
      }
      if (problems.length) return problems[0].focus();
      saving = true;
      const saved = await onSave(makeDish({ id, name: title.input.value.trim(), from, numbers: block.read(), grams: size }));
      failed.hidden = saved !== false;
      saving = false;
    },
  },
    h('p.intro', {}, 'Fix anything that looks off. These numbers are for one usual portion.'),
    title.el, kcal, h('div.pair', {}, protein, fat), h('div.pair', {}, carbs, sodium),
    weight ? h('div.pair', {}, potassium, weight.el) : potassium,
    sums,
    h('p.note', {}, 'If you change only the calories, protein, fat and carbs change to match.'),
    failed,
    h('button.primary', { type: 'submit' }, isNew ? 'Save dish' : 'Save changes'),
    !isNew && onDelete && h('button.text.danger', { type: 'button', onclick: onDelete }, 'Delete this dish'),
    !isNew && h('p.note', {}, 'Days you already logged stay as they are.'));
}

export const dishNumbers = (dish) => ({ numbers: nutrientsFor(dish, usualGrams(dish)), grams: usualGrams(dish) });

/** The list on the You screen. `getDishes` is read again after each change. */
export function openDishes({ getDishes, onSaveDish, onDeleteDish }) {
  openSheet('Saved dishes', (close, show) => {
    const home = () => show('Saved dishes', list());
    const open = (dish) => show('Edit dish', dishPage({
      from: dish, ...dishNumbers(dish), dishes: getDishes(),
      onSave: async (next) => {
        if (!(await onSaveDish(next))) return false;
        return home();
      },
      onDelete: () => { close(); onDeleteDish(dish); },
    }), home);
    function list() {
      const dishes = [...getDishes()].sort((a, b) => a.name.localeCompare(b.name));
      if (!dishes.length)
        return h('p.intro', {}, 'Nothing saved yet. When you add a food, tap "Save as my dish" to keep your own version of it.');
      return h('div.rows', {}, dishes.map((d) => h('button.row', { type: 'button', onclick: () => open(d) },
        h('span.row-name', {}, d.name, h('small', {}, d.custom ? '1 usual portion' : `1 usual portion, about ${num(usualGrams(d))} g`)),
        h('span.row-value', {}, `${num(dishNumbers(d).numbers[0])} kcal`), icon('next'))));
    }
    return list();
  }, { tall: true });
}
