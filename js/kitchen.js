// Sheets for the kitchen sizes and for backups.
import { num } from './calc.js';
import { h, parseNumber } from './dom.js';
import { segmented } from './fields.js';
import { KITCHEN_RANGES } from './nutrition.js';
import { openSheet } from './sheet.js';

export function openKitchen(kitchen, save) {
  openSheet('My kitchen', (close) => {
    const next = { ...kitchen };
    const errors = {};
    const size = (key, label, unit, help) => {
      errors[key] = h('p.error', { role: 'alert', hidden: true });
      return h('div.field', {},
        h('div.field-top', {}, h('label', { for: key }, label)),
        h('div.number-box', {},
          h('input', { id: key, type: 'text', inputmode: 'decimal', autocomplete: 'off', maxlength: 5, value: String(kitchen[key]), oninput: (e) => { next[key] = parseNumber(e.target.value); errors[key].hidden = true; } }),
          h('span.unit', { 'aria-hidden': 'true' }, unit)),
        errors[key], h('p.note', {}, help));
    };
    return h('form', {
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        let fine = true;
        for (const [key, [lo, hi]] of Object.entries(KITCHEN_RANGES)) {
          if (next[key] >= lo && next[key] <= hi) continue;
          errors[key].textContent = `Enter a number from ${lo} to ${hi}.`;
          errors[key].hidden = false;
          fine = false;
        }
        if (!fine) return;
        save(next);
        close();
      },
    },
      h('p.intro', {}, 'Measure these once and every estimate at home gets better.'),
      size('katoriMl', 'Your usual katori holds', 'ml', 'Fill it with water to where the food usually reaches, then pour that into a measuring cup or a marked bottle.'),
      size('rotiCm', 'Your usual roti is', 'cm across', 'Use a ruler, edge to edge. This is for thin home roti.'),
      h('div', {}, h('p.pace-label', {}, 'Ghee in your home food'),
        segmented('Ghee in your home food', [{ value: 'light', name: 'Light' }, { value: 'usual', name: 'Usual' }, { value: 'oily', name: 'Oily' }], kitchen.oiliness, (v) => { next.oiliness = v; })),
      h('p.note', {}, 'Pick Oily if ghee floats on top or pools on the plate. You can still change it for a single dish.'),
      h('button.primary', { type: 'submit' }, 'Save'));
  });
}

export function confirmRestore(backup, current, replace) {
  const saved = backup.savedAt && !Number.isNaN(Date.parse(backup.savedAt))
    ? `saved on ${new Date(backup.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'with no date';
  const count = (log, dishes) => `${num(log)} ${log === 1 ? 'food entry' : 'food entries'} and ${num(dishes)} saved ${dishes === 1 ? 'dish' : 'dishes'}`;
  openSheet('Restore this backup?', (close) => [
    h('p.intro', {}, `This backup, ${saved}, has ${count(backup.log.length, backup.dishes.length)}.`),
    h('p', {}, `It replaces everything on this phone, including your profile and the ${count(current.log, current.dishes)} here now. This can't be undone.`),
    h('button.primary', { type: 'button', onclick: () => { replace(); close(); } }, 'Replace with the backup'),
    h('button.text', { type: 'button', onclick: () => close() }, 'Keep what I have'),
  ]);
}
