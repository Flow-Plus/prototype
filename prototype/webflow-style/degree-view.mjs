import { degreeCourseSets } from './degree.mjs';
import { attemptLabel, courseCode } from './calendar.mjs';
import { byRatings, ratingLabel } from './ratings.mjs';
import { courseOutcomeBadge, element } from './graph.mjs';
import { isPinned } from './model.mjs';

const pageSize = 10;

function progress(label) {
  const bar = element('progress', 'degree-progress');
  bar.setAttribute('aria-label', label);
  return bar;
}

function sourceLink(url, label) {
  const link = element('a', 'degree-source', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

function courseReference(code, actions, { counted = false, draggable = false } = {}) {
  const { findPlacement, locateCourse, showCourse, favoriteStar, makeDraggable } = actions;
  const placement = findPlacement(code, counted);
  const fullCode = placement?.code ?? courseCode(code);
  const displayCode = attemptLabel(placement?.attempt ?? code);
  const item = element('span', 'course-with-star degree-code');
  item.classList.toggle('counted', counted);
  const link = element('button', 'degree-course-link', displayCode);
  link.type = 'button';
  link.setAttribute('aria-label', placement ? `Show ${displayCode} in the schedule` : `Plan ${code}`);
  link.title = placement?.term.label ?? actions.getCourse(code).name;
  if (draggable && !isPinned(placement?.outcome)) makeDraggable?.(link, code);
  link.addEventListener('click', () => {
    if (findPlacement(code, counted)) locateCourse(code, counted);
    else showCourse(code, link, true);
  });
  item.append(link, favoriteStar(fullCode));
  if (placement?.outcome) {
    item.classList.add(`outcome-${placement.outcome}`);
    item.append(courseOutcomeBadge(placement.outcome));
  }
  const preference = actions.coursePreferenceButton(fullCode);
  if (preference) item.append(preference);
  return item;
}

function courseChoice(code, counted, actions, draggable) {
  const placement = actions.findPlacement(code);
  const { name } = actions.getCourse(placement?.code ?? code);
  const item = element('div', 'degree-course-choice');
  item.append(courseReference(code, actions, { counted: counted.has(placement?.code ?? code), draggable }),
    element('span', 'degree-choice-name', [name, ratingLabel(code)].filter(Boolean).join(' · ')));
  return item;
}

function coursePicker(requirements, archive, actions, remainingOnly, view) {
  const content = element('div', 'degree-eligible-content');
  const search = element('input', 'degree-eligible-search');
  search.type = 'search';
  search.value = view.query ?? '';
  search.placeholder = 'Filter by code or title';
  const results = element('div', 'degree-eligible-groups');
  content.append(search, results);
  let sets = [];
  let fullSets;
  let currentRule;
  const sizes = view.sizes ??= [];
  let signature;
  let previousPlan;
  let counted;

  function orderedSets(rule, remaining, countedElsewhere) {
    const choices = degreeCourseSets(requirements, archive, rule, { remainingOnly: remaining, countedElsewhere });
    return rule.type === 'required' ? choices : choices.map((set) => ({
      ...set, options: [...set.options].sort(([a], [b]) => byRatings(a, b)),
    }));
  }

  function render() {
    const simplify = (value) => value.toLowerCase().replace(/\s/g, '');
    const query = simplify(search.value);
    const pool = remainingOnly && query ? (fullSets ??= orderedSets(currentRule, false)) : sets;
    const sections = [];
    for (const [index, { title, options }] of pool.entries()) {
      const matches = options.filter((entry) => !query || entry.some((code) => {
        const { name, aliases = [] } = actions.getCourse(code);
        return [code, name, ...aliases].some((value) => simplify(value).includes(query));
      }));
      if (!matches.length) continue;
      const section = element('section', 'degree-eligible-group');
      section.dataset.setIndex = index;
      if (title) section.append(element('h4', '', title));
      const list = element('ul', 'degree-eligible-list');
      sizes[index] ??= pageSize;
      for (const entry of matches.slice(0, sizes[index])) {
        const item = element('li', 'degree-eligible-option');
        for (const [position, code] of entry.entries()) {
          if (position) item.append(element('span', 'degree-eligible-pair', '+'));
          item.append(courseChoice(code, counted, actions, remainingOnly));
        }
        list.append(item);
      }
      section.append(list);
      if (matches.length > sizes[index]) {
        const more = element('button', 'button degree-more', `Show more (${sizes[index]} of ${matches.length})`);
        more.type = 'button';
        more.addEventListener('click', () => {
          const firstNew = sizes[index];
          sizes[index] += pageSize;
          render();
          results.querySelector(`[data-set-index="${index}"]`)
            ?.querySelectorAll('.degree-eligible-option')[firstNew]?.querySelector('button')?.focus();
        });
        section.append(more);
      }
      sections.push(section);
    }
    const message = query ? 'No eligible courses match.' : 'No remaining eligible courses.';
    results.replaceChildren(...(sections.length ? sections : [element('p', 'quiet-message', message)]));
  }

  search.addEventListener('input', () => {
    view.query = search.value;
    sizes.fill(pageSize);
    render();
  });

  function update(rule, countedElsewhere) {
    const nextSignature = JSON.stringify([rule.id, rule.matched, remainingOnly ? rule.missing : null, countedElsewhere]);
    const plan = actions.getPlan();
    if (signature === nextSignature && previousPlan === plan) return;
    signature = nextSignature;
    previousPlan = plan;
    if (currentRule?.id !== rule.id) fullSets = undefined;
    currentRule = rule;
    counted = new Set(rule.matched);
    sets = orderedSets(rule, remainingOnly, countedElsewhere);
    search.setAttribute('aria-label', `Search eligible courses for ${rule.title}`);
    search.hidden = !remainingOnly && sets.reduce((sum, set) => sum + set.options.length, 0) <= pageSize && !search.value;
    render();
  }

  return { content, update };
}

function eligibleCourses(rule, requirements, archive, actions, view) {
  const details = element('details', 'degree-rule-details degree-eligible');
  details.open = view.open ?? false;
  details.append(element('summary', '', 'Eligible courses'));
  let current = rule;
  let picker;
  details.addEventListener('toggle', () => {
    view.open = details.open;
    if (!details.open) return;
    if (!picker) {
      picker = coursePicker(requirements, archive, actions, false, view);
      details.append(picker.content);
    }
    picker.update(current);
  });
  return {
    details,
    update(next) {
      current = next;
      if (details.open) picker?.update(next);
    },
  };
}

export function renderDegreeSidebar(container, requirements, archive, actions) {
  const cards = new Map();
  for (const { id, title, description } of requirements.rules) {
    const details = element('details', 'sidebar-degree-rule');
    const view = actions.ruleView(id).sidebar ??= {};
    details.open = view.open ?? false;
    const summary = element('summary', 'sidebar-degree-summary');
    const progress = element('span', 'sidebar-degree-progress');
    summary.append(element('span', '', title), progress);
    details.append(summary);
    let picker;
    let current;
    let countedElsewhere;
    details.addEventListener('toggle', () => {
      view.open = details.open;
      if (!details.open || !current) return;
      if (!picker) {
        picker = coursePicker(requirements, archive, actions, true, view);
        const body = element('div', 'sidebar-degree-body');
        body.append(element('p', 'degree-rule-description', description), picker.content);
        details.append(body);
      }
      picker.update(current, countedElsewhere);
    });
    cards.set(id, {
      details,
      update(rule, counted) {
        current = rule;
        countedElsewhere = counted;
        progress.textContent = `${rule.current}/${rule.target}`;
        details.hidden = rule.met || rule.disabled;
        if (!details.hidden && details.open) picker?.update(rule, counted);
      },
    });
  }

  container.replaceChildren(...[...cards.values()].map(({ details }) => details));
  return (report) => {
    const counted = [...new Set(report.rules.flatMap(({ matched }) => matched))];
    for (const rule of report.rules) cards.get(rule.id).update(rule, counted);
  };
}

function courseCodes(codes, label, actions, counted = false) {
  const group = element('div', 'degree-course-codes');
  group.append(element('strong', '', label));
  for (const code of new Set(codes)) group.append(courseReference(code, actions, { counted }));
  return group;
}

function updateCourseGroups(container, rule, actions) {
  const missing = rule.missing ?? [];
  const codes = [...rule.matched, ...rule.additional, ...missing];
  const locations = codes.map((code) => {
    const placement = actions.findPlacement(code, rule.matched.includes(code));
    return placement && [placement.code, placement.term.id, placement.outcome];
  });
  const signature = JSON.stringify([rule.matched, rule.additional, missing, locations]);
  if (container.dataset.courses === signature) return;
  container.dataset.courses = signature;
  const contents = [];
  if (rule.matched.length) contents.push(courseCodes(rule.matched, 'Counted', actions, true));
  if (rule.additional.length) contents.push(courseCodes(rule.additional, 'Additional eligible', actions));
  if (missing.length) contents.push(courseCodes(missing, 'Missing', actions));
  if (!contents.length) contents.push(element('p', '', 'No eligible courses are scheduled for this rule.'));
  container.replaceChildren(...contents);
}

export function renderCourseContributions(container, rules, { usedBy, listedFor }, actions) {
  const contents = [];
  if (rules.length) {
    const list = element('ul', 'contribution-list');
    for (const { id, title, status } of rules) {
      const item = element('li', 'contribution-rule');
      const link = element('button', 'degree-course-link', title);
      link.type = 'button';
      link.addEventListener('click', () => actions.showDegreeRule(id));
      item.append(link, element('span', `rule-status${status === 'Counted' ? ' met' : ' neutral'}`, status));
      list.append(item);
    }
    contents.push(list);
  } else {
    contents.push(element('p', 'quiet-message', 'No modeled degree rules list this course.'));
  }
  if (usedBy.length) contents.push(courseCodes(usedBy, 'Prerequisite for', actions, true));
  if (listedFor.length) contents.push(courseCodes(listedFor, 'Prerequisite option for', actions));
  container.replaceChildren(...contents);
}

function ruleRow(rule, requirements, archive, actions) {
  const row = element('li', 'degree-rule');
  row.dataset.degreeRule = rule.id;
  const heading = element('div', 'degree-rule-heading');
  const title = element('h3', '', rule.title);
  title.tabIndex = -1;
  const status = element('span', 'rule-status');
  const controls = element('div', 'degree-rule-controls');
  const toggle = element('input', 'degree-rule-toggle');
  toggle.type = 'checkbox';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', `Use rule ${rule.title}`);
  toggle.addEventListener('change', () => actions.setRuleEnabled(rule.id, toggle.checked));
  controls.append(status, toggle);
  heading.append(title, controls);
  row.append(heading, element('p', 'degree-rule-description', rule.description));
  const bar = progress(`${rule.title} progress`);
  const amount = element('span', '');
  const tracking = element('div', 'degree-rule-tracking');
  tracking.append(bar, amount);
  row.append(tracking);
  const checks = element('ul', 'degree-option-checks');
  checks.hidden = true;
  if (rule.type === 'engineeringOption') row.append(checks);

  const details = element('details', 'degree-rule-details');
  const view = actions.ruleView(rule.id);
  details.open = view.courseDetails ?? true;
  details.addEventListener('toggle', () => { view.courseDetails = details.open; });
  const counted = element('div', 'degree-counted');
  details.append(element('summary', '', 'Course details'), counted);
  if (rule.source) details.append(sourceLink(requirements.sources[rule.source], 'View calendar requirement'));
  const eligible = eligibleCourses(rule, requirements, archive, actions, view.eligible ??= {});
  row.append(details, eligible.details);

  function update(next) {
    toggle.checked = !next.disabled;
    status.classList.toggle('met', next.met);
    status.classList.toggle('neutral', next.disabled);
    status.textContent = next.disabled ? 'Off' : next.met ? 'Met' : 'Incomplete';
    details.hidden = eligible.details.hidden = Boolean(next.disabled);
    tracking.hidden = Boolean(next.disabled) || next.target <= 1;
    checks.hidden = Boolean(next.disabled) || !next.checks;
    if (next.disabled) return;
    bar.max = next.target;
    bar.value = next.current;
    amount.textContent = `${next.current} / ${next.target}${next.available > next.target ? ` · ${next.available} eligible` : ''}`;
    if (next.checks) checks.replaceChildren(...next.checks.map(({ title, current, target }) => {
      const item = element('li');
      item.append(element('span', '', title), element('strong', current >= target ? 'met' : '', `${current} / ${target}`));
      return item;
    }));
    updateCourseGroups(counted, next, actions);
    eligible.update(next);
  }

  return { row, update };
}

export function renderDegreeReport(container, report, requirements, archive, actions) {
  const overview = element('section', 'degree-overview');
  const summary = element('div', 'degree-overview-heading');
  const state = element('strong', '');
  const percent = element('span', '');
  const bar = progress('Degree rules met');
  const count = element('p', '');
  summary.append(state, percent);
  overview.append(summary, bar, count);

  const list = element('ul', 'degree-rule-list');
  const rows = report.rules.map((rule) => ruleRow(rule, requirements, archive, actions));
  list.append(...rows.map(({ row }) => row));
  const manual = element('section', 'degree-manual');
  manual.append(
    element('h3', '', 'Confirm separately'),
    element('p', '', 'Check grades, the published course sequence, evaluations, and approvals separately from the plan percentage.'),
  );
  const reviewList = element('ul', '');
  for (const rule of requirements.manualReview) {
    const item = element('li', '');
    item.append(
      element('p', '', rule.description),
      sourceLink(requirements.sources[rule.source], rule.title),
    );
    if (rule.workReport && actions.records?.length) {
      const passed = actions.records.flatMap((term) => term.courses.filter((course) => course.outcome === 'passed'));
      const work = actions.records.filter((term) => term.courses.some((course) => course.code.startsWith('COOP ') && course.outcome === 'passed'));
      const pd = [...new Set(passed.map((course) => course.code).filter((code) => code.startsWith('PD ')))];
      item.append(element('p', '', `Transcript credit: ${work.length} work terms and ${pd.length} PD courses${pd.length ? ' (' + pd.join(', ') + ')' : ''}.`));
    }
    reviewList.append(item);
  }
  manual.append(reviewList);
  container.replaceChildren(overview, list, manual);

  function update(next) {
    state.textContent = !next.total ? 'No active rules' : next.met === next.total ? 'Passes the modeled requirements' : 'Degree requirements incomplete';
    percent.hidden = bar.hidden = count.hidden = !next.total;
    percent.textContent = `${next.percent}%`;
    bar.max = next.total || 1;
    bar.value = next.met;
    count.textContent = `${next.met} of ${next.total} enabled rules met.`;
    rows.forEach((row, index) => row.update(next.rules[index]));
  }
  update(report);
  return update;
}
