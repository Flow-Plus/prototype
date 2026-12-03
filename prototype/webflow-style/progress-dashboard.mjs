import { attemptCredit, termLabel, termOrder, termYear } from './calendar.mjs';
import { evaluateDegree } from './degree.mjs';
import { element } from './graph.mjs';
import { isAcademicCourse } from './model.mjs';

const percentage = (amount, total) => total ? Math.min(amount < total ? 99 : 100, Math.round(100 * amount / total)) : 0;

function timelineProgress(timeline, targets, planned, entryTerm, today) {
  const academicTerms = new Set([...planned].filter(([code]) => isAcademicCourse(code)).map(([, term]) => term));
  const study = timeline.filter(({ id }) => targets[id] > 0 || academicTerms.has(id));
  if (!study.length) return undefined;
  const end = study.at(-1).id;
  const start = termOrder(entryTerm) <= termOrder(end) ? entryTerm : study[0].id;
  const startDate = Date.UTC(termYear(start), termOrder(start) % 3 * 4, 1);
  const endDate = Date.UTC(termYear(end), (termOrder(end) % 3 + 1) * 4, 1);
  const todayDate = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const elapsed = Math.max(0, todayDate - startDate);
  return { start, end, today, percent: percentage(elapsed, endDate - startDate) };
}

export function degreeProgress({
  requirements, archive, scheduled, outcomes, disabledRules, timeline, targets,
  entryTerm, updating = false, today = new Date(), report,
}) {
  const creditSet = (codes) => new Set(codes.filter(isAcademicCourse)
    .map((code) => attemptCredit(archive, code, requirements.equivalents)));
  const completed = new Map([...scheduled].filter(([code]) => outcomes[code] === 'passed'));
  const planned = new Map([...scheduled].filter(([code]) => outcomes[code] !== 'failed'));
  const earned = evaluateDegree(requirements, archive, completed, { disabledRules });
  const active = report.rules.filter(({ disabled }) => !disabled);
  const earnedByRule = new Map(earned.rules.map((rule) => [rule.id, rule]));
  const planComplete = !updating && report.total > 0 && report.met === report.total;
  const courseCredits = creditSet(report.total ? active.flatMap(({ matched }) => matched) : [...planned.keys()]);
  const passed = [...creditSet([...completed.keys()])].filter((credit) => courseCredits.has(credit)).length;
  const targetTotal = timeline.reduce((sum, term) => sum + (report.total ? term.target : targets[term.id] ?? 0), 0);
  const missingRequired = creditSet(active.flatMap(({ missing }) => missing ?? []));
  const missingCourses = Math.max(missingRequired.size, Number(report.met < report.total));
  const total = planComplete ? courseCredits.size : Math.max(targetTotal, courseCredits.size + missingCourses);

  return {
    courses: { total, passed, left: total - passed, percent: percentage(passed, total), estimated: !planComplete },
    requirements: { total: report.total, earned: earned.met, projected: report.met, updating },
    rules: active.map(({ id, title, target, current }) => ({ id, title, target, planned: current, earned: earnedByRule.get(id).current })),
    time: timelineProgress(timeline, targets, planned, entryTerm, today),
  };
}

function meter(label, value, projected = value) {
  const rail = element('div', 'dashboard-meter');
  rail.role = 'meter';
  rail.setAttribute('aria-label', label);
  rail.setAttribute('aria-valuemin', '0');
  rail.setAttribute('aria-valuemax', '100');
  rail.setAttribute('aria-valuenow', String(value));
  const earned = element('span', 'dashboard-meter-earned');
  const forecast = element('span', 'dashboard-meter-planned');
  earned.style.width = `${value}%`;
  forecast.style.width = `${projected}%`;
  rail.append(forecast, earned);
  return rail;
}

function metricCard(title, value) {
  const card = element('section', 'dashboard-card');
  card.append(element('h3', 'dashboard-card-label', title), element('strong', 'dashboard-stat', value));
  return card;
}

function courseCard({ passed, total, left, percent, estimated }) {
  const card = metricCard('Courses left', total ? left : '—');
  card.classList.add('dashboard-course-card');
  const text = element('div', 'dashboard-course-copy');
  text.append(...card.childNodes);
  if (total) {
    text.append(element('p', 'dashboard-caption', `${passed} of ${total} courses passed`),
      element('p', 'dashboard-note', estimated ? 'Total estimated from your course targets and placements.' : 'Based on the courses counted by your plan.'));
    const ring = element('div', 'dashboard-ring');
    ring.style.setProperty('--completion', `${percent}%`);
    const center = element('div', 'dashboard-ring-center');
    center.append(element('strong', '', `${percent}%`), element('span', '', 'passed'));
    ring.append(center);
    card.replaceChildren(text, ring);
  } else {
    text.append(element('p', 'dashboard-note', 'Set course targets or add courses to track your progress.'));
    card.replaceChildren(text);
  }
  return card;
}

function requirementCard({ total, earned, projected, updating }) {
  const percent = percentage(earned, total);
  const card = metricCard('Requirements met', total ? `${earned} of ${total}` : '—');
  card.classList.add('dashboard-requirement-card');
  if (!total) {
    card.append(element('p', 'dashboard-note', 'No enabled degree requirements.'));
    return card;
  }
  card.append(meter('Requirements met by passed courses', percent, updating ? percent : percentage(projected, total)),
    element('p', 'dashboard-caption', `${percent}% met with passed courses`),
    element('p', 'dashboard-note', updating ? 'Updating the projected total…' : `${projected} of ${total} projected with this plan (${percentage(projected, total)}%)`));
  return card;
}

function timeCard(time) {
  const card = metricCard('Time through your plan', time ? `${time.percent}%` : '—');
  card.classList.add('dashboard-time-card');
  if (!time) {
    card.append(element('p', 'dashboard-note', 'Add study terms to estimate elapsed time.'));
    return card;
  }
  const bounds = element('div', 'dashboard-time-bounds');
  bounds.append(element('span', '', termLabel(time.start)), element('span', '', termLabel(time.end)));
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(time.today);
  card.append(meter('Calendar time elapsed', time.percent), bounds,
    element('p', 'dashboard-note', `As of ${date} · Entry through the end of your last study term, including breaks and co-op.`));
  return card;
}

export function renderDegreeDashboard(container, progress, openRule) {
  const focusedRule = document.activeElement?.dataset.dashboardRule;
  const summary = element('div', 'dashboard-summary');
  summary.append(courseCard(progress.courses), requirementCard(progress.requirements), timeCard(progress.time));
  const sections = [summary];
  if (progress.rules.length) {
    const { updating } = progress.requirements;
    const breakdown = element('section', 'dashboard-breakdown');
    const heading = element('h3', '', 'Requirement progress');
    heading.id = 'dashboard-breakdown-title';
    breakdown.setAttribute('aria-labelledby', heading.id);
    const legend = element('p', 'dashboard-legend');
    legend.append(element('span', 'dashboard-key-earned', 'Completed'), element('span', 'dashboard-key-planned', 'In your plan'));
    const rules = element('ul', 'dashboard-rules');
    for (const { id, title, target, planned, earned } of progress.rules) {
      const item = element('li', 'dashboard-rule');
      const label = element('button', 'dashboard-rule-title', title);
      label.type = 'button';
      label.dataset.dashboardRule = id;
      label.onclick = () => openRule(id);
      const status = earned === target ? 'Complete' : !updating && planned === target ? 'Planned' : 'Remaining';
      const header = element('div', 'dashboard-rule-header');
      header.append(label, element('span', `dashboard-rule-status ${status.toLowerCase().replace(' ', '-')}`, status));
      const percent = percentage(earned, target);
      const amounts = updating || earned === planned ? `${earned} / ${target} completed`
        : `${earned} / ${target} completed · ${planned} in your plan`;
      item.append(header, meter(`Completed progress for ${title}`, percent, updating ? percent : percentage(planned, target)),
        element('p', 'dashboard-note', amounts));
      rules.append(item);
    }
    breakdown.append(heading, legend, rules);
    sections.push(breakdown);
  }
  container.replaceChildren(...sections);
  if (focusedRule) container.querySelector(`[data-dashboard-rule="${CSS.escape(focusedRule)}"]`)?.focus({ preventScroll: true });
}
