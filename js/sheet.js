import { h, icon, reducedMotion } from './dom.js';
import { project, rubberband, spring } from './spring.js';

let count = 0;

/**
 * A bottom sheet that follows the finger and can be caught mid-movement.
 * `build(close, show)` returns the content. `show(title, content, onBack)` swaps
 * to another page in the same sheet. `tall` keeps the height steady.
 */
export function openSheet(title, build, { tall = false } = {}) {
  let y = 0;
  let height = 1;
  let motion = null;
  let closing = false;
  const still = reducedMotion();

  const titleId = `sheet-title-${(count += 1)}`;
  const scrim = h('div.scrim');
  const heading = h('h2', { id: titleId, tabindex: '-1' }, title);
  const backSlot = h('span.back-slot');
  const handle = h('header.sheet-head', {},
    h('span.grabber'),
    backSlot,
    heading,
    h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => close() }, icon('close')),
  );
  const body = h('div.sheet-body');
  const panel = h(tall ? 'section.sheet.tall' : 'section.sheet', {}, handle, body);
  const dialog = h('dialog.sheet-host', { 'aria-labelledby': titleId }, scrim, panel);

  const paint = (value) => {
    y = value;
    if (still) return;
    panel.style.transform = `translateY(${value}px)`;
    scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - value / height)));
  };
  const settle = (to, velocity, damping, done) => {
    motion?.stop();
    motion = spring({ from: y, to, velocity, damping, response: 0.32, onUpdate: paint, onDone: done });
  };

  // The iPhone keyboard covers the bottom of the page, so lift the sheet above it.
  const view = window.visualViewport;
  const fitKeyboard = () => {
    // iPhones can report a keyboard that has already gone, so only trust it while typing.
    const typing = document.activeElement?.matches('input:not([type=radio]), textarea');
    const covered = typing ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
    dialog.style.setProperty('--keyboard', `${covered}px`);
  };

  // The sheet itself must never scroll away, only what is inside it.
  dialog.addEventListener('scroll', () => { dialog.scrollTop = 0; });

  const remove = () => {
    view?.removeEventListener('resize', fitKeyboard);
    view?.removeEventListener('scroll', fitKeyboard);
    dialog.close();
    dialog.remove();
  };
  function close(velocity = 0) {
    if (closing) return;
    closing = true;
    body.inert = true;
    if (still) {
      dialog.classList.add('fade-out');
      setTimeout(remove, 150);
    } else {
      height = panel.offsetHeight;
      settle(height, velocity, 1, remove);
    }
  }

  // Once something is saved the sheet is finished: a second tap must not save it twice.
  const finish = () => {
    panel.inert = true;
    close();
  };

  // Drag by the header
  let drag = null;
  handle.addEventListener('pointerdown', (e) => {
    if (drag || still || e.button !== 0 || e.target.closest('button')) return;
    motion?.stop();
    closing = false;
    body.inert = false;
    height = panel.offsetHeight;
    handle.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, start: e.clientY - y, points: [{ t: e.timeStamp, y: e.clientY }] };
  });
  handle.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    const raw = e.clientY - drag.start;
    paint(raw < 0 ? rubberband(raw, height) : raw);
    drag.points.push({ t: e.timeStamp, y: e.clientY });
    drag.points = drag.points.filter((p) => e.timeStamp - p.t < 100);
  });
  const release = (e) => {
    if (e.pointerId !== drag?.id) return;
    const first = drag.points[0];
    const seconds = (e.timeStamp - first.t) / 1000;
    const velocity = seconds > 0.01 ? (e.clientY - first.y) / seconds : 0;
    drag = null;
    if (velocity >= 0 && y + project(velocity) > height / 2) close(velocity);
    else settle(0, velocity, Math.abs(velocity) > 200 ? 0.85 : 1);
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);

  scrim.addEventListener('click', () => close());
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });

  const fill = (content) => body.replaceChildren(...[content].flat().filter(Boolean));
  const show = (nextTitle, content, onBack) => {
    heading.textContent = nextTitle;
    backSlot.replaceChildren(...(onBack ? [h('button.round', { type: 'button', 'aria-label': 'Back', onclick: onBack }, icon('back'))] : []));
    fill(content);
    body.scrollTop = 0;
    heading.focus({ preventScroll: true });
    body.animate([{ opacity: 0, transform: still ? 'none' : `translateX(${onBack ? 24 : -24}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  };
  fill(build(finish, show));
  document.body.append(dialog);
  dialog.showModal();
  heading.focus({ preventScroll: true });
  view?.addEventListener('resize', fitKeyboard);
  view?.addEventListener('scroll', fitKeyboard);
  height = panel.offsetHeight;
  if (!still) {
    paint(height);
    settle(0, 0, 1);
  }
}
