// Everything is kept in IndexedDB on this device. This file sends nothing anywhere.
//   settings  profile, overrides, kitchen, draft, geminiKey, learned, snoozedOn (by name)
//   log       one record per food eaten, with its own copy of the nutrients
//   dishes    saved dishes, in the same shape as a food
//   days      the calorie target that applied on each logged day
//   body      weight and waist, at most one record per day
const NAME = 'katori';
const DB_VERSION = 4;
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const has = (name) => db.objectStoreNames.contains(name);
      if (!has('settings')) db.createObjectStore('settings');
      if (!has('log')) db.createObjectStore('log', { keyPath: 'id' }).createIndex('day', 'day');
      if (!has('dishes')) db.createObjectStore('dishes', { keyPath: 'id' });
      if (!has('days')) db.createObjectStore('days', { keyPath: 'day' });
      if (!has('body')) db.createObjectStore('body', { keyPath: 'day' });
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let another tab upgrade the database, and reopen if the phone closes it.
      db.onversionchange = () => { db.close(); opening = undefined; };
      db.onclose = () => { opening = undefined; };
      resolve(db);
    };
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
  return opening;
}

/** `work` gets one function per store and returns the request whose result is wanted. */
async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = work(...stores.map((name) => tx.objectStore(name)));
    // Wait for the transaction, not the request: only then is it really saved.
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const read = (key) => run(['settings'], 'readonly', (s) => s.get(key));
export const write = (key, value) => run(['settings'], 'readwrite', (s) => s.put(value, key));

export const entriesOn = (day) => run(['log'], 'readonly', (log) => log.index('day').getAll(day));
export const allEntries = () => run(['log'], 'readonly', (log) => log.getAll());
export const entriesSince = (day) => run(['log'], 'readonly', (log) => log.index('day').getAll(IDBKeyRange.lowerBound(day)));
export const allDays = () => run(['days'], 'readonly', (days) => days.getAll());
/**
 * Entries of one day, saved together: either all of them or none. A past day keeps
 * the target it had, because suggestions depend on when the target changed.
 */
export const saveEntries = (entries, target, today) => run(['log', 'days'], 'readwrite', (log, days) => {
  const { day } = entries[0];
  const old = days.get(day);
  old.onsuccess = () => { if (day >= today || !old.result) days.put({ day, kcal: target }); };
  entries.forEach((entry) => log.put(entry));
});
export const removeEntry = (id) => run(['log'], 'readwrite', (log) => log.delete(id));

export const allDishes = () => run(['dishes'], 'readonly', (dishes) => dishes.getAll());
export const saveDish = (dish) => run(['dishes'], 'readwrite', (dishes) => dishes.put(dish));
export const removeDish = (id) => run(['dishes'], 'readwrite', (dishes) => dishes.delete(id));

export const allBody = () => run(['body'], 'readonly', (body) => body.getAll());
/** Saves a measurement and the settings that go with it, together. */
export const saveBody = (record, settings = {}) => run(['body', 'settings'], 'readwrite', (body, s) => {
  for (const [key, value] of Object.entries(settings)) s.put(value, key);
  body.put(record);
});
export const removeBody = (day) => run(['body'], 'readwrite', (body) => body.delete(day));
/** Saves several settings together. */
export const writeAll = (settings) => run(['settings'], 'readwrite', (s) => {
  for (const [key, value] of Object.entries(settings)) s.put(value, key);
});

export const clearAll = () => run(['settings', 'log', 'days', 'dishes', 'body'], 'readwrite', (...stores) => {
  stores.forEach((s) => s.clear());
});

/**
 * Swaps everything for a backup. If any part fails, nothing changes. The Gemini key
 * is never in a backup, so the one on this phone stays.
 */
export const replaceAll = ({ settings, log, days, dishes, body }) => run(['settings', 'log', 'days', 'dishes', 'body'], 'readwrite', (s, l, d, m, b) => {
  [l, d, m, b].forEach((store) => store.clear());
  s.delete(IDBKeyRange.upperBound('geminiKey', true));
  s.delete(IDBKeyRange.lowerBound('geminiKey', true));
  for (const [key, value] of Object.entries(settings)) s.put(value, key);
  log.forEach((entry) => l.put(entry));
  days.forEach((day) => d.put(day));
  dishes.forEach((dish) => m.put(dish));
  body.forEach((record) => b.put(record));
});

/** Asks the phone not to clear our data when it runs low on space. */
export const askToKeep = () => navigator.storage?.persist?.().catch(() => false);
