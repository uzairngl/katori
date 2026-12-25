// The photo pages: the key, the photo with its note, and the review before saving.
import { num } from './calc.js';
import { h, icon } from './dom.js';
import { segmented } from './fields.js';
import { FOODS } from './foods.js';
import { askGemini, checkKey, looksLikeKey, PROBLEMS } from './gemini.js';
import { likelyRange, MEALS, sum } from './nutrition.js';
import { questionFor, readAnswer, SCHEMA, swapFood, SYSTEM } from './reading.js';
import { openSheet } from './sheet.js';

const KEY_PAGE = 'https://aistudio.google.com/api-keys';
const PROJECTS_PAGE = 'https://aistudio.google.com/projects';
const LONGEST_SIDE = 1536; // enough for small print, and far smaller than the original
const plural = (count, one, many) => `${num(count)} ${count === 1 ? one : many}`;

/** What to show for a problem: our words, Google's reason if it refused, and where to fix it. */
function explain({ kind, reason }) {
  const atGoogle = ['verify', 'refused', 'credit'].includes(kind);
  return [
    PROBLEMS[kind] ?? PROBLEMS.odd,
    reason && (atGoogle || !PROBLEMS[kind] || kind === 'odd') && h('span.reason', {}, `Google's reason: ${reason}`),
    atGoogle && h('a.reason', { href: PROJECTS_PAGE, target: '_blank', rel: 'noopener noreferrer' }, 'Open your projects in AI Studio'),
  ].filter(Boolean);
}

// The key
/** `done` runs after the key is saved or removed. */
export function keyPage({ get, save }, done) {
  const saved = Boolean(get());
  const error = h('p.error', { role: 'alert', hidden: true });
  const say = (...parts) => { error.replaceChildren(...parts.filter(Boolean)); error.hidden = !parts[0]; };
  const input = h('input', {
    id: 'gemini-key', type: 'password', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', maxlength: 220, oninput: () => say(''),
  });
  const button = h('button.primary', { type: 'submit' }, 'Check and save');
  let waiting = false;
  const store = async (key) => {
    if (await save(key)) return done();
    say("That couldn't be saved. Check that your phone has free space.");
  };
  return h('form', {
    novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (waiting) return;
      const key = input.value.trim();
      if (!looksLikeKey(key)) {
        say(key ? "That doesn't look like a whole key. Copy it again with the copy button." : 'Paste your key first.');
        return input.focus();
      }
      say('');
      waiting = true;
      button.textContent = 'Checking';
      const problem = await checkKey(key);
      waiting = false;
      button.textContent = 'Check and save';
      if (problem) return say(...explain(problem));
      await store(key);
    },
  },
    h('p.intro', {}, saved
      ? 'A key is saved on this phone, so photo reading is on. Paste a new one to replace it.'
      : 'Photo reading uses a free key from Google. You only do this once.'),
    h('ol.how', {},
      h('li', {}, h('a', { href: KEY_PAGE, target: '_blank', rel: 'noopener noreferrer' }, 'Open Google AI Studio'), ' and sign in.'),
      h('li', {}, 'Tap Create API key. Leave billing off, so it can never cost you anything.'),
      h('li', {}, 'Copy the key and paste it here.')),
    h('div.field', {}, h('div.field-top', {}, h('label', { for: 'gemini-key' }, 'Gemini key')),
      h('div.number-box.words', {}, input), error),
    button,
    saved && h('button.text.danger', { type: 'button', onclick: () => store(null) }, 'Remove the key'),
    h('div.notice.info', {}, icon('caution'), h('div', {},
      'Google gets the photo, your note, your katori and roti size and the names of your saved dishes. It never gets your profile or your log. ',
      'On the free plan Google may use photos to improve its products, and people may look at them. Keep faces and papers out of the picture.')),
    h('p.note', {}, 'The key stays on this phone. It is never part of a backup. Treat it like a password.'));
}

export function openPhotoSettings(photoKey) {
  openSheet('Photo reading', (close) => keyPage(photoKey, close), { tall: true });
}

// The photo
/** Redraws the photo smaller. This also drops the place and time hidden in the file. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = h('canvas', { width: Math.max(1, Math.round(image.naturalWidth * scale)), height: Math.max(1, Math.round(image.naturalHeight * scale)) });
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Picks a photo and reads it. `onRead` gets the checked reading. Returns the page
 * and `pick`, which opens the phone's camera and photo menu.
 */
export function photoPage({ getKey, getDishes, kitchen, onRead, onByHand }) {
  let picture = null;
  let running = null;
  const input = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => load(input.files[0]) });
  const image = h('img', { alt: 'Your photo' });
  const frame = h('div.photo', { hidden: true }, image);
  const status = h('p.note.center', { role: 'status', hidden: true });
  const error = h('p.error', { role: 'alert', hidden: true });
  const note = h('textarea', { id: 'photo-note', rows: 2, maxlength: 300, placeholder: 'Mutton, not beef. I ate half.', enterkeyhint: 'done' });
  const noteField = h('div.field', { hidden: true }, h('div.field-top', {}, h('label', { for: 'photo-note' }, 'Add a note'), h('span.hint', {}, 'Optional')),
    h('div.number-box.words', {}, note));
  const go = h('button.primary', { type: 'button' });
  const other = h('button.text', { type: 'button' });
  const hand = h('button.text', { type: 'button', onclick: onByHand }, 'Add it by hand');
  const pick = () => { input.value = ''; input.click(); };
  const say = (...parts) => { error.replaceChildren(...parts.filter(Boolean)); error.hidden = !parts[0]; };

  function draw() {
    frame.hidden = noteField.hidden = !picture;
    frame.classList.toggle('reading', Boolean(running));
    status.textContent = running ? 'Looking at your photo. This can take half a minute.' : '';
    status.hidden = !running;
    go.hidden = Boolean(running);
    note.disabled = Boolean(running);
    go.textContent = picture ? 'Read this photo' : 'Take or choose a photo';
    go.onclick = picture ? read : pick;
    other.hidden = !picture;
    other.textContent = running ? 'Stop' : 'Use another photo';
    other.onclick = running ? () => running.abort() : pick;
    hand.hidden = Boolean(running);
  }

  async function load(file) {
    if (!file) return;
    say(null);
    try {
      picture = await shrink(file);
      image.src = picture;
    } catch {
      say("That file couldn't be opened as a photo. Try another one.");
    }
    draw();
  }

  async function read() {
    if (running) return;
    say(null);
    const mine = running = new AbortController();
    draw();
    const context = { foods: FOODS, dishes: getDishes(), kitchen };
    let result = null;
    try {
      const answer = await askGemini({
        key: getKey(), system: SYSTEM, question: questionFor({ ...context, note: note.value }), schema: SCHEMA, image: picture.split(',')[1], signal: mine.signal,
      });
      result = readAnswer(answer, context);
    } catch (problem) {
      if (problem.kind !== 'cancelled') say(...explain(problem));
    }
    running = null;
    draw();
    if (!result || !page.isConnected) return; // stopped, failed, or the sheet was closed
    if (result.kind === 'nothing') say(`Couldn't tell what this is. Add a note, or try a closer photo.${result.question ? ` It would help to know: ${result.question}` : ''}`);
    else onRead(result);
  }

  const page = h('div.stack', {}, input,
    h('p.intro', {}, 'Your plate from above at an angle, with a spoon or your hand in view, works best. For a packet, fill the picture with the nutrition label.'),
    frame, noteField, status, error, go, other, hand);
  draw();
  return { page, pick, stop: () => running?.abort() };
}

// The review
/** `items` is changed in place, so the page can be left and opened again. */
export function reviewPage({ items, missed, question, meal, onMeal, kitchen, describe, onEdit, onMore, onRetry, onSave }) {
  const list = h('div.rows');
  const kcal = h('span.portion-kcal');
  const range = h('span.portion-range');
  const facts = h('dl.facts');
  const button = h('button.primary.stay', { type: 'submit' });
  const error = h('p.error', { role: 'alert', hidden: true }, "That couldn't be saved. Check that your phone has free space.");
  let saving = false;

  function row(item, i) {
    const others = item.others.slice(0, 3);
    return h('div.found', {},
      h('button.row', { type: 'button', onclick: () => onEdit(i) },
        h('span.row-name', {}, item.food.name,
          h('small', {}, describe({ ...item, food: item.food.src === 'yours' ? item.food : undefined, custom: item.food.custom })),
          item.food.guessed && h('small.guess', {}, 'Not in the food list. These numbers are the AI\'s guess.')),
        h('span.row-value', {}, `${num(item.n[0])} kcal`), icon('next')),
      others.length > 0 && h('div.swap', { role: 'group', 'aria-label': `Instead of ${item.food.name}` }, h('span', {}, 'Or'),
        others.map((food) => h('button', { type: 'button', onclick: () => { items[i] = swapFood(item, food, kitchen); draw(); } }, food.name))));
  }
  function draw() {
    const total = sum(items.map((x) => x.n));
    const [low, high] = likelyRange(items.map((x) => ({ kcal: x.n[0], spread: x.spread })));
    kcal.textContent = num(Math.round(total[0]));
    range.textContent = items.length ? `kcal, likely ${num(low)} to ${num(high)}` : 'kcal';
    facts.replaceChildren(...[['Protein', 1, 'g'], ['Fat', 2, 'g'], ['Carbs', 3, 'g'], ['Sodium', 4, 'mg'], ['Potassium', 5, 'mg']]
      .map(([name, i, u]) => h('div', {}, h('dt', {}, name), h('dd', {}, `${num(total[i])} ${u}`))));
    list.replaceChildren(...items.map(row));
    list.hidden = button.hidden = !items.length;
    button.textContent = `Add ${plural(items.length, 'food', 'foods')}`;
  }
  draw();

  return h('form', {
    novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (saving || !items.length) return;
      saving = true;
      error.hidden = (await onSave()) !== false;
      saving = false;
    },
  },
    h('div.portion-top', { 'aria-live': 'polite' }, kcal, range),
    h('p.note.center', {}, 'An estimate from your photo. Tap a food to fix it.'),
    list,
    question && h('div.notice.info', {}, icon('caution'), h('div', {}, question, h('button.inline', { type: 'button', onclick: onRetry }, 'Answer in a note'))),
    missed.length > 0 && h('div.notice', {}, icon('caution'), h('div', {}, `Also saw ${missed.join(', ')}, but couldn't work out the numbers. Add it yourself if you ate it.`)),
    h('button.text', { type: 'button', onclick: onMore }, 'Add something it missed'),
    facts,
    h('div', {}, h('p.pace-label', {}, 'Meal'), segmented('Meal', Object.entries(MEALS).map(([value, name]) => ({ value, name })), meal, onMeal)),
    error, button);
}
