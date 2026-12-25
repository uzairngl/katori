// The sheet for adding or changing a food.
import { num } from './calc.js';
import { dishNumbers, dishPage, ownNumbersPage } from './dish-form.js';
import { isDish, isDishId, rankDishes, sameName, USUAL, usualGrams } from './dishes.js';
import { h, icon, parseNumber } from './dom.js';
import { keyPage, photoPage, reviewPage } from './photo.js';
import { segmented } from './fields.js';
import { FOODS } from './foods.js';
import { likelyRange, MAX_GRAMS, mealAt, MEALS, nutrientsFor, searchFoods, unitsOf } from './nutrition.js';
import { openSheet } from './sheet.js';

const OIL_NAMES = [{ value: 'light', name: 'Light' }, { value: 'usual', name: 'Usual' }, { value: 'oily', name: 'Oily' }];
const TOP_DISHES = 6;
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const showQty = (q) => num(q, 2);

export function describe(entry) {
  if (entry.unit === 'grams') return `${num(entry.qty)} g`;
  const size = entry.food?.custom || entry.custom ? '' : `, about ${num(entry.grams)} g`;
  return `${showQty(entry.qty)} ${entry.unit}${entry.qty > 1 && !/^\d/.test(entry.unit) && !entry.unit.endsWith('s') ? 's' : ''}${size}`;
}

function sourceNote(food) {
  if (isDish(food)) return 'Your saved dish.';
  if (food.src === 'logged') return 'Kept as it was when you logged it.';
  if (food.guessed) return "This food isn't in the list, so the numbers are the AI's guess. Check them if you can.";
  if (food.custom) return 'These are the numbers you entered.';
  if (food.src === 'recipe') return 'Worked out from USDA ingredient values and a typical home recipe. Weights are without bones.';
  if (food.src === 'uk') return 'Average of 10 lab-tested UK takeaway biryanis. Yours may differ.';
  return 'From the USDA food database.';
}

/** How a log entry points at its food. Foods outside the list are kept whole. */
const foodPart = (food) => (food.src === 'yours' ? { food } : { foodId: food.id, ...(food.custom && { custom: true }) });

/**
 * Picks the amount. `start` is an earlier entry to begin from, or null. `inReview` is
 * for one of several foods from a photo, which share a meal and are saved together.
 */
function portionPage({ food, start, editing, inReview, day, kitchen, onSave, onDelete, onReplace, onDish }) {
  const units = unitsOf(food, kitchen);
  // Old entries keep the size they were logged with, even if the kitchen changed since.
  const known = start && units.find((u) => u.name === start.unit);
  if (editing && known) known.grams = start.grams / start.qty;
  let unit = known ?? units[0];
  let qty = known ? start.qty : 1;
  let oiliness = start?.oiliness ?? kitchen.oiliness;
  let meal = editing || start?.keepMeal ? start.meal : mealAt(new Date());
  let current;

  const kcal = h('span.portion-kcal');
  const range = h('span.portion-range');
  const facts = h('dl.facts');
  const input = h('input', {
    id: 'qty', type: 'text', inputmode: 'decimal', autocomplete: 'off', maxlength: 6,
    oninput: () => { qty = parseNumber(input.value); draw(); },
    onfocus: () => input.select(),
  });
  const weight = h('p.note.center');
  const error = h('p.error', { role: 'alert', hidden: true });

  const step = (direction) => {
    const size = unit.name === 'grams' ? 10 : 0.5;
    const now = Number.isFinite(qty) ? qty : 0;
    const next = direction > 0 ? Math.floor(now / size + 1.0001) * size : Math.ceil(now / size - 1.0001) * size;
    qty = Math.max(size, Math.round(next * 100) / 100);
    input.value = String(qty);
    draw();
  };

  function draw() {
    const grams = (Number.isFinite(qty) ? qty : 0) * unit.grams;
    const n = nutrientsFor(food, grams, oiliness);
    current = { grams, n };
    kcal.textContent = num(Math.round(n[0]));
    const [low, high] = likelyRange([{ kcal: n[0], spread: food.spread }]);
    range.textContent = food.custom || high === low ? 'kcal' : `kcal, likely ${num(low)} to ${num(high)}`;
    weight.textContent = food.custom || unit.name === 'grams' ? '' : `About ${num(grams)} g`;
    facts.replaceChildren(...[['Protein', n[1], 'g'], ['Fat', n[2], 'g'], ['Carbs', n[3], 'g'], ['Sodium', n[4], 'mg'], ['Potassium', n[5], 'mg']]
      .map(([name, value, u]) => h('div', {}, h('dt', {}, name), h('dd', {}, `${num(value)} ${u}`))));
    error.hidden = true;
  }

  function amountIsFine() {
    if (Number.isFinite(qty) && qty > 0 && current.grams <= MAX_GRAMS) return true;
    error.textContent = qty > 0 ? 'That is more than 5 kg. Check the amount.' : 'Enter an amount above zero.';
    error.hidden = false;
    input.focus();
    return false;
  }

  input.value = String(qty);
  const chips = h('div.chips', { role: 'radiogroup', 'aria-label': 'Measured in' }, units.map((u) => h('label.chip', {},
    h('input', {
      type: 'radio', name: 'unit', checked: u === unit,
      onchange: () => {
        const was = current.grams;
        const wasGrams = unit.name === 'grams';
        unit = u;
        // Switching to grams keeps the amount. Switching to pieces starts at one.
        qty = u.name === 'grams' ? Math.max(10, Math.round(was / 10) * 10) : wasGrams ? Math.max(0.5, Math.round((was / u.grams) * 2) / 2) : 1;
        input.value = String(qty);
        draw();
      },
    }), h('span', {}, u.name))));
  draw();

  return h('form', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (!amountIsFine()) return;
      onSave({
        id: editing ? start.id : newId(), day, at: editing ? start.at : Date.now(), meal,
        name: food.name, unit: unit.name, qty, grams: current.grams, n: current.n, spread: food.spread,
        ...foodPart(food),
        ...(food.ghee && { oiliness }),
      }, food);
    },
  },
    h('div.portion-top', { 'aria-live': 'polite' }, kcal, range),
    facts,
    h('div', {},
      h('div.stepper', {},
        h('button.round', { type: 'button', 'aria-label': 'Less', onclick: () => step(-1) }, icon('minus')),
        h('label.sr', { for: 'qty' }, 'How many'), input,
        h('button.round', { type: 'button', 'aria-label': 'More', onclick: () => step(1) }, icon('plus'))),
      weight, error),
    units.length > 1 && chips,
    food.ghee && h('div', {}, h('p.pace-label', {}, 'Ghee or oil'), segmented('Ghee or oil', OIL_NAMES, oiliness, (v) => { oiliness = v; draw(); })),
    !inReview && h('div', {}, h('p.pace-label', {}, 'Meal'), segmented('Meal', Object.entries(MEALS).map(([value, name]) => ({ value, name })), meal, (v) => { meal = v; })),
    h('button.primary', { type: 'submit' }, editing ? 'Save changes' : inReview ? 'Done' : 'Add'),
    onReplace && h('button.text', { type: 'button', onclick: onReplace }, 'This is something else'),
    h('button.text', {
      type: 'button',
      onclick: () => { if (amountIsFine()) onDish({ ...current, unit: unit.name, qty, meal }); },
    }, isDish(food) ? 'Edit this dish' : 'Save as my dish'),
    onDelete && h('button.text.danger', { type: 'button', onclick: onDelete }, 'Remove'),
    h('p.note', {}, sourceNote(food)));
}

/** The amount page, with the dish form one step behind it. */
function amountFlow({ food, start, show, onBack, close, getDishes, onSaveDish, onDeleteDish, ...rest }) {
  const page = portionPage({
    food, start, ...rest,
    onDish: (now) => { // what was on screen when the button was tapped
      const saved = isDish(food) && getDishes().find((d) => d.id === food.id);
      show(saved ? 'Edit dish' : 'Save as my dish', dishPage({
        from: saved || food,
        ...(saved ? dishNumbers(saved) : { numbers: now.n, grams: now.grams }),
        dishes: getDishes(),
        onSave: async (dish) => {
          if (!(await onSaveDish(dish))) return false;
          // Come back with the dish picked. One portion of a new dish is what was on screen.
          const size = usualGrams(dish);
          const amount = saved
            ? { unit: now.unit, qty: now.qty, grams: now.unit === USUAL ? now.qty * size : now.grams }
            : { unit: USUAL, qty: 1, grams: size };
          return show(dish.name, amountFlow({
            food: dish, start: { ...start, ...amount, meal: now.meal, keepMeal: true }, show, onBack, close, getDishes, onSaveDish, onDeleteDish, ...rest,
          }), onBack);
        },
        onDelete: onDeleteDish && (() => { close(); onDeleteDish(saved); }),
      }), () => show(food.name, page, onBack));
    },
  });
  return page;
}

/**
 * `entries` is the whole log. `dishActions` holds getDishes, onSaveDish and onDeleteDish.
 * `photoKey` holds get and save. `onSave` takes a list and resolves to false if it failed.
 */
export function openAdd({ day, dayName, entries, kitchen, onSave, dishActions, photoKey }) {
  const { getDishes } = dishActions;
  const seen = new Set();
  const latest = [...entries].sort((a, b) => b.at - a.at).filter((e) => {
    if (isDishId(e.foodId)) return false; // these have their own group
    const key = e.food ? `own:${e.name}` : e.foodId;
    return !seen.has(key) && seen.add(key);
  });
  const foodOf = (entry) => entry.food ?? FOODS.find((f) => f.id === entry.foodId);

  openSheet(`Add to ${dayName}`, (close, show) => {
    let query = '';
    let review = null; // foods from a photo, waiting to be checked and saved together
    const list = h('div.results');
    const search = h('input', {
      type: 'search', id: 'food-search', placeholder: 'Daal, biryani, roti', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search', maxlength: 60,
      oninput: () => { query = search.value; draw(); },
    });
    const pick = (food, start, onBack = home) => {
      if (review) return pickForReview(food);
      show(food.name, amountFlow({
        food, start, day, kitchen, show, close, onBack, ...dishActions,
        onSave: (entry) => { onSave([entry]); close(); },
      }), onBack);
    };

    // From a photo
    /** One food of the review. `at` is its place in the list, or null for a new one. */
    function reviewAmount(food, amount, at, onBack) {
      const { items, meal } = review;
      const inPlace = at !== null && items[at]?.food === food;
      show(food.name, amountFlow({
        food, start: amount && { ...amount, meal, keepMeal: true }, inReview: true, day, kitchen, show, close, onBack, ...dishActions, onDeleteDish: undefined,
        onSave: ({ unit, qty, grams, n, spread, oiliness }, final) => {
          items[at ?? items.length] = { food: final, unit, qty, grams, seen: grams, n, spread, doubt: 0.05, others: [], ...(oiliness && { oiliness }) };
          openReview();
        },
        ...(inPlace && {
          onDelete: () => { items.splice(at, 1); openReview(); },
          onReplace: () => { review.replacing = at; query = search.value = ''; home(); },
        }),
      }), onBack);
    }
    function pickForReview(food) {
      const at = review.replacing;
      const grams = at === null ? 0 : Math.max(1, Math.round(review.items[at].grams));
      reviewAmount(food, grams ? { unit: 'grams', qty: grams, grams } : null, at, home);
    }
    function openReview() {
      review.replacing = null;
      show('Check the food', reviewPage({
        ...review, kitchen, describe,
        onMeal: (v) => { review.meal = v; },
        onEdit: (i) => reviewAmount(review.items[i].food, review.items[i], i, openReview),
        onMore: () => { query = search.value = ''; home(); },
        onRetry: review.toPhoto,
        onSave: async () => {
          const now = Date.now();
          const saved = await onSave(review.items.map(({ food, unit, qty, grams, n, spread, oiliness }, i) => ({
            id: newId(), day, at: now + i, meal: review.meal, name: food.name, unit, qty, grams, n, spread, ...foodPart(food), ...(oiliness && { oiliness }),
          })));
          if (saved) close();
          return saved;
        },
      }), review.toPhoto);
    }
    function startPhoto() {
      const photo = photoPage({
        getKey: photoKey.get, getDishes: () => rankDishes(getDishes(), entries, mealAt(new Date())), kitchen, onByHand: home,
        onRead: (result) => {
          if (result.kind === 'label') {
            const page = ownNumbersPage('', (food) => pick(food, null, toLabel), result.label);
            const toLabel = () => show('Check the label', page, toPhoto);
            return toLabel();
          }
          review = { items: result.items, missed: result.missed, question: result.question, meal: mealAt(new Date()), replacing: null, toPhoto };
          openReview();
        },
      });
      function toPhoto() {
        review = null;
        show('Photo', photo.page, () => { photo.stop(); home(); });
      }
      toPhoto();
      photo.pick();
    }
    const photoButton = h('button.photo-button', {
      type: 'button', onclick: () => (photoKey.get() ? startPhoto() : show('Photo reading', keyPage(photoKey, startPhoto), home)),
    }, icon('camera'), 'Photo of food or a label');
    const row = (food, start) => {
      const unit = unitsOf(food, kitchen)[0];
      const n = start ? start.n[0] : nutrientsFor(food, unit.grams, kitchen.oiliness)[0];
      return h('button.row', { type: 'button', onclick: () => pick(food, start) },
        h('span.row-name', {}, food.name, h('small', {}, start ? describe(start) : `1 ${unit.name}`)),
        h('span.row-value', {}, `${num(n)} kcal`));
    };
    const group = (title, rows) => rows.length > 0 && h('section', {}, h('h3', {}, title), h('div.rows', {}, rows));
    const own = () => show('Your own numbers', ownNumbersPage(query.trim(), (food) => pick(food, null)), home);
    const ownButton = () => h('button.text', { type: 'button', onclick: own }, 'Enter my own numbers');

    function draw() {
      const dishes = getDishes();
      // Typed-in numbers that were saved as a dish would only show up twice.
      const recent = latest.filter((e) => !e.food || !dishes.some((d) => sameName(d.name, e.name)));
      let parts;
      if (query.trim()) {
        const saved = searchFoods(dishes, query).map((d) => row(d, null));
        const others = [
          ...searchFoods(recent.filter((e) => e.food).map((e) => ({ ...e.food, start: e })), query).map(({ start, ...food }) => row(food, start)),
          ...searchFoods(FOODS, query).map((f) => row(f, null)),
        ];
        parts = [
          group('Your dishes', saved),
          saved.length ? group('Other foods', others) : others.length > 0 && h('div.rows', {}, others),
          !saved.length && !others.length && h('p.note', {}, `Nothing called "${query.trim()}" yet. Try another spelling, or enter the numbers yourself.`),
          ownButton(),
        ];
      } else {
        const more = dishes.length - TOP_DISHES;
        parts = [
          group('Your dishes', rankDishes(dishes, entries, mealAt(new Date())).slice(0, TOP_DISHES).map((d) => row(d, null))),
          more > 0 && h('p.note', {}, `Search by name for your other ${more === 1 ? 'dish' : `${num(more)} dishes`}.`),
          group('Recent', recent.slice(0, 8).map((e) => [foodOf(e), e]).filter(([f]) => f).map(([f, e]) => row(f, e))),
          ownButton(),
          ...[...new Set(FOODS.map((f) => f.cat))].map((c) => group(c, FOODS.filter((f) => f.cat === c).map((f) => row(f, null)))),
        ];
      }
      list.replaceChildren(...parts.filter(Boolean));
    }
    const page = [photoButton, h('div.search', {}, h('label.sr', { for: 'food-search' }, 'Search foods'), search), list];
    function home() {
      draw(); // a dish may have been saved meanwhile
      photoButton.hidden = Boolean(review);
      if (review) show(review.replacing === null ? 'Add a food' : 'What is it?', page, openReview);
      else show(`Add to ${dayName}`, page);
    }
    draw();
    return page;
  }, { tall: true });
}

/** The food behind a logged entry. Its nutrients stay as logged, even if its dish changed since. */
function loggedFood(entry, dishes) {
  const listed = entry.food ?? FOODS.find((f) => f.id === entry.foodId);
  if (listed) return listed;
  const n = entry.n.map((v) => (v * 100) / entry.grams);
  const dish = dishes.find((d) => d.id === entry.foodId);
  if (dish) return { ...dish, name: entry.name, n };
  return {
    id: entry.foodId, name: entry.name, n, spread: entry.spread, src: 'logged', ...(entry.custom && { custom: true }),
    portions: entry.unit === 'grams' ? [] : [[entry.unit, entry.grams / entry.qty]],
  };
}

export function openEdit({ entry, kitchen, onSave, onDelete, dishActions }) {
  openSheet(entry.name, (close, show) => amountFlow({
    food: loggedFood(entry, dishActions.getDishes()), start: entry, editing: true, day: entry.day, kitchen, show, close, ...dishActions,
    onSave: (next) => { onSave(next); close(); },
    onDelete: () => { onDelete(entry); close(); },
  }));
}
