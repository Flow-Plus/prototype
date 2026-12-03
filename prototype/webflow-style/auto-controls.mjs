import { opinions, solveAuto } from './auto-plan.mjs';
import { courseOutcomeBadge, element } from './graph.mjs';

export function readOpinions(raw) {
  return Object.fromEntries(Object.entries(raw ?? {}).filter(([code, value]) =>
    /^[A-Z]+ \d{1,4}[A-Z]*$/.test(code) && value !== 'neutral' && Object.hasOwn(opinions, value),
  ));
}

export function opinionPicker(code, current, onChange) {
  const group = element('div', 'opinion-options');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `Opinion for ${code}`);
  for (const [value, { symbol, label }] of Object.entries(opinions)) {
    const button = element('button', `opinion-button opinion-${value}`, symbol);
    button.type = 'button';
    button.dataset.opinion = value;
    button.dataset.opinionCode = code;
    button.title = label;
    button.setAttribute('aria-label', `${label} ${code}`);
    button.setAttribute('aria-pressed', String((current ?? 'neutral') === value));
    button.addEventListener('click', () => onChange(code, value));
    group.append(button);
  }
  return group;
}

export function updatePreferenceButton(button, value = 'neutral') {
  const { symbol, label } = opinions[value];
  button.dataset.preference = value;
  button.className = `course-preference opinion-${value}`;
  button.textContent = symbol;
  button.setAttribute('aria-label', `Preference for ${button.dataset.course} · ${label}`);
}

export function createPreferenceButtons(getPreference, onChange) {
  const menu = element('span', 'course-preference-menu');
  menu.id = 'course-preference-menu';
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');
  let trigger;
  let closeTimer;

  function close(restoreFocus = false) {
    clearTimeout(closeTimer);
    if (!menu.matches(':popover-open')) return;
    menu.hidePopover();
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  const choices = Object.entries(opinions).map(([value, { symbol, label }]) => {
    const option = element('button', 'course-preference-option');
    option.type = 'button';
    option.tabIndex = -1;
    option.setAttribute('role', 'menuitemradio');
    const icon = element('span', `course-preference-symbol opinion-${value}`, symbol);
    icon.setAttribute('aria-hidden', 'true');
    option.append(icon, label);
    option.addEventListener('click', () => {
      const { course } = trigger.dataset;
      close(true);
      if ((getPreference(course) ?? 'neutral') !== value) onChange(course, value);
    });
    menu.append(option);
    return [value, option];
  });

  function position() {
    const anchor = trigger.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const { offsetWidth, offsetHeight } = menu;
    const top = anchor.bottom + offsetHeight <= height - 4 ? anchor.bottom : anchor.top - offsetHeight;
    menu.style.top = `${Math.max(4, top)}px`;
    menu.style.left = `${Math.max(4, Math.min(anchor.left, width - offsetWidth - 4))}px`;
  }

  function open(button, focusChoice = false) {
    clearTimeout(closeTimer);
    if (trigger !== button || !menu.matches(':popover-open')) {
      close();
      trigger = button;
      button.after(menu);
      const current = getPreference(button.dataset.course) ?? 'neutral';
      for (const [value, option] of choices) option.setAttribute('aria-checked', String(value === current));
      menu.setAttribute('aria-label', `Scheduling preference for ${button.dataset.course}`);
      menu.showPopover();
      position();
      button.setAttribute('aria-controls', menu.id);
      button.setAttribute('aria-expanded', 'true');
    }
    if (focusChoice) menu.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
  }

  function leave() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { if (!menu.contains(document.activeElement)) close(); }, 180);
  }

  menu.addEventListener('pointerenter', () => clearTimeout(closeTimer));
  menu.addEventListener('pointerleave', leave);
  menu.addEventListener('focusout', (event) => { if (!menu.contains(event.relatedTarget)) close(); });
  menu.addEventListener('toggle', () => trigger?.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      close(true);
      if (event.key === 'Escape') event.preventDefault();
      return;
    }
    const index = choices.findIndex(([, option]) => option === document.activeElement);
    const last = choices.length - 1;
    const next = { ArrowDown: index === last ? 0 : index + 1, ArrowUp: index <= 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choices[next][1].focus({ preventScroll: true });
  });
  window.addEventListener('resize', () => close());
  window.addEventListener('scroll', () => close(), true);

  return (code) => {
    const button = element('button', 'course-preference');
    button.type = 'button';
    button.dataset.course = code;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    updatePreferenceButton(button, getPreference(code));
    button.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') open(button); });
    button.addEventListener('pointerleave', leave);
    button.addEventListener('blur', (event) => { if (trigger === button && !menu.contains(event.relatedTarget)) close(); });
    button.addEventListener('click', () => open(button, true));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      open(button, true);
    });
    return button;
  };
}

export function createAutoRunner(requirements, archive) {
  let worker;
  let pending;
  let generation = 0;

  function cancel() {
    generation += 1;
    clearTimeout(pending);
    worker?.terminate();
    worker = undefined;
  }

  function run(data, onProgress, onResult, onError) {
    cancel();
    const next = generation;
    const finish = (result) => {
      if (next !== generation) return;
      worker?.terminate();
      worker = undefined;
      onResult(result);
    };
    function fallback() {
      worker?.terminate();
      worker = undefined;
      pending = setTimeout(() => {
        if (next !== generation) return;
        try {
          finish(solveAuto({ ...data, requirements, archive }, onProgress));
        } catch {
          onError();
        }
      }, 0);
    }
    pending = setTimeout(() => {
      try {
        worker = new Worker(new URL('./auto-worker.mjs', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data: message }) => {
          if (next !== generation) return;
          if (message.result) finish(message.result);
          else if (message.error) fallback();
          else onProgress(message.progress);
        };
        worker.onerror = (event) => {
          event.preventDefault();
          if (next === generation) fallback();
        };
        worker.postMessage({ ...data, requirements, archive });
      } catch {
        fallback();
      }
    }, 65);
  }

  return { run, cancel };
}

export function renderOpinions(container, { codes, getCourse, outcomeFor, openCourse, coursePreferenceButton }) {
  const fragment = document.createDocumentFragment();
  for (const code of codes) {
    const row = element('div', 'opinion-course');
    const intro = element('div', 'opinion-course-label');
    const title = element('button', 'degree-course-link', code);
    title.type = 'button';
    title.setAttribute('aria-label', `View ${code} course details`);
    title.addEventListener('click', () => openCourse(code, title));
    const heading = element('span', 'course-with-star');
    heading.append(title, coursePreferenceButton(code));
    const outcome = outcomeFor(code);
    if (outcome) heading.append(courseOutcomeBadge(outcome));
    intro.append(heading, element('span', '', getCourse(code).name));
    row.append(intro);
    fragment.append(row);
  }
  container.replaceChildren(fragment);
}
