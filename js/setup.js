import { h, icon, reducedMotion } from './dom.js';
import { checkStep, newDraft, STEPS } from './fields.js';

export function showWelcome(root, start) {
  root.replaceChildren(h('main.welcome', {},
    h('img', { src: 'icons/icon-192.png', alt: '', width: 96, height: 96 }),
    h('h1', {}, 'Katori'),
    h('p', {}, 'A calorie tracker for the food you really eat. What you enter is saved on this phone, not on a server.'),
    h('button.primary', { type: 'button', onclick: start }, 'Set up my targets'),
    h('p.note', {}, 'For adults 18 and over. Targets are estimates, not medical advice.'),
  ));
}

/** `saved` lets someone who closed the app mid-setup carry on. */
export function showSetup(root, { saved, onStep, onFinish }) {
  const draft = saved?.draft ?? newDraft();
  let index = Math.min(saved?.index ?? 0, STEPS.length - 1);

  const bar = h('div.progress', { role: 'progressbar', 'aria-label': 'Setup', 'aria-valuemin': 1, 'aria-valuemax': STEPS.length },
    STEPS.map(() => h('span')));
  const back = h('button.round', { type: 'button', 'aria-label': 'Back', onclick: () => go(-1) }, icon('back'));
  const page = h('main.page');
  const next = h('button.primary', { type: 'submit' });
  const form = h('form.setup', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (!checkStep(STEPS[index], draft, page)) return;
      if (index === STEPS.length - 1) onFinish(draft);
      else go(1);
    },
  }, h('header.setup-top', {}, back, bar), page, h('div.dock', {}, next));

  function draw(direction) {
    const step = STEPS[index];
    [...bar.children].forEach((s, i) => s.classList.toggle('done', i <= index));
    bar.setAttribute('aria-valuenow', index + 1);
    back.classList.toggle('gone', index === 0);
    next.textContent = index === STEPS.length - 1 ? 'Show my targets' : 'Next';
    const title = h('h1', { tabindex: '-1' }, step.title);
    const content = h('div.step', {}, title, h('p.intro', {}, step.intro), step.render(draft));
    page.replaceChildren(content);
    page.scrollTop = 0;
    if (!direction) return;
    title.focus({ preventScroll: true });
    const from = reducedMotion() ? 'none' : `translateX(${direction * 28}px)`;
    content.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }],
      { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }
  function go(direction) {
    index += direction;
    draw(direction);
    onStep({ draft, index });
  }
  draw(0);
  root.replaceChildren(form);
}
