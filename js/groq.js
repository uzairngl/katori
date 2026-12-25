// The only file that talks to the internet. It sends one photo and one question to
// Groq, with the key the user typed in. Checked by tests/photo.test.js.
// Docs: https://console.groq.com/docs/vision and /structured-outputs (read 25 Dec 2026)
const ADDRESS = 'https://api.groq.com/openai/v1/chat/completions';

// Free without a card. Groq calls it a preview, so it may be replaced one day.
export const MODEL = 'qwen/qwen3.8-27b';
const TIMEOUT = 90_000;
// The free plan allows 8,000 tokens a minute, and a photo with the food list takes about 5,000.
const MAX_ANSWER = 2000;

/** What went wrong, in words. `kind` is one of these names. */
export const PROBLEMS = {
  key: "Groq didn't accept your key. Copy it again, or make a new one, then paste it in You, Photo reading.",
  refused: "Groq knows this key, but won't let it read photos. Check your account on the page below.",
  place: "Groq won't answer from this connection. A VPN or a university network can cause this.",
  day: "You've used up the free photo readings for now. Try again later, or add the food by hand.",
  minute: 'The free plan reads about one photo a minute. Wait a minute, then try again.',
  big: 'That was too much for the free plan. Try a shorter note, or add the food by hand.',
  model: 'Groq has changed the model that reads photos, so Katori needs an update. Add the food by hand for now.',
  busy: 'Groq is busy right now. Try again in a little while.',
  slow: 'That took too long. Try again, or add the food by hand.',
  offline: "Couldn't reach Groq. Check your internet connection.",
  unclear: "The answer didn't make sense, so it was thrown away. Try again.",
  odd: "Photo reading didn't work. Try again, or add the food by hand.",
};

/** `reason` is Groq's own explanation, if it gave one. It is text from outside, so only show it as text. */
export class PhotoError extends Error {
  constructor(kind, reason = '') {
    super(kind);
    this.name = 'PhotoError';
    this.kind = kind;
    this.reason = reason;
  }
}

/** Only a Groq key passes, so a key for another service is never sent to Groq. */
export const looksLikeKey = (text) => /^gsk_\w{20,200}$/.test(text);

export function problemOf(status, body) {
  const all = JSON.stringify(body?.error ?? {});
  if (status === 401) return 'key';
  if (/restricted/i.test(all)) return 'refused';
  if (status === 403) return /network/i.test(all) ? 'place' : 'refused';
  if (status === 404 || /decommissioned|model_not_found/i.test(all)) return 'model';
  if (status === 413) return 'big';
  if (status === 429) return /per.?day|\b[RT]PD\b/i.test(all) ? 'day' : 'minute';
  if (status === 400 || status === 422) return 'format';
  return status >= 498 ? 'busy' : 'odd';
}

/** Groq's explanation, short enough to show and without the key. */
function reasonOf(body, key) {
  const message = body?.error?.message;
  return typeof message === 'string' ? message.replaceAll(key, 'your key').replace(/\s+/g, ' ').trim().slice(0, 300) : '';
}

async function call(body, { key, signal, fetcher, timeout }) {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  let late = false;
  const timer = setTimeout(() => { late = true; stop.abort(); }, timeout);
  signal?.addEventListener('abort', cancel);
  if (signal?.aborted) cancel();
  try {
    const response = await fetcher(ADDRESS, {
      method: 'POST',
      // The key goes in a header, never in the address, where it could end up in logs.
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, reasoning_effort: 'none', ...body }),
      signal: stop.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* handled just below */ }
    if (!response.ok) throw new PhotoError(problemOf(response.status, data), reasonOf(data, key));
    return data;
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    if (signal?.aborted) throw new PhotoError('cancelled');
    throw new PhotoError(late ? 'slow' : 'offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

/** The JSON in a finished answer. One that was cut short is refused. */
export function answerOf(data) {
  const choice = data?.choices?.[0];
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') throw new PhotoError('unclear');
  try {
    return JSON.parse(choice.message.content);
  } catch {
    throw new PhotoError('unclear');
  }
}

/** Groq's strict mode wants every object closed. Our own checks limit the list lengths. */
export function strictly(schema) {
  if (Array.isArray(schema)) return schema.map(strictly);
  if (typeof schema !== 'object' || schema === null) return schema;
  const { maxItems, ...rest } = schema;
  const copy = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, strictly(value)]));
  return schema.properties ? { ...copy, additionalProperties: false } : copy;
}

/** `image` is JPEG data in base64. Resolves to the parsed answer, which is still unchecked. */
export async function askAI({ key, system, question, image, schema, signal, fetcher = (...a) => fetch(...a), timeout = TIMEOUT }) {
  const ask = (words, response_format) => call({
    // Groq advises putting the instructions in the user's message for models like this one.
    messages: [{ role: 'user', content: [{ type: 'text', text: words }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}` } }] }],
    response_format, max_completion_tokens: MAX_ANSWER, temperature: 0.2,
  }, { key, signal, fetcher, timeout });
  const words = `${system}\n\n${question}`;
  try {
    return answerOf(await ask(words, { type: 'json_schema', json_schema: { name: 'food_photo', strict: true, schema: strictly(schema) } }));
  } catch (error) {
    if (error.kind !== 'format') throw error;
  }
  // The exact form was turned down, so describe it in words instead.
  try {
    return answerOf(await ask(`${words}\n\nAnswer only with JSON that fits this schema:\n${JSON.stringify(strictly(schema))}`, { type: 'json_object' }));
  } catch (error) {
    throw error.kind === 'format' ? new PhotoError('odd', error.reason) : error;
  }
}

/**
 * Asks for one word, with no photo, from the model that reads photos.
 * Resolves to null when the key works, or the PhotoError.
 */
export async function checkKey(key, fetcher = (...a) => fetch(...a)) {
  try {
    await call({ messages: [{ role: 'user', content: 'Reply with the word ok.' }], max_completion_tokens: 10 }, { key, fetcher, timeout: 30_000 });
    return null;
  } catch (error) {
    if (['day', 'minute'].includes(error.kind)) return null; // the key works, it is only used up for now
    return error.kind === 'format' ? new PhotoError('odd', error.reason) : error;
  }
}
