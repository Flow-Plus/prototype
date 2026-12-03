import { availableOptions, planCatalog, planLabel } from './curricula.mjs';
import { element, termOptions } from './graph.mjs';
import { maxTermTarget } from './model.mjs';
import { searchable } from './picker.mjs';

export function attachDegreeSettings(read, save) {
  const byId = (id) => document.getElementById(id);
  const open = byId('edit-degree-plan');
  const dialog = byId('degree-settings');
  const degree = byId('edit-degree-curriculum');
  const optionPicker = byId('edit-engineering-option');
  const moveCourse = byId('edit-degree-course');
  const moveTerm = byId('edit-degree-destination');
  const error = byId('degree-settings-error');
  degree.replaceChildren(...planCatalog.map((plan) => new Option(planLabel(plan), plan.id)),
    new Option('Plan courses without degree rules', 'none'));
  const syncDegree = searchable(degree, 'Search degree plans');
  let fields;

  function showOptions(selected) {
    const options = availableOptions(degree.value);
    optionPicker.replaceChildren(new Option('No option', ''), ...options.map(({ name, id }) => new Option(name, id)));
    optionPicker.value = options.some(({ id }) => id === selected) ? selected : '';
    optionPicker.parentElement.hidden = !options.length;
  }

  open.onclick = () => {
    const { curriculum, engineeringOption, terms, courses, titles, targets } = read();
    error.textContent = '';
    degree.value = curriculum;
    syncDegree();
    showOptions(engineeringOption);
    moveCourse.replaceChildren(new Option('Choose a course', ''), ...courses.map(({ code, term }) =>
      new Option(`${code} · ${term}`, code)));
    moveTerm.replaceChildren(...termOptions(terms, 'Choose a term', false));
    moveTerm.disabled = true;
    fields = terms.map(({ id, label, defaultTitle }) => {
      const row = element('tr');
      const date = element('th', '', label);
      date.scope = 'row';
      const title = element('input');
      title.type = 'text';
      title.maxLength = 100;
      title.value = titles[id] ?? '';
      title.placeholder = defaultTitle;
      title.setAttribute('aria-label', `Title for ${label}`);
      const target = element('input');
      target.type = 'number';
      target.min = 0;
      target.max = maxTermTarget;
      target.required = true;
      target.value = targets[id];
      target.setAttribute('aria-label', `Course target for ${label}`);
      const titleCell = element('td');
      const targetCell = element('td');
      titleCell.append(title);
      targetCell.append(target);
      row.append(date, titleCell, targetCell);
      return { id, row, title, target };
    });
    byId('degree-settings-terms').replaceChildren(...fields.map(({ row }) => row));
    dialog.showModal();
  };
  degree.onchange = () => showOptions(optionPicker.value);
  moveCourse.onchange = () => {
    moveTerm.disabled = !moveCourse.value;
    moveTerm.required = Boolean(moveCourse.value);
    if (moveTerm.disabled) moveTerm.value = '';
  };
  byId('cancel-degree-settings').onclick = () => dialog.close();
  dialog.onclose = () => open.focus({ preventScroll: true });
  byId('degree-settings-form').onsubmit = (event) => {
    event.preventDefault();
    const problem = save({
      degreePlan: degree.value,
      engineeringOption: optionPicker.value,
      titles: Object.fromEntries(fields.map(({ id, title }) => [id, title.value.trim()])),
      targets: Object.fromEntries(fields.map(({ id, target }) => [id, target.valueAsNumber])),
      course: moveCourse.value,
      destination: moveTerm.value,
    });
    if (problem) error.textContent = problem;
    else dialog.close();
  };
}
