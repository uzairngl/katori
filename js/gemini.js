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
  verify: "Google wants you to verify your project first. It's free: tap Verify project on the page below.",
  leaked: 'Google has blocked this key. Make a new one, then paste it in You, Photo reading.',
  credit: "This key's project uses prepaid billing and has no credit left. Use a key from a project with billing off.",
  refused: "Google knows this key, but won't let its project read photos. Check the project's status on the page below.",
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

/** `reason` is Google's own explanation, if it gave one. It is text from outside, so only show it as text. */
export class PhotoError extends Error {
  constructor(kind, reason = '') {
    super(kind);
    this.name = 'PhotoError';
    this.kind = kind;
    this.reason = reason;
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
  if (status === 402) return 'credit';
  if (status === 403) return /leaked|key[^.]*blocked/i.test(all) ? 'leaked' : /VERIFICATION_REQUIRED|verif(y|ied) your|needs? verif/i.test(all) ? 'verify' : 'refused';
  if (status === 404) return 'model';
  if (status === 429) return error.code === 'quota_exceeded' || /per.?day/i.test(all) ? 'day' : 'minute';
  return status >= 500 ? 'busy' : 'odd';
}

/** Google's explanation, short enough to show and without the key. */
function reasonOf(body, key) {
  const message = [body].flat()[0]?.error?.message;
  return typeof message === 'string' ? message.replaceAll(key, 'your key').replace(/\s+/g, ' ').trim().slice(0, 300) : '';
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

/**
 * Asks each model for one word, with no photo. Only a real question shows whether the key
 * may be used: looking up a model works even when its project is refused.
 * Resolves to null when the key works, or the PhotoError.
 */
export async function checkKey(key, fetcher = (...a) => fetch(...a)) {
  let problem;
  for (const model of MODELS) {
    try {
      await call('interactions', { key, fetcher, timeout: 30_000, body: { model, store: false, input: [{ type: 'text', text: 'Reply with the word ok.' }] } });
      return null;
    } catch (error) {
      if (['day', 'minute'].includes(error.kind)) return null; // the key works, it is only used up for now
      problem = error;
      if (!TRY_NEXT.includes(error.kind)) break;
    }
  }
  return problem.kind === 'model' ? new PhotoError('odd', problem.reason) : problem;
}
