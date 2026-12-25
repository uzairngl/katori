import { openAdd, openEdit } from './add.js';
import { makeBackup, readBackup } from './backup.js';
import { calculate, currentAge, keepBirthday, validateProfile } from './calc.js';
import { h, icon, toast } from './dom.js';
import { openDishes } from './dish-form.js';
import { dailyTotals, foodSide } from './history.js';
import { confirmRestore, openKitchen } from './kitchen.js';
import { addDays, dayKey, DEFAULT_KITCHEN } from './nutrition.js';
import { showSetup, showWelcome } from './setup.js';
import { openPhotoSettings } from './photo.js';
import { bodySide, openMeasure, openSuggestion, progressView, showBody } from './progress.js';
import { allBody, allDays, allDishes, allEntries, askToKeep, clearAll, entriesOn, entriesSince, read, removeBody, removeDish, removeEntry, replaceAll, saveBody, saveDish, saveEntries, write, writeAll } from './store.js';
import { resetNumber, targetsView } from './targets.js';
import { dayName, forgetDay, todayView } from './today.js';
import { assess, series } from './trend.js';
import { youView } from './you.js';

const root = document.getElementById('app');
const fresh = () => ({ profile: null, overrides: {}, kitchen: { ...DEFAULT_KITCHEN }, dishes: [], body: [], learned: null, snoozedOn: null, groqKey: null, tab: 'today', day: dayKey(), openedOn: dayKey() });
const state = fresh();

/** Runs something that saves. Says so in words if the phone refuses. */
async function attempt(work, message = "That couldn't be saved. Check that your phone has free space.") {
  try {
    await work();
    return true;
  } catch (error) {
    console.error(error);
    toast(message);
    return false;
  }
}

// The saved age is the age on `ageSetOn`. Screens get today's age.
const liveProfile = () => ({ ...state.profile, age: currentAge(state.profile.age, state.profile.ageSetOn) });
const currentResult = () => calculate(liveProfile(), state.overrides, state.learned);

async function saveProfile(draft) {
  const profile = { ...draft, v: 1, ...keepBirthday(draft.age, state.profile, dayKey()) };
  const old = state.profile;
  // What was learned belongs to the old activity level.
  const learned = old && old.activity !== profile.activity ? null : state.learned;
  const measured = ['weightKg', 'waistCm'].filter((key) => profile[key] != null && profile[key] !== old?.[key]);
  const day = dayKey();
  const record = { ...state.body.find((b) => b.day === day), day, ...Object.fromEntries(measured.map((key) => [key, profile[key]])) };
  const settings = { profile, learned };
  if (!(await attempt(() => (measured.length ? saveBody(record, settings) : writeAll(settings))))) return false;
  Object.assign(state, settings);
  if (measured.length) keepRecord(record);
  await drawMain();
  return true;
}

async function saveSetting(key, value) {
  if (!(await attempt(() => write(key, value)))) return;
  state[key] = value;
  drawMain();
}

// Weight and waist
const keepRecord = (record) => { state.body = [...state.body.filter((b) => b.day !== record.day), record]; };
/** Waist only feeds the body fat estimate, so the newest one is used straight away. */
function profileWithWaist(body, units = state.profile.units) {
  return { ...state.profile, units, waistCm: series(body, 'waistCm').at(-1)?.value ?? state.profile.waistCm };
}
async function saveMeasure(record, units) {
  const body = [...state.body.filter((b) => b.day !== record.day), record];
  const profile = profileWithWaist(body, units);
  try {
    await saveBody(record, { profile });
  } catch (error) {
    console.error(error);
    return false; // the form says so
  }
  Object.assign(state, { body, profile });
  await drawMain();
  return true;
}
async function deleteMeasure(record) {
  if (!(await attempt(() => removeBody(record.day), "That couldn't be removed. Please try again."))) return;
  state.body = state.body.filter((b) => b.day !== record.day);
  const profile = profileWithWaist(state.body);
  if (await attempt(() => write('profile', profile))) state.profile = profile;
  await drawMain();
  toast('Measurement removed.', { label: 'Undo', run: () => attempt(async () => { if (!(await saveMeasure(record))) throw new Error('not saved'); }) }, 6);
}

// Target suggestions
async function checkTarget(entries) {
  const today = dayKey();
  const totals = dailyTotals(entries ?? await entriesSince(addDays(today, -40)), await allDays(), currentResult().kcal.value);
  return assess({ body: state.body, totals, today, state: { ...state, profile: liveProfile() } });
}
/** The only place a suggestion becomes a target, and only from the user's tap. */
async function useTargets(next, message) {
  const old = { profile: state.profile, overrides: state.overrides, learned: state.learned, snoozedOn: state.snoozedOn };
  const change = async (settings) => {
    if (!(await attempt(() => writeAll(settings)))) return false;
    Object.assign(state, settings);
    await drawMain();
    return true;
  };
  if (await change(next)) toast(message, { label: 'Undo', run: () => change(old) }, 8);
}
function reviewTarget(check, isWeightOnly) {
  const next = isWeightOnly ? check.drift : check.next;
  openSuggestion({
    check, next, isWeightOnly, units: state.profile.units, hadOwn: state.overrides.kcal != null,
    onAccept: () => useTargets({
      profile: { ...state.profile, weightKg: next.profile.weightKg },
      overrides: next.overrides ?? state.overrides, learned: next.learned ?? state.learned, snoozedOn: null,
    }, `Your target is now ${next.result.kcal.value.toLocaleString('en-US')} kcal.`),
    onLater: () => saveSetting('snoozedOn', dayKey()),
  });
}
const forgetTrend = () => useTargets({ learned: null, snoozedOn: dayKey() }, 'Your target uses the formula only.');
function openBody() {
  showBody();
  state.tab = 'history';
  drawMain();
  scrollTo(0, 0);
}
const alertFor = (check) => {
  if (check.tooFast) return { level: 'danger', text: "You're losing weight too fast.", open: openBody };
  if (check.status === 'suggest' && !check.snoozed) return { level: 'info', text: 'Your weight trend suggests a different target.', open: openBody };
  return null;
};

// Saved dishes
async function keepDish(dish) {
  try {
    await saveDish(dish);
  } catch (error) {
    console.error(error);
    return false; // the form says so, because a toast would be behind the sheet
  }
  state.dishes = [...state.dishes.filter((d) => d.id !== dish.id), dish];
  if (state.tab === 'you') drawMain();
  return true;
}
async function deleteDish(dish) {
  if (!(await attempt(() => removeDish(dish.id), "That couldn't be deleted. Please try again."))) return;
  state.dishes = state.dishes.filter((d) => d.id !== dish.id);
  if (state.tab === 'you') await drawMain();
  toast(`${dish.name} deleted.`, { label: 'Undo', run: () => attempt(async () => { if (!(await keepDish(dish))) throw new Error('not saved'); }) }, 6);
}
const dishActions = { getDishes: () => state.dishes, onSaveDish: keepDish, onDeleteDish: deleteDish };

// Food log
async function saveFood(entries, isNew) {
  if (!(await attempt(() => saveEntries(entries, currentResult().kcal.value, dayKey())))) return false;
  await drawMain({ isNew });
  return true;
}
async function deleteFood(entry) {
  if (!(await attempt(() => removeEntry(entry.id), "That couldn't be removed. Please try again."))) return;
  await drawMain();
  toast(`${entry.name} removed.`, { label: 'Undo', run: () => saveFood([entry], false) }, 6);
}
// Photo reading
/** Keeps the key on this phone, or forgets it when \key\ is null. */
async function saveKey(key) {
  try {
    await write('groqKey', key);
  } catch (error) {
    console.error(error);
    return false; // the form says so
  }
  state.groqKey = key;
  if (state.tab === 'you') drawMain();
  return true;
}
const photoKey = { get: () => state.groqKey, save: saveKey };

async function addFood() {
  let entries = [];
  try {
    entries = await allEntries();
  } catch (error) {
    console.error(error); // only the recent list is missing then
  }
  const { day, kitchen } = state;
  const name = dayName(day);
  openAdd({ day, dayName: /^(Today|Yesterday)$/.test(name) ? name.toLowerCase() : name, entries, kitchen, dishActions, photoKey, onSave: (added) => saveFood(added, true) });
}
function goToDay(day) {
  state.day = day > dayKey() ? dayKey() : day;
  state.tab = 'today';
  drawMain();
  scrollTo(0, 0);
}

// Backups
async function exportBackup() {
  try {
    const { profile, overrides, kitchen, learned, dishes, body } = state;
    const text = makeBackup({ profile, overrides, kitchen, learned, log: await allEntries(), days: await allDays(), dishes, body });
    const file = new File([text], `katori-backup-${dayKey()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ files: [file] });
    } else {
      const url = URL.createObjectURL(file);
      h('a', { href: url, download: file.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast('Backup saved to your downloads.');
    }
  } catch (error) {
    if (error.name === 'AbortError') return; // closed the share sheet
    console.error(error);
    toast("The backup couldn't be made. Please try again.");
  }
}
function importBackup() {
  const input = h('input', {
    type: 'file', accept: 'application/json,.json',
    onchange: async () => {
      const [file] = input.files;
      if (!file) return;
      if (file.size > 50_000_000) return toast('That file is too big to be a Katori backup.');
      const backup = readBackup(await file.text().catch(() => ''));
      if (backup.error) return toast(backup.error, null, 6);
      const count = (await allEntries().catch(() => [])).length;
      confirmRestore(backup, { log: count, dishes: state.dishes.length }, async () => {
        if (!(await attempt(() => replaceAll(backup), "The backup couldn't be restored, so nothing was changed."))) return;
        Object.assign(state, fresh(), backup.settings, { dishes: backup.dishes, body: backup.body, groqKey: state.groqKey });
        forgetDay();
        resetNumber();
        await drawMain();
        toast('Backup restored.');
      });
    },
  });
  input.click();
}

// Screens
const TABS = [['today', 'Today'], ['history', 'Progress'], ['targets', 'Targets'], ['you', 'You']];
const nav = h('nav.tabs', { 'aria-label': 'Main' }, h('span.pill'), TABS.map(([id, name]) =>
  h('button', {
    type: 'button', 'data-tab': id,
    onclick: () => {
      if (id === 'today') state.day = dayKey();
      state.tab = id;
      drawMain();
      scrollTo(0, 0);
    },
  }, icon(id), name)));
const addButton = h('button.add', { type: 'button', 'aria-label': 'Add food', onclick: addFood }, icon('plus'));
const dock = h('div.nav-dock', {}, nav, addButton);

async function buildView(options) {
  const result = currentResult();
  if (state.tab === 'targets') return targetsView(liveProfile(), result, state.overrides, (v) => saveSetting('overrides', v), state.learned && forgetTrend);
  if (state.tab === 'you') {
    return youView(liveProfile(), result, {
      saveProfile, startOver, kitchen: state.kitchen, onExport: exportBackup, onImport: importBackup,
      dishCount: state.dishes.length, onDishes: () => openDishes(dishActions),
      hasKey: Boolean(state.groqKey), onPhotos: () => openPhotoSettings(photoKey),
      onKitchen: () => openKitchen(state.kitchen, (v) => saveSetting('kitchen', v)),
    });
  }
  if (state.tab === 'history') {
    const target = result.kcal.value;
    const entries = await allEntries();
    const totals = dailyTotals(entries, await allDays(), target);
    const check = await checkTarget(entries);
    const profile = liveProfile();
    const form = { profile, weightNow: check.weightNow, onSave: saveMeasure, onRemove: deleteMeasure };
    return progressView({
      food: () => foodSide({ totals, target, onDay: goToDay }),
      body: () => bodySide({
        body: state.body, profile, check,
        onLog: () => openMeasure({ ...form, onSave: (record, units) => saveMeasure({ ...state.body.find((b) => b.day === record.day), ...record }, units) }),
        onEdit: (record) => openMeasure({ ...form, record }),
        onReview: () => reviewTarget(check, false), onUpdateWeight: () => reviewTarget(check, true),
      }),
    });
  }
  return todayView({
    alert: state.day === dayKey() ? alertFor(await checkTarget()) : null,
    day: state.day, entries: await entriesOn(state.day), result, isNew: options.isNew, onDay: goToDay,
    onEdit: (entry) => openEdit({ entry, kitchen: state.kitchen, dishActions, onSave: (e) => saveFood([e], false), onDelete: deleteFood }),
  });
}

let drawing = 0;
async function drawMain(options = {}) {
  const turn = (drawing += 1);
  let view;
  try {
    view = await buildView(options);
  } catch (error) {
    console.error(error);
    return toast("Your food log couldn't be opened. Close Katori and open it again.");
  }
  if (turn !== drawing || !state.profile) return; // something newer is being drawn
  nav.style.setProperty('--index', TABS.findIndex(([id]) => id === state.tab));
  for (const button of nav.querySelectorAll('button')) {
    if (button.dataset.tab === state.tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  // Keep the bar itself in place so its pill can glide.
  const old = root.querySelector('main.view');
  if (old && dock.isConnected) old.replaceWith(view);
  else root.replaceChildren(view, dock);
}

// The app can stay open overnight, so move to the new day when it comes back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state.profile || state.openedOn === dayKey()) return;
  if (state.day === state.openedOn) state.day = dayKey();
  state.openedOn = dayKey();
  if (!document.querySelector('dialog[open]')) drawMain();
});

function beginSetup(saved) {
  askToKeep();
  showSetup(root, {
    saved,
    onStep: (progress) => attempt(() => write('draft', progress)),
    onFinish: async (draft) => {
      state.tab = 'targets';
      if (!(await saveProfile(draft))) return;
      attempt(() => write('draft', null));
      scrollTo(0, 0);
      root.querySelector('h1').focus({ preventScroll: true });
    },
  });
}

async function startOver() {
  if (!(await attempt(clearAll, "That couldn't be erased. Please try again."))) return;
  Object.assign(state, fresh());
  drawing += 1;
  resetNumber();
  forgetDay();
  scrollTo(0, 0);
  showWelcome(root, () => beginSetup());
}

async function keepOffline() {
  if (!('serviceWorker' in navigator)) return;
  const hadOne = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadOne || reloading) return;
    reloading = true;
    location.reload();
  });
  try {
    const registration = await navigator.serviceWorker.register('sw.js');
    const offer = (worker) => toast('A new version is ready.', { label: 'Update', run: () => worker.postMessage('update-now') });
    if (registration.waiting && hadOne) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
  } catch (error) {
    console.error('Offline mode is unavailable', error);
  }
}

async function start() {
  try {
    const [dishes, body, profile, overrides, kitchen, draft, groqKey, learned, snoozedOn, oldKey] = await Promise.all([allDishes(), allBody(), ...['profile', 'overrides', 'kitchen', 'draft', 'groqKey', 'learned', 'snoozedOn', 'geminiKey'].map(read)]);
    state.groqKey = groqKey ?? null;
    if (oldKey) write('geminiKey', null).catch(console.error); // photos used to be read by Google
    if (profile && Object.keys(validateProfile(profile)).length === 0) {
      Object.assign(state, { dishes, body, learned: learned ?? null, snoozedOn: snoozedOn ?? null, profile, overrides: overrides ?? {}, kitchen: { ...DEFAULT_KITCHEN, ...kitchen } });
      await drawMain();
    } else if (draft) beginSetup(draft);
    else showWelcome(root, () => beginSetup());
  } catch (error) {
    console.error(error);
    showWelcome(root, () => beginSetup());
    toast("Your phone isn't letting Katori save. Private Browsing can cause this.");
  }
  keepOffline();
}
start();
