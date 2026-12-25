// The only file that talks to the internet. It sends one photo and one question to
// Google's Gemini API, with the key the user typed in. Checked by tests/photo.test.js.
// Docs: https://aistudio.google.com/docs/interactions-overview (read 24 Dec 2026)
const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Both are free without billing. Each has its own limit, so the second is a spare.
export const MODELS = ['gemini-helium', 'gemini-4-hydrogen'];
const TIMEOUT = 90_000;

/** What went wrong, in words. `kind` is one of these names. */
export const PROBLEMS = {
  key: "Google didn't accept your key. If you just made it, wait a minute and try again. Otherwise paste it again in You, Photo reading.",
  refused: 'Google refused this key. Open Google AI Studio to see whether the key or its project is blocked.',
  place: "Google doesn't offer this service where you are now. A VPN can cause this.",
  day: "You've used up today's free photo readings. They come back at midnight Pacific time, between 12 and 1 pm in Pakistan.",
  minute: 'Too many photos at once. Wait a minute, then try again.',
  busy: 'Google is busy right now. Try again in a little while.',
  slow: 'That took too long. Try again, or add the food by hand.',
  offline: "Couldn't reach Google. Check your internet connection.",
  blocked: "Google wouldn't read this photo. Try a closer one with only the food in it.",
  unclear: "The answer didn't make sense, so it was thrown away. Try again.",
  odd: "Photo reading didn't work. Try again, or add the food by hand.",
};

export class PhotoError extends Error {
  constructor(kind) {
    super(kind);
    this.name = 'PhotoError';
    this.kind = kind;
  }
}

/** Newer keys can look different, so only check that it could be a key at all. */
export const looksLikeKey = (text) => /^[\w.-]{20,200}$/.test(text);

const BLOCKED = ['safety', 'recitation', 'language', 'prohibited_content', 'spii', 'blocklist', 'content_blocked'];
const TRY_NEXT = ['model', 'day', 'minute', 'busy'];

/** Google answers in two styles: its key check sends a list, the API itself an object. */
export function problemOf(status, body) {
  const error = [body].flat()[0]?.error ?? {};
  const all = JSON.stringify(error);
  if (status === 401 || all.includes('API_KEY_INVALID')) return 'key';
  if (/location is not supported/i.test(all)) return 'place';
  if (BLOCKED.includes(error.code)) return 'blocked';
  if (status === 402 || status === 403) return 'refused';
  if (status === 404) return 'model';
  if (status === 429) return error.code === 'quota_exceeded' || /per.?day/i.test(all) ? 'day' : 'minute';
  return status >= 500 ? 'busy' : 'odd';
}

async function call(path, { key, body, signal, fetcher, timeout }) {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  let late = false;
  const timer = setTimeout(() => { late = true; stop.abort(); }, timeout);
  signal?.addEventListener('abort', cancel);
  if (signal?.aborted) cancel();
  try {
    const response = await fetcher(`${BASE}/${path}`, {
      method: body ? 'POST' : 'GET',
      // The key goes in a header, never in the address, where it could end up in logs.
      // Don't add Api-Revision: Google's docs show it, but it is refused from a web page.
      headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
      signal: stop.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* handled just below */ }
    if (!response.ok) throw new PhotoError(problemOf(response.status, data));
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

/** The JSON in a finished answer. The model's own thinking steps are skipped. */
export function answerOf(data) {
  if (data?.error) throw new PhotoError(BLOCKED.includes(data.error.code) ? 'blocked' : 'unclear');
  if (data?.status !== 'completed' || !Array.isArray(data.steps)) throw new PhotoError('unclear');
  const text = data.steps.filter((s) => s?.type === 'model_output' && Array.isArray(s.content))
    .flatMap((s) => s.content).filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new PhotoError('unclear');
  }
}

/** `image` is JPEG data in base64. Resolves to the parsed answer, which is still unchecked. */
export async function askGemini({ key, system, question, image, schema, signal, fetcher = (...a) => fetch(...a), timeout = TIMEOUT }) {
  for (const [i, model] of MODELS.entries()) {
    try {
      return answerOf(await call('interactions', {
        key, signal, fetcher, timeout,
        body: {
          model,
          store: false, // otherwise Google keeps the request for a day
          system_instruction: system,
          input: [{ type: 'text', text: question }, { type: 'image', data: image, mime_type: 'image/jpeg' }],
          response_format: { type: 'text', mime_type: 'application/json', schema },
        },
      }));
    } catch (error) {
      if (TRY_NEXT.includes(error.kind) && i < MODELS.length - 1) continue;
      throw error.kind === 'model' ? new PhotoError('odd') : error;
    }
  }
  throw new PhotoError('odd');
}

/** Asks about a model, which sends no photo. Resolves to null when the key works, or a problem. */
export async function checkKey(key, fetcher = (...a) => fetch(...a)) {
  try {
    await call(`models/${MODELS[0]}`, { key, fetcher, timeout: 15_000 });
    return null;
  } catch (error) {
    return error.kind === 'model' ? null : error.kind;
  }
}
