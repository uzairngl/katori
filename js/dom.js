const SVG = 'http://www.w3.org/2000/svg';

/**
 * h('button.primary', { onclick }, 'Save'). Text always goes in as text, never
 * as HTML, so nothing typed or read from a photo can run as code.
 */
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value' || key === 'checked') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  today: 'M12 3a9 9 0 1 1-8.5 6M12 8v4l3 2',
  history: 'M5 20V11M12 20V4M19 20v-6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  targets: 'M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l8-8M17 4v3h3',
  you: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5',
  danger: 'M12 4l9 16H3zM12 10v4M12 17v.01',
  caution: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16v.01',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z',
  info: 'M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10',
};

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Same as h(), for SVG shapes. */
export function s(tag, attributes = {}, ...children) {
  const el = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

/** Reads "72,5" and "72.5" the same way. Empty is null, nonsense is NaN. */
export function parseNumber(text) {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : NaN;
}

let toastTimer;
/** With an action the message stays until tapped, unless `seconds` is given. */
export function toast(message, action, seconds = action ? 0 : 3.5) {
  const box = document.getElementById('toast');
  const hide = () => box.classList.remove('show');
  clearTimeout(toastTimer);
  box.replaceChildren(h('span', {}, message));
  if (action) box.append(h('button', { type: 'button', onclick: () => { hide(); action.run(); } }, action.label));
  box.classList.add('show');
  if (seconds) toastTimer = setTimeout(hide, seconds * 1000);
}
