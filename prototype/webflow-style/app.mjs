import { searchable, setOptionalChoices } from './picker.mjs';
import { scheduleRequested } from './auto-plan.mjs';
import { attachComparison } from './compare.mjs';
import psychologyCourses from './psychology-courses.json' with { type: 'json' };
import { attemptLabel, courseCode, courseCredit, createTerms, currentTermId, initialPlan, isRepeatableCourse, isTermLocked, lastPlanYear, sampleCatalog, solverLockCutoff, termLabel, termOrder, termYear } from './calendar.mjs';
import {
  clearedPlan, countableSchedule, courseSchedule, courseStatus, explainMissing, groupProgress, indexPlan, isAcademicCourse, isPinned,
  isPrerequisiteOverridden, maxTermTarget, missingGroups, outcomeLabels, prerequisiteChanges, prerequisiteGroupsAt,
  prerequisiteKey, requiredPrerequisiteGroups,
  nextCourseAttempt, placeCourse, planWithLockedSuggestions, profileThroughLevel, readOutcomes, readPlan, readTermDetails, readTermTargets, readYearRange, removeCourse, representativeAttempts,
} from './model.mjs';
import { courseOutcomeBadge, element, renderGraph, termOptions } from './graph.mjs';
import { degreeCourseSets, evaluateDegree, planningRules } from './degree.mjs';
import { attachDegreeSettings } from './degree-settings.mjs';
import { renderCourseContributions, renderDegreeReport, renderDegreeSidebar } from './degree-view.mjs';
import { degreeProgress, renderDegreeDashboard } from './progress-dashboard.mjs';
import { openCalendars, recordSolve, renderHistory } from './calendars.mjs';
import { attachOnboarding } from './onboarding.mjs';
import { readImportedPlan, readRepeatedCourseNotes } from './transcript.mjs';
import {
  allowsOffering, byRatings, hasOfferingData, isPsychologyUndergraduate, odysseyProjectedTerms, offeringHistory,
  offeringEvidence, offeringProjections, offeringRevision, offerings, offeringStatus, ratingLabel,
} from './ratings.mjs';
import { createAutoRunner, createPreferenceButtons, opinionPicker, readOpinions, renderOpinions, updatePreferenceButton } from './auto-controls.mjs';
import { addEngineeringOption, addMinor, curriculumFor, referenceLists, planCatalog, availableMinors, availableOptions, planInfo } from './curricula.mjs';
import { calendarWithAliases, catalogDate, createCourseCatalog, formerCodes, indexCourseDependents } from './course-catalog.mjs';
import archive2026 from './calendar-courses-2026.json' with { type: 'json' };
import archive2024 from './calendar-courses.json' with { type: 'json' };

const published = document.documentElement.hasAttribute('data-published-profile');
const queryParams = new URLSearchParams(location.search);
const personal = published
  ? queryParams.get('plan') === 'personal'
  : location.pathname === '/personal';
const studyLevels = Object.keys(curriculumFor().coreByLevel);
const requestedLevel = queryParams.get('through') ?? (queryParams.get('variant') === 'without-3b' ? '3A' : '');
const throughLevel = personal && studyLevels.includes(requestedLevel) ? requestedLevel : '';
const importedProfile = personal
  ? await fetch(published ? './alex-plan.json' : './api/profile').then((response) => response.ok ? response.json() : null).catch(() => null)
  : null;
const scope = personal ? '-alex' + (throughLevel ? `-through-${throughLevel.toLowerCase()}` : '') : '';
const storageKey = `uwflow-webflow-planner-v1${scope}`;
const planningModeKey = 'uwflow-webflow-planner-planning-mode';
const offeringWarningsKey = 'uwflow-webflow-planner-offering-warnings';
let automaticPlanning = true;
let offeringWarnings = false;
try {
  automaticPlanning = localStorage.getItem(planningModeKey) !== 'go';
  offeringWarnings = localStorage.getItem(offeringWarningsKey) === 'on';
} catch {
  // Use the defaults when browser storage is unavailable.
}
document.documentElement.toggleAttribute('data-offering-warnings', offeringWarnings);
const calendars = openCalendars({
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
}, storageKey, personal ? 'Personal calendar' : 'Sample calendar');
const saved = readRepeatedCourseNotes(calendars.saved);
const view = calendars.view;
history.scrollRestoration = 'manual';
const ruleViews = view.rules ?? {};
let restoringView = true;
let leavingCalendar = false;
let viewTimer;
const setup = saved?.setup;
const curriculum = saved?.degreePlan ?? setup?.curriculum;
const planningRevision = 5;
const profile = setup ? null : profileThroughLevel(importedProfile, throughLevel);
const favoritesKey = `uwflow-webflow-planner-favorites-v1${scope}`;
const programRequirements = curriculumFor(curriculum);
const currentCalendar = planInfo(curriculum)?.year >= 2026;
const archive = calendarWithAliases(currentCalendar ? archive2026 : archive2024);
const courseRecords = psychologyCourses.details[currentCalendar ? '2026' : '2024'];
const minors = availableMinors(curriculum);
const minor = minors.find((m) => m.id === (saved?.minor ?? setup?.profile?.minor))?.id ?? '';
const options = availableOptions(curriculum);
const selectedOption = options.find(({ id }) => id === (saved?.engineeringOption ?? setup?.profile?.engineeringOption));
const engineeringOption = selectedOption?.id ?? '';
const equivalents = { ...formerCodes, ...programRequirements.equivalents, ...profile?.equivalents };
const degreeRequirements = addMinor({ ...programRequirements, equivalents,
  program: curriculum === 'none' ? setup?.profile?.program ?? 'Course plan' : programRequirements.program,
  calendar: curriculum === 'none' ? 'Course history' : programRequirements.calendar,
  manualReview: curriculum === 'none' ? [] : [...programRequirements.manualReview, {
    title: 'Published course sequence', source: 'program',
    description: 'Check the academic calendar for official timing requirements and any approvals for changing the sequence.',
  }],
  rules: curriculum === 'none' ? [] : planningRules(programRequirements).filter(({ id }) => id !== 'demo-course')
    .map((rule) => rule.type === 'required' && rule.level ? {
      ...rule, title: `Required courses · ${rule.level} course set`,
      description: 'These courses count toward the degree in any term.',
    } : rule),
}, archive, minor);
const requirements = addEngineeringOption(degreeRequirements, curriculum, engineeringOption);
const pageSize = 30;
const byId = (id) => document.getElementById(id);
const dialog = byId('course-dialog');
const degreeDialog = byId('degree-dialog');
const outcomeDialog = byId('outcome-dialog');
const termEditor = byId('term-editor');
const entryTitle = byId('term-entry-title');
const entryBody = byId('term-entry-body');
const degreeButton = byId('open-degree-check');
const dashboardButton = byId('open-degree-dashboard');
const dashboardDialog = byId('degree-dashboard');
const exportPlanButton = byId('export-plan-pdf');
const search = byId('course-search');
search.value = view.search ?? '';
const sidebarSections = [...document.querySelectorAll('.sidebar-section')];
const catalogSection = byId('catalog-section');
const courseList = byId('catalog-list');
const favoritesList = byId('favorites-list');
const board = byId('term-board');
const opinionsDialog = byId('opinions-dialog');
const termsById = new Map();
const statusText = { planned: 'In plan', missing: 'Unscheduled', late: 'Needs an earlier term', failed: 'Failed' };
const catalog = createCourseCatalog(archive, psychologyCourses.courses, courseRecords);
for (const course of profile?.courses ?? []) {
  catalog.set(course.code, { ...course, ...catalog.get(course.code) });
}
const transcriptNames = new Map();
for (const { courses } of setup?.records ?? []) {
  for (const { code, name } of courses) {
    if (!name) continue;
    if (!catalog.has(code)) catalog.set(code, { code, name });
    if (!transcriptNames.has(code)) transcriptNames.set(code, new Set());
    transcriptNames.get(code).add(name);
  }
}
let savedFavorites;
try {
  savedFavorites = JSON.parse(localStorage.getItem(favoritesKey));
} catch {
  savedFavorites = null;
}
for (const course of Array.isArray(saved?.courses) ? saved.courses : []) {
  if (typeof course?.code === 'string' && typeof course.name === 'string' && !catalog.has(course.code)) {
    catalog.set(course.code, { code: course.code, name: course.name });
  }
}
const favorites = new Set(personal || setup ? [] : ['CS 448']);
const startingFavorites = savedFavorites ?? profile?.favorites;
if (Array.isArray(startingFavorites)) {
  favorites.clear();
  for (const course of startingFavorites) {
    if (typeof course?.code !== 'string' || !/^[A-Z]+ \d{1,4}[A-Z]*$/.test(course.code)) continue;
    favorites.add(course.code);
    if (typeof course.name === 'string' && !catalog.has(course.code)) catalog.set(course.code, course);
  }
}
const solverGroups = Object.fromEntries([...catalog].filter(([, course]) => Array.isArray(course.groups))
  .map(([code, course]) => [code, course.groups]));
function readPrerequisiteOverrides(raw) {
  const entries = [];
  for (const [code, savedKeys] of Object.entries(raw ?? {})) {
    if (!Array.isArray(savedKeys)) continue;
    const change = prerequisiteChanges[formerCodes[code] ?? code];
    const knownGroups = [...(solverGroups[code] ?? []), ...(change?.priorGroups ?? [])];
    const keys = savedKeys.filter((key) => knownGroups.some((group) => prerequisiteKey(group) === key));
    if (keys.length) entries.push([code, [...new Set(keys)]]);
  }
  return Object.fromEntries(entries);
}
let prerequisiteOverrides = readPrerequisiteOverrides(saved?.prerequisiteOverrides);
const flowCode = (code) => code.toLowerCase().replace(/\s/g, '');
const searchRows = [...catalog.values()].map((course) => {
  const { code, name, aliases = [], record } = course;
  const current = formerCodes[code] ?? code;
  return {
    course, keys: [code, current, ...aliases].map(flowCode),
    text: [code, current, name, record?.name, ...aliases, ...(transcriptNames.get(code) ?? [])].join(' ').toLowerCase(),
  };
});

let yearRange = readYearRange(saved?.yearRange);
function includeCalendarYears(ids) {
  const years = ids.map(termYear).filter((year) => year !== undefined);
  yearRange = {
    start: Math.min(yearRange.start, ...years),
    end: Math.max(yearRange.end, ...years),
  };
}
includeCalendarYears([...Object.keys({ ...profile?.plan, ...saved?.plan, ...saved?.targets, ...setup?.levels }), setup?.profile?.startTerm]);
registerTerms(yearRange);
let plan = saved?.plan ? readPlan(readImportedPlan(saved, setup), timeline()) : startingPlan();
let termLocks = saved?.termLocks ?? {};
let lockCutoff;
let displayPlan = plan;
const locked = (id) => isTermLocked(id, termLocks, lockCutoff);
const lockedTermIds = () => timeline().filter(({ id }) => locked(id)).map(({ id }) => id);
updateLockCutoff();
let targets = plannerTargets(saved?.targets ?? profile?.targets, !saved?.yearRange);
let { titles: termTitles, notes: termNotes } = readTermDetails(saved?.termDetails, timeline());
const savedDisabled = new Set(Array.isArray(saved?.disabledRules) ? saved.disabledRules : []);
let disabledRules = new Set(requirements.rules.filter(({ id, replaces }) =>
  savedDisabled.has(id) || savedDisabled.has(replaces),
).map(({ id }) => id));
let preferences = readOpinions(saved?.preferences);
let requestPrerequisites = new Set(saved?.requestPrerequisites ?? []);
let autoSeed = Number.isSafeInteger(saved?.autoSeed) ? saved.autoSeed : 0;
const historyEntries = Array.isArray(saved?.history) ? saved.history : [];
let historyPoint = Number.isInteger(saved?.historyPoint) ? saved.historyPoint : -1;
let autoResult;
let hideZero = saved?.hideZero !== false;
let autoSolving = false;
let autoError = false;
let exportingPdf = false;
let opinionLimit = view.opinionLimit ?? 10;
const autoRunner = createAutoRunner(requirements, archive);
let termEdit;
let attempts = indexPlan(plan);
let attemptTopics = { ...saved?.attemptTopics };
let outcomes = readOutcomes(saved?.outcomes ?? profile?.outcomes, attempts);
let primaryAttempts = representativeAttempts(attempts, outcomes);
let scheduled = new Map([...primaryAttempts].map(([code, attempt]) => [code, attempts.get(attempt)]));
let scheduledCredits;
const applyProfileUpdate = saved && profile?.revision && saved.profileRevision !== profile.revision;
if (applyProfileUpdate) {
  for (const [termId, codes] of Object.entries(profile.additions ?? {})) {
    for (const code of codes) if (!scheduled.has(code)) plan = placeCourse(plan, code, termId);
  }
}
let equivalentPlacements = new Map();
let counted;
let prerequisites;
let warningList = [];
let degreeReport;
let refreshDegreeReport;
let degreeReportOpener = degreeButton;
let listedDegreeRules;
let prerequisiteDependents;
const leadsToPageSize = 6;
let leadsToLimit = leadsToPageSize;
let selectedCode;
let selectedAttempt;
let graphView;
let dialogTrigger;
let graphCleanup = () => {};
let resultLimit = view.resultLimit ?? pageSize;
let drag;
let suppressClick;
let hoveredCourse;
let locatedCourse;
let outcomeCode;

function getCourse(attempt, term = courseCode(attempt) === attempt ? scheduled.get(attempt) : attempts.get(attempt)) {
  const code = courseCode(attempt);
  const course = catalog.get(code) ?? { code, name: code };
  const groups = prerequisiteGroupsAt(formerCodes[code] ?? code, term, course.groups);
  return groups === course.groups ? course : { ...course, groups };
}
const actualCode = (code) => scheduled.has(code) ? code
  : equivalentPlacements.get(formerCodes[code] ?? code) ?? (scheduled.has(formerCodes[code]) ? formerCodes[code] : code);
const creditCode = (code) => courseCredit(archive, code, equivalents);
const attemptFor = (code) => courseCode(code) !== code ? (attempts.has(code) ? code : undefined) : primaryAttempts.get(actualCode(code));
const outcomeFor = (code) => outcomes[attemptFor(code)];
const attemptName = (attempt) => attemptTopics[attempt] ?? getCourse(attempt).name;
const attemptsFor = (code) => [...attempts.keys()].filter((attempt) => courseCode(attempt) === code);
function withEquivalents(placements) {
  const result = new Map(placements);
  for (const [actual, required] of Object.entries(equivalents)) {
    const term = placements.get(actual);
    if (term && (!result.has(required) || termOrder(term) < termOrder(result.get(required)))) result.set(required, term);
  }
  for (const [former, current] of Object.entries(formerCodes)) {
    const term = result.get(current);
    if (term && (!result.has(former) || termOrder(term) < termOrder(result.get(former)))) result.set(former, term);
  }
  return result;
}
const request = async (path) => {
  const response = await fetch(new URL(path, import.meta.url), {
    credentials: 'omit',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error('UW Flow is unavailable');
  return response.json();
};
const announce = (message) => { byId('announcement').textContent = message; };

function registerTerms(range) {
  const added = createTerms(range, { ...setup, curriculum }).filter(({ id }) => !termsById.has(id));
  for (const term of added) termsById.set(term.id, { ...term, ...profile?.terms?.[term.id] });
  return added;
}

function timeline() {
  return [...termsById.values()].sort((a, b) => termOrder(a.id) - termOrder(b.id));
}

function startingPlan() {
  const terms = timeline();
  if (!profile) return initialPlan(terms);
  const imported = Object.fromEntries(terms.map(({ id }) => [id, profile.plan[id] ?? []]));
  return readPlan(imported, terms);
}

function plannerTargets(raw, resetOpenTerms) {
  const current = timeline();
  const values = readTermTargets(raw, current);
  if (resetOpenTerms) {
    for (const term of current) if (!term.level) values[term.id] = 0;
  }
  return values;
}

function placementOptions(label, required, code) {
  const options = termOptions(timeline(), label, required);
  if (code && isAcademicCourse(code)) {
    for (const option of options.slice(1)) option.text += ` · ${courseOffering(code, option.value).label}`;
  }
  return options;
}

function solveInputs() {
  return { plan, targets, outcomes, yearRange, termDetails: { titles: termTitles, notes: termNotes },
    disabledRules: [...disabledRules], minor, engineeringOption, attemptTopics, autoSeed, preferences, requestPrerequisites: [...requestPrerequisites], termLocks, equivalents,
    catalogRevision: catalogDate, offeringRevision, automatic: true, planningRevision, degreePlan: curriculum,
    ...(Object.keys(prerequisiteOverrides).length ? { prerequisiteOverrides } : {}) };
}

function calendarSnapshot() {
  const courses = [...new Set([...indexPlan(planWithLockedSuggestions(plan, termLocks)).keys()].map(courseCode))]
    .filter((code) => getCourse(code).name !== sampleCatalog.get(code)?.name)
    .map((code) => ({ code, name: getCourse(code).name }));
  return { ...solveInputs(), setup, minor, courses, hideZero, history: historyEntries,
    historyPoint, profileRevision: profile?.revision };
}

function savePlan() {
  try {
    calendars.save(calendarSnapshot());
    byId('storage-error').hidden = true;
    return true;
  } catch {
    storageError();
    return false;
  }
}

function storageError() {
  const error = byId('storage-error');
  error.textContent = 'Your browser could not save this calendar. Your edits are still open on this page.';
  error.hidden = false;
  if (byId('onboarding').open) byId('setup-error').textContent = error.textContent;
}

function makeDraggable(card, code, { attempt, repeat = false } = {}) {
  card.dataset.course = code;
  card.addEventListener('pointerdown', (event) => {
    const outcome = attempt ? outcomes[attempt] : outcomeFor(code);
    const again = repeat || outcome === 'failed' || (event.altKey && Boolean(attemptFor(code)));
    if (event.button !== 0 || !event.isPrimary || (!again && isPinned(outcome)) ||
      (event.target.closest('.schedule-again') && !repeat) ||
      event.target.closest('.catalog-add, .warning-trigger, .offering-badge, .favorite-star, .course-outcome-menu, .term-pin, .course-preference, .course-preference-menu, .request-remove, .prerequisite-action')) return;
    suppressClick = null;
    const { pointerId, clientX, clientY } = event;
    const source = card.closest('.term-card, #requests-section');
    drag = { pointerId, code, card, source, attempt, again, startX: clientX, startY: clientY, x: clientX, y: clientY };
  });
  card.addEventListener('click', (event) => {
    if (suppressClick === card && event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = null;
    }
  }, true);
}

function updateDropTarget(active) {
  const hit = document.elementFromPoint(active.x, active.y);
  const cell = hit?.closest(active.again ? '.term-card' : '.term-card, #requests-section')
    ?? (!active.again && active.source?.matches('.term-card') && hit && !hit.closest('dialog') ? hit.closest('.sidebar') ?? board.parentElement : null);
  if (active.target === cell) return;
  active.target?.classList.remove('drop-active');
  active.target = cell;
  active.target?.classList.add('drop-active');
}

function scrollDuringDrag(active) {
  if (drag !== active) return;
  const vertical = active.y < 52 ? -8 : active.y > window.innerHeight - 52 ? 8 : 0;
  if (vertical) window.scrollBy(0, vertical);

  const viewport = board.parentElement;
  const { left, right, top, bottom } = viewport.getBoundingClientRect();
  if (active.y > top && active.y < bottom && active.x > left && active.x < right) {
    const horizontal = active.x < left + 34 ? -7 : active.x > right - 34 ? 7 : 0;
    if (horizontal) viewport.scrollLeft += horizontal;
  }
  updateDropTarget(active);
  active.frame = requestAnimationFrame(() => scrollDuringDrag(active));
}

window.addEventListener('pointermove', (event) => {
  if (!drag || drag.pointerId !== event.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.ghost) {
    const distance = Math.hypot(drag.x - drag.startX, drag.y - drag.startY);
    if (distance < 6) return;
    drag.ghost = element('div', 'drag-preview', drag.again ? `Schedule again · ${drag.code}` : attemptLabel(drag.attempt ?? drag.code));
    drag.ghost.setAttribute('aria-hidden', 'true');
    if (drag.card.isConnected) drag.card.setPointerCapture(event.pointerId);
    drag.card.classList.add('dragging');
    document.body.append(drag.ghost);
    hoveredCourse = undefined;
    updateScheduleHighlight();
    drag.width = drag.ghost.offsetWidth;
    drag.height = drag.ghost.offsetHeight;
    scrollDuringDrag(drag);
  }
  event.preventDefault();
  const x = Math.min(drag.x + 12, window.innerWidth - drag.width - 4);
  const y = Math.min(drag.y + 12, window.innerHeight - drag.height - 4);
  drag.ghost.style.transform = `translate(${x}px, ${y}px)`;
}, { passive: false });

function finishDrag(event) {
  if (!drag || (event && drag.pointerId !== event.pointerId)) return;
  const active = drag;
  drag = null;
  if (!active.ghost) return;
  cancelAnimationFrame(active.frame);
  active.ghost.remove();
  active.card.classList.remove('dragging');
  suppressClick = active.card;
  if (event?.type === 'pointerup') {
    active.x = event.clientX;
    active.y = event.clientY;
    updateDropTarget(active);
  }
  active.target?.classList.remove('drop-active');
  if (event?.type === 'pointerup' && active.target) {
    const { source } = active;
    if (active.target.id === 'requests-section') {
      if (source !== active.target) moveToRequests(active.attempt ?? active.code, Boolean(source), Boolean(active.attempt));
    } else if (!active.target.matches('.term-card')) {
      removeFromPlan(active.attempt ?? active.code, Boolean(active.attempt));
    } else {
      addOrMove(active.attempt ?? active.code, active.target.dataset.term, { again: active.again, exact: Boolean(active.attempt) });
    }
  }
  updateScheduleHighlight();
}

window.addEventListener('pointerup', finishDrag);
window.addEventListener('pointercancel', finishDrag);
window.addEventListener('blur', () => finishDrag());

function makeButton(className, label, content) {
  const node = element('button', className, content);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  return node;
}

function updateFavoriteStar(star, code) {
  const favorite = favorites.has(code);
  star.setAttribute('aria-pressed', String(favorite));
  star.textContent = favorite ? '★' : '☆';
  star.title = favorite ? `Remove ${code} from favorites` : `Add ${code} to favorites`;
}

function favoriteStar(code) {
  const star = makeButton('favorite-star', `Favorite ${code}`);
  star.dataset.favoriteCode = code;
  updateFavoriteStar(star, code);
  star.addEventListener('click', () => {
    const position = [...favorites].indexOf(code);
    if (position >= 0) favorites.delete(code);
    else favorites.add(code);
    try {
      const courses = [...favorites].map((code) => ({ code, name: getCourse(code).name }));
      localStorage.setItem(favoritesKey, JSON.stringify(courses));
    } catch {
      storageError();
    }
    const restoreFocus = favoritesList.contains(star) && star === document.activeElement;
    renderFavorites();
    const copies = document.querySelectorAll(`[data-favorite-code="${CSS.escape(code)}"]`);
    copies.forEach((copy) => updateFavoriteStar(copy, code));
    if (restoreFocus) {
      const stars = favoritesList.querySelectorAll('.favorite-star');
      (stars[Math.min(position, stars.length - 1)] ?? byId('favorites-title')).focus({ preventScroll: true });
    }
    announce(position < 0 ? `${code} added to favorites.` : `${code} removed from favorites.`);
  });
  return star;
}

function withPreference(control, code) {
  const row = element('span', 'course-with-star');
  row.append(control);
  const preference = coursePreferenceButton(code);
  if (preference) row.append(preference);
  return row;
}

function withFavorite(control, code) {
  const row = withPreference(control, code);
  control.after(favoriteStar(code));
  return row;
}

const makePreferenceButton = createPreferenceButtons((code) => preferences[code], setOpinion);
const coursePreferenceButton = (code) => isAcademicCourse(code) ? makePreferenceButton(actualCode(code)) : undefined;

function setOpinion(code, value) {
  if (value === 'neutral') delete preferences[code];
  else preferences[code] = value;
  for (const button of document.querySelectorAll(`[data-opinion-code="${CSS.escape(code)}"]`)) {
    button.setAttribute('aria-pressed', String(button.dataset.opinion === value));
  }
  for (const button of document.querySelectorAll(`.course-preference[data-course="${CSS.escape(code)}"]`)) updatePreferenceButton(button, value);
  saveEdit();
  if (opinionsDialog.open && !dialog.open) showOpinionList();
}

function renderRequests() {
  if (drag?.source?.id === 'requests-section') return;
  const codes = Object.keys(preferences).filter((code) => preferences[code] === 'required');
  byId('request-count').textContent = codes.length;
  byId('request-go').disabled = !codes.length;
  const pending = automaticPlanning ? (autoSolving ? 'Finding a term…' : 'Waiting for a complete plan') : 'Queued for Go';
  const manual = courseSchedule(indexPlan(plan));
  const added = [...requestPrerequisites].filter((code) => !codes.includes(code) && manual.has(code));
  const items = [...codes, ...added].map((code) => {
    const prerequisite = added.includes(code);
    const term = termsById.get(scheduled.get(actualCode(code)));
    const failure = autoError ? null : autoResult?.unscheduled[code];
    const item = element('div', `request-item${prerequisite ? ' added-prerequisite' : failure ? ' unplaced' : ''}`);
    makeDraggable(item, code);
    const grip = element('span', 'drag-handle');
    grip.setAttribute('aria-hidden', 'true');
    const open = makeButton('request-course', `View ${code} course details`, code);
    open.addEventListener('click', () => showCourse(code, open, true));
    const remove = makeButton('icon-button request-remove', `Remove ${code} from Schedule for Me`, '×');
    remove.addEventListener('click', () => setOpinion(code, 'neutral'));
    item.append(grip, withPreference(open, code));
    if (!prerequisite) item.append(remove);
    const outcome = outcomeFor(code);
    const status = element('span', 'request-status');
    if (outcome) status.append(courseOutcomeBadge(outcome), ' ');
    status.append(prerequisite ? 'Added prerequisite · ' + term?.label : failure ?? term?.label ?? pending);
    item.append(status);
    return item;
  });
  byId('request-list').replaceChildren(...(items.length ? items : [element('p', 'quiet-message', 'Drop a must-take course here to let the solver choose its term.')]));
}

byId('request-go').onclick = () => {
  const feedback = byId('request-feedback');
  refreshLockDate();
  const result = scheduleRequested({ ...solverData(), requirements, archive });
  if (result.missing.length) {
    feedback.textContent = `Could not fit ${result.missing.join(', ')} with its known prerequisites. Check available terms and course targets.`;
    return;
  }
  for (const [code, id] of result.placements) {
    plan = placeCourse(plan, code, id);
    if (preferences[courseCode(code)] !== 'required') requestPrerequisites.add(courseCode(code));
  }
  const count = result.placements.length;
  if (count) saveEdit();
  feedback.textContent = count ? `Added ${count} course ${count === 1 ? 'placement' : 'placements'}.`
    : 'The requested courses and their known prerequisites are already scheduled.';
  if (result.placements.some(([code, term]) => offeringStatus(courseCode(code), term) === 'unknown')) {
    feedback.append(element('span', 'offering-advice', ' Confirm offerings for courses with missing timetable data.'));
  }
  if (result.placements.some(([code]) => getCourse(code).manualReview !== false)) {
    feedback.append(' Review additional calendar conditions in the course details.');
  }
};

function moveToRequests(value, fromTerm, exact = false) {
  const code = actualCode(courseCode(value));
  const attempt = exact ? value : attemptFor(code);
  if (!isAcademicCourse(code)) {
    announce(`${code} is outside academic course planning.`);
    return;
  }
  if (fromTerm && (outcomes[attempt] || attemptsFor(code).length > 1)) {
    announce(`${code} can’t be moved to Schedule for Me. Keep its recorded placement or mark it as planned first.`);
    return;
  }
  if (fromTerm) {
    releaseSuggestion(attempt);
    plan = removeCourse(plan, attempt, outcomes);
    delete attemptTopics[attempt];
  }
  setOpinion(code, 'required');
  announce(`${code} moved to Schedule for Me.`);
}

function courseOffering(value, term, exact = false) {
  const code = actualCode(courseCode(value));
  const attempt = exact ? value : attemptFor(value);
  if (outcomes[attempt] && attempts.get(attempt) === term) {
    return { tone: 'recorded', label: 'Recorded placement', detail: `Your plan records this course in ${termLabel(term)}.` };
  }
  return offeringEvidence(code, term);
}

function offeringBadge({ tone, label, detail }, badge = element('span')) {
  const alert = tone !== 'listed' && tone !== 'recorded';
  badge.classList.add('offering-badge');
  badge.classList.toggle('offering-alert', alert);
  badge.dataset.offering = tone;
  badge.title = detail;
  const icon = element('span', 'offering-icon', alert ? '⚠\uFE0E' : '✓');
  icon.setAttribute('aria-hidden', 'true');
  badge.append(icon, element('span', '', label));
  return badge;
}

function showOfferingDetails(code, opener, exact = false) {
  showCourse(code, opener, false, undefined, exact);
  const heading = byId('detail-offerings-title');
  heading.scrollIntoView({ block: 'start', inline: 'nearest' });
  heading.focus({ preventScroll: true });
}

function renderSolverOfferings() {
  const requested = Object.keys(preferences).filter((code) => preferences[code] === 'required' && hasOfferingData(code));
  const tracked = [...attempts.keys(), ...requested.filter((code) => !scheduled.has(actualCode(code)))].filter(isAcademicCourse).sort();
  byId('solver-offerings-title').textContent = tracked.length ? `Course offerings (${tracked.length})` : 'Course offerings';
  const rows = tracked.map((attempt) => {
    const code = courseCode(attempt);
    const data = offerings.get(code);
    const term = attempts.get(attempt);
    const row = element('li');
    const open = makeButton('offering-course', `View offering history for ${attemptLabel(attempt)}`, attemptLabel(attempt));
    open.onclick = () => showOfferingDetails(attempt, open, Boolean(term));
    row.append(withPreference(open, code));
    if (term) {
      const evidence = courseOffering(attempt, term, true);
      row.append(offeringBadge(evidence), element('span', '', evidence.detail));
    } else {
      const summary = Object.hasOwn(offeringProjections.courses, code) ? 'Waterloo OfCourse projections available'
        : data ? `Last recorded in ${termLabel(data.history.at(-1))}` : 'Waterloo Psychology timetable snapshot';
      row.append(element('span', '', summary));
    }
    return row;
  });
  if (!rows.length) rows.push(element('li', '', 'No offering data for the current plan.'));
  byId('solver-offerings-list').replaceChildren(...rows);
}

function renderAutoStatus() {
  byId('auto-progress').setAttribute('aria-hidden', String(!autoSolving));
  byId('solver-seed').value = autoSeed;
  byId('prev-seed').disabled = autoSeed <= 0;
  byId('next-seed').disabled = autoSeed >= 2147483647;
  byId('auto-status').textContent = autoSolving ? 'Solving your plan…' : autoError ? 'Solve failed. Try another seed.'
    : autoResult?.fits ? (autoResult.total ? `Plan ready · ${autoResult.met} of ${autoResult.total} rules met` : 'Plan ready')
      : autoResult ? 'Plan incomplete' : 'Ready to solve';
  const issues = byId('auto-issues');
  issues.inert = autoSolving;
  if (autoSolving) return;
  const list = element('ul');
  if (!autoError && autoResult && !autoResult.fits) {
    for (const [code, reason] of Object.entries(autoResult.unscheduled)) list.append(element('li', '', `${code} · ${reason}`));
    for (const issue of autoResult.issues) list.append(element('li', '', issue));
    if (autoResult.unmet.length) {
      list.append(element('li', '', 'Unmet requirements · ' + autoResult.unmet.join(', ')));
    }
    for (const changes of autoResult.alternatives) {
      const settings = Object.entries(changes).map(([id, count]) => `${termLabel(id)} to ${count}`);
      const advice = element('li', 'target-advice', `To fit a complete plan, change the course targets for ${settings.join(' and ')}.`);
      const apply = makeButton('button subtle', null, 'Apply targets and replan');
      apply.onclick = () => {
        degreeButton.focus({ preventScroll: true });
        if (refreshLockDate()) {
          scheduleAuto();
          return;
        }
        targets = { ...targets, ...changes };
        saveEdit();
      };
      advice.append(' ', apply);
      list.append(advice);
    }
  }
  if (!autoError && autoResult?.fits) {
    const planned = [...indexPlan(planWithLockedSuggestions(plan, termLocks)), ...autoResult.suggestions]
      .filter(([code]) => !outcomes[code]);
    if (planned.some(([code]) => getCourse(code).manualReview !== false)) {
      list.append(element('li', '', 'Review additional calendar conditions in the course details.'));
    }
    if (planned.some(([code, term]) => offeringStatus(courseCode(code), term) === 'unknown')) {
      list.append(element('li', 'offering-advice', 'Confirm terms with missing offering data in the Waterloo timetable.'));
    }
  }
  renderHistory(byId('solve-history'), historyEntries, historyPoint, restoreHistory);
  renderSolverOfferings();
  issues.dataset.state = autoResult?.fits ? 'review' : 'error';
  issues.replaceChildren(...(list.childElementCount ? [list] : []));
  updatePlanningNotesFocus();
}

function updatePlanningNotesFocus() {
  const issues = byId('auto-issues');
  issues.tabIndex = issues.querySelector(offeringWarnings ? 'li' : 'li:not(.offering-advice)') ? 0 : -1;
}

function holdSuggestion(code, id) {
  const lock = termLocks[id] ??= {};
  const suggestions = lock.suggestions ??= [];
  if (!suggestions.includes(code)) suggestions.push(code);
}

function releaseSuggestion(code) {
  const id = attempts.get(code);
  const held = termLocks[id]?.suggestions;
  if (!held?.includes(code)) return false;
  termLocks[id].suggestions = held.filter((other) => other !== code);
  return true;
}

function toggleTermLock(id) {
  const closing = !locked(id);
  termLocks[id] = { locked: closing };
  if (closing) {
    for (const code of displayPlan[id]) if (!plan[id].includes(code)) holdSuggestion(code, id);
  }
  saveEdit();
  announce(`${termLabel(id)} ${closing ? 'locked' : 'unlocked'} for the solver.`);
}

function updateLockCutoff() {
  const previous = lockCutoff;
  lockCutoff = solverLockCutoff(setup ?? (profile && { imported: true }));
  for (const [id, lock] of Object.entries(termLocks)) {
    if (lock.locked === undefined && !locked(id)) delete termLocks[id];
  }
  return previous !== lockCutoff;
}

function refreshLockDate() {
  if (!updateLockCutoff()) return false;
  for (const [code, id] of autoResult?.suggestions ?? []) {
    if (locked(id) && displayPlan[id]?.includes(code) && !plan[id].includes(code)) holdSuggestion(code, id);
  }
  return true;
}

function saveEdit() {
  savePlan();
  byId('request-feedback').textContent = '';
  if (automaticPlanning) scheduleAuto();
  else renderPlan();
}

function solverData() {
  const terms = timeline();
  return {
    plan: planWithLockedSuggestions(plan, termLocks), timeline: terms, lockedTerms: lockedTermIds(),
    activeTerms: terms.map(({ id }) => id),
    targets, notes: Object.fromEntries(Object.entries(termNotes).map(([id, notes]) => [id, notes.length])),
    outcomes, preferences, disabled: [...disabledRules], equivalents, seed: autoSeed,
    groups: solverGroups, formerCodes, prerequisiteOverrides,
  };
}

function scheduleAuto() {
  refreshLockDate();
  autoSolving = true;
  autoError = false;
  renderPlan();
  byId('auto-progress').value = 0;
  renderAutoStatus();
  autoRunner.run(solverData(), (progress) => { byId('auto-progress').value = progress; }, (result) => {
    if (refreshLockDate()) {
      scheduleAuto();
      return;
    }
    autoResult = result;
    historyPoint = recordSolve(historyEntries, historyPoint, solveInputs(), result);
    autoSolving = false;
    savePlan();
    renderPlan();
    renderAutoStatus();
    if (dialog.open) updateDetails();
  }, () => {
    autoSolving = false;
    autoError = true;
    renderPlan();
    renderAutoStatus();
  });
}

function showOpinionList() {
  const activePreference = document.activeElement.closest('.course-preference')?.dataset.course;
  const category = byId('opinion-category').value;
  const suggested = autoResult?.suggestions.map(([attempt]) => courseCode(attempt)) ?? [];
  const rule = requirements.rules.find(({ id }) => id === category);
  const eligible = rule && requirements.lists[rule.list]?.flat();
  const pool = category === 'all' ? Object.keys(preferences)
    : eligible ? [...suggested.filter((code) => eligible.includes(code)), ...eligible]
      : [...suggested, ...Object.keys(preferences), ...catalog.keys()];
  const codes = [...new Set(pool)].filter(isAcademicCourse).sort(byRatings);
  const fresh = codes.filter((code) => !preferences[code]);
  const rated = codes.filter((code) => preferences[code]);
  const shown = [...fresh.slice(0, opinionLimit), ...rated];
  renderOpinions(byId('opinion-list'), { codes: shown, getCourse, outcomeFor, openCourse: showCourse, coursePreferenceButton });
  if (activePreference) byId('opinion-list').querySelector(
    `.course-preference[data-course="${CSS.escape(activePreference)}"]`,
  )?.focus({ preventScroll: true });
  if (!shown.length) byId('opinion-list').append(element('p', 'quiet-message', 'No opinions recorded yet.'));
  byId('more-opinions').hidden = fresh.length <= opinionLimit;
}

function findPlacement(code, exact = false) {
  const attempt = exact ? code : attemptFor(code) ?? primaryAttempts.get(scheduledCredits.get(creditCode(code)));
  const term = termsById.get(attempts.get(attempt));
  return term ? { code: courseCode(attempt), attempt, term, outcome: outcomes[attempt] } : undefined;
}

function locateCourse(code, exact = false) {
  const placement = findPlacement(code, exact);
  if (!placement) return;
  if (hideZero && !board.querySelector(`[data-term="${placement.term.id}"]`)) {
    hideZero = false;
    byId('hide-zero').checked = false;
    renderBoard();
    savePlan();
  }
  const card = board.querySelector(`[data-attempt="${CSS.escape(placement.attempt)}"]`);
  if (!card) return;
  dialogTrigger = null;
  for (const modal of [dialog, outcomeDialog, degreeDialog]) if (modal.open) modal.close();
  locatedCourse = placement.attempt;
  hoveredCourse = undefined;
  updateScheduleHighlight();
  card.scrollIntoView({ block: 'center', inline: 'center' });
  card.querySelector('.term-course-open').focus({ preventScroll: true });
  announce(`${placement.code} is in ${placement.term.label}.`);
}

function updateContributions(container, attempt, includePrerequisiteLinks = false) {
  const code = courseCode(attempt);
  if (!listedDegreeRules) {
    listedDegreeRules = new Map();
    for (const rule of requirements.rules) {
      for (const { options } of degreeCourseSets(requirements, archive, rule)) {
        for (const option of options) {
          for (const entry of option) {
            const credit = creditCode(entry);
            if (!listedDegreeRules.has(credit)) listedDegreeRules.set(credit, new Set());
            listedDegreeRules.get(credit).add(rule.id);
          }
        }
      }
    }
  }
  const listed = listedDegreeRules.get(creditCode(code));
  const rules = [];
  for (const { id, title, matched, additional, disabled } of degreeReport.rules) {
    if (disabled) continue;
    if (matched.includes(attempt)) rules.push({ id, title, status: 'Counted' });
    else if (additional.includes(attempt)) rules.push({ id, title, status: 'Additional eligible' });
    else if (listed?.has(id)) rules.push({ id, title, status: 'On course list' });
  }
  const usedBy = [];
  const listedFor = [];
  if (includePrerequisiteLinks) {
    for (const [dependent, term] of scheduled) {
      if (dependent === code) continue;
      const groups = requiredPrerequisiteGroups(dependent, getCourse(dependent).groups, prerequisiteOverrides);
      const options = groups.flatMap((group) => group.options).filter((option) => actualCode(option) === code);
      if (!options.length) continue;
      const matches = options.some((option) => courseStatus(option, term, prerequisites) === 'planned');
      (matches ? usedBy : listedFor).push(dependent);
    }
  }
  renderCourseContributions(container, rules, { usedBy, listedFor }, degreeActions);
}

function renderLeadsTo(code, focusIndex) {
  prerequisiteDependents ??= indexCourseDependents(catalog, equivalents);
  const candidates = prerequisiteDependents.get(equivalents[code] ?? code) ?? [];
  const priority = { required: 0, option: 1, reference: 2 };
  const labels = { required: 'Required prerequisite', option: 'Prerequisite option', reference: 'Prerequisite reference · Check calendar' };
  const dependents = candidates.flatMap(({ code: dependent, role, priorRole, effectiveTerm }) => {
    const term = scheduled.get(actualCode(dependent));
    const relationship = effectiveTerm && termOrder(term) < termOrder(effectiveTerm) ? priorRole : role;
    return relationship ? [{ code: dependent, term, relationship }] : [];
  }).sort((a, b) => Number(Boolean(b.term)) - Number(Boolean(a.term))
    || priority[a.relationship] - priority[b.relationship] || a.code.localeCompare(b.code));

  const list = byId('detail-leads-to-list');
  const focusedCode = document.activeElement.dataset.leadsToCourse;
  list.replaceChildren(...dependents.slice(0, leadsToLimit).map(({ code: dependent, term, relationship }) => {
    const row = element('li', 'contribution-rule');
    const open = makeButton('degree-course-link', `View ${dependent} course details`, dependent);
    open.dataset.leadsToCourse = dependent;
    open.onclick = () => {
      showCourse(dependent, dialogTrigger);
      dialog.querySelector('.detail-body').scrollTop = 0;
      byId('detail-title').focus({ preventScroll: true });
    };
    const heading = element('div', 'degree-course-choice');
    heading.append(withFavorite(open, dependent), element('span', 'degree-choice-name', getCourse(dependent).name));
    const outcome = outcomeFor(dependent);
    if (outcome) heading.append(courseOutcomeBadge(outcome));
    const caption = [labels[relationship], term && termLabel(term)].filter(Boolean).join(' · ');
    row.append(heading, element('span', 'quiet-message', caption));
    return row;
  }));
  byId('detail-leads-to-empty').hidden = dependents.length > 0;
  const more = byId('detail-leads-to-more');
  const remaining = Math.max(0, dependents.length - leadsToLimit);
  more.hidden = !remaining;
  more.textContent = `Show ${Math.min(leadsToPageSize, remaining)} more`;
  more.onclick = () => {
    leadsToLimit += leadsToPageSize;
    renderLeadsTo(code, leadsToLimit - leadsToPageSize);
  };
  if (focusIndex !== undefined) list.children[focusIndex]?.querySelector('[data-leads-to-course]')?.focus();
  else if (focusedCode) list.querySelector(`[data-leads-to-course="${CSS.escape(focusedCode)}"]`)?.focus({ preventScroll: true });
}

function showCourse(value, trigger, focusPlacement = false, savedGraph, exact = false) {
  const placement = findPlacement(value, exact);
  const code = placement?.code ?? actualCode(courseCode(value));
  if (selectedCode !== code) leadsToLimit = leadsToPageSize;
  selectedCode = code;
  selectedAttempt = placement?.attempt;
  graphView = savedGraph ?? { course: code, slot: null };
  dialogTrigger = trigger;
  const currentTerm = placement?.term.id;
  byId('detail-favorite').replaceChildren(favoriteStar(code));
  const preference = coursePreferenceButton(code);
  byId('detail-preference').replaceChildren(...(preference ? [preference] : []));
  byId('course-opinion').replaceChildren(opinionPicker(code, preferences[code], setOpinion));
  const select = byId('target-term');
  select.replaceChildren(...placementOptions('Choose a term', true));
  select.value = currentTerm ?? '';
  byId('flow-link').href = `https://uwflow.com/course/${flowCode(formerCodes[code] ?? code)}`;
  if (!dialog.open) dialog.showModal();
  setHoveredCourse(undefined);
  updateDetails(focusPlacement ? code : undefined);
}

function renderCourseOfferings(code, term) {
  const status = byId('detail-offering-status');
  status.hidden = !term || !isAcademicCourse(code);
  if (!status.hidden) {
    const evidence = selectedAttempt ? courseOffering(selectedAttempt, term, true) : courseOffering(code, term);
    status.replaceChildren(offeringBadge(evidence), element('p', '', evidence.detail));
  }
  const data = offerings.get(code);
  const odysseyCells = offeringProjections.courses[code];
  const odyssey = byId('detail-odyssey');
  odyssey.hidden = !odysseyCells;
  if (odysseyCells) {
    const projected = odysseyProjectedTerms(code);
    const pending = offeringProjections.terms.filter((_, index) => odysseyCells[index] === '?');
    const range = `${termLabel(offeringProjections.terms[0])} to ${termLabel(offeringProjections.terms.at(-1))}`;
    const source = element('a', '', 'Waterloo OfCourse ↗');
    source.href = offeringProjections.source;
    source.target = '_blank';
    source.rel = 'noopener';
    const summary = projected.length ? `Projected terms: ${projected.map(termLabel).join(', ')}.` : 'No terms projected.';
    const unfinished = pending.length ? ` Pending: ${pending.map(termLabel).join(', ')}.` : '';
    odyssey.replaceChildren(`Tentative projections (${range}). ${summary}${unfinished} `, source);
  }
  const history = byId('detail-offerings-history');
  if (history.dataset.course !== code) history.open = false;
  history.dataset.course = code;
  history.hidden = !data;
  byId('detail-published').hidden = !data;
  byId('detail-forecast').hidden = Boolean(odysseyCells) && !data && !isPsychologyUndergraduate(code);
  byId('detail-forecast').textContent = data
    ? `Historical seasonal pattern: ${data.expected.join(', ')} · Based on ${data.year} offerings.`
    : 'Offering history is unavailable for this course. Check the Waterloo timetable for your term.';
  if (isPsychologyUndergraduate(code)) {
    const terms = psychologyCourses.schedule[code] ?? [];
    byId('detail-published').hidden = false;
    byId('detail-published').textContent = terms.length ? 'Listed sections: ' + terms.map(termLabel).join(', ') + '.' : 'No listed section in this snapshot.';
    const source = element('a', '', 'Waterloo Schedule of Classes'); source.href = 'https://classes.uwaterloo.ca/under.html'; source.target = '_blank'; source.rel = 'noopener';
    byId('detail-forecast').replaceChildren('Spring 2026 through Spring 2027. Spring 2027 is preliminary. ', source);
    history.hidden = true;
    return;
  }
  if (!data) return;
  const through = termLabel(offeringHistory.publishedThrough);
  byId('detail-published').textContent = data.upcoming.length
    ? `Upcoming listed terms: ${data.upcoming.map(termLabel).join(', ')}.`
    : `No upcoming section is listed through ${through}.`;
  byId('detail-history-label').textContent = `Recorded offerings (${data.history.length}) · Latest: ${termLabel(data.history.at(-1))}`;
  const years = new Map();
  for (const term of data.history) {
    const [season, year] = termLabel(term).split(' ');
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(season);
  }
  byId('detail-history-years').replaceChildren(...[...years].reverse().map(([year, seasons]) =>
    element('li', '', `${year} · ${seasons.join(', ')}`)));
  byId('detail-history-source').href = new URL(flowCode(code) + '/', offeringHistory.archive);
}

function renderPlacementOffering() {
  const term = byId('target-term').value;
  const target = byId('placement-offering');
  target.hidden = !term || !selectedCode || !isAcademicCourse(selectedCode) || term === attempts.get(selectedAttempt);
  if (!target.hidden) target.replaceChildren(offeringBadge(courseOffering(selectedCode, term)));
}

function setPrerequisiteOverride(code, group, enabled) {
  const key = prerequisiteKey(group);
  const next = { ...prerequisiteOverrides };
  const keys = new Set(next[code]);
  if (enabled) keys.add(key);
  else keys.delete(key);
  if (keys.size) next[code] = [...keys];
  else delete next[code];
  prerequisiteOverrides = next;
  saveEdit();
  if (dialog.open) updateDetails();
  announce(enabled ? `Prerequisite override added for ${code}.` : `Prerequisite override removed for ${code}.`);
}

function updateDetails(focusCourse = document.activeElement.dataset.graphTerm) {
  const code = selectedCode;
  if (!dialog.open || !code) return;
  if (!attempts.has(selectedAttempt)) selectedAttempt = attemptFor(code);
  const atTerm = attempts.get(selectedAttempt);
  const course = getCourse(code, atTerm);
  renderCourseOfferings(code, atTerm);
  renderPlacementOffering();
  const outcome = outcomes[selectedAttempt];
  const locked = isPinned(outcome);
  byId('remove-course').hidden = !atTerm || locked;
  byId('locate-detail-course').hidden = !atTerm;
  byId('repeat-detail-course').hidden = !atTerm;
  byId('place-course').textContent = atTerm ? 'Move course' : 'Add course';
  updateContributions(byId('detail-contributions'), selectedAttempt ?? code);
  renderLeadsTo(code);
  const groups = locked ? [] : missingGroups(course, atTerm, prerequisites, prerequisiteOverrides);
  const overrideCount = (course.groups ?? []).filter((group) => isPrerequisiteOverridden(prerequisiteOverrides, code, group)).length;
  const status = byId('detail-status');
  const detailOutcome = byId('detail-outcome');
  detailOutcome.replaceChildren(...(outcome ? [courseOutcomeBadge(outcome)] : []));
  byId('detail-code').textContent = selectedAttempt ? attemptLabel(selectedAttempt) : code;
  byId('detail-title').textContent = attemptTopics[selectedAttempt] ?? course.name;
  const rating = ratingLabel(code, true);
  byId('detail-ratings').textContent = rating;
  byId('detail-ratings').hidden = !rating;
  const description = byId('detail-description');
  description.textContent = course.record?.description ?? '';
  description.hidden = !description.textContent;
  status.classList.toggle('needs-attention', groups.length > 0);
  status.classList.toggle('outcome-passed', outcome === 'passed');
  status.classList.toggle('outcome-failed', outcome === 'failed');
  if (locked) {
    status.textContent = `Locked to ${termsById.get(atTerm).label}`;
  } else if (groups.length) {
    const timing = atTerm ? `Before ${termsById.get(atTerm).label}: ` : '';
    status.textContent = timing + explainMissing(groups, atTerm, prerequisites);
  } else if (overrideCount) {
    status.textContent = `Prerequisites satisfied for planning · ${overrideCount} ${overrideCount === 1 ? 'override' : 'overrides'}`;
  } else if (course.groups?.length) {
    status.textContent = atTerm
      ? 'Every direct prerequisite group has a course in an earlier term.'
      : 'Every direct prerequisite group has a course in your plan.';
  } else if (course.groups) {
    status.textContent = 'This graph has no course prerequisites for this course.';
  } else {
    status.textContent = 'Course prerequisites need a manual check.';
  }

  const { record, calendar } = course;
  const note = byId('detail-requisites');
  note.replaceChildren();
  if (!course.groups && course.references?.length) {
    note.append(element('p', '', 'The graph shows referenced courses. Check the prerequisite text for how they apply.'));
  }
  if (calendar) {
    note.append(element('p', '', calendar.prerequisites || 'The calendar lists no prerequisites.'));
    const link = element('a', '', 'Calendar course record');
    link.href = requirements.sources.program.split('#')[0] + '#/courses/' + calendar.pid;
    link.target = '_blank'; link.rel = 'noopener'; note.append(link);
  }
  if (record) {
    const rows = [
      ['UW Flow prerequisites', record.prereqs || record.prereqCodes?.join(', ')],
      ['Corequisites', record.coreqs || record.coreqCodes?.join(', ')],
      ['Antirequisites', record.antireqs || record.antireqCodes?.join(', ')],
    ].filter(([, value]) => value);
    if (rows.length) {
      const definitions = element('dl');
      for (const [label, value] of rows) definitions.append(element('dt', '', label), element('dd', '', value));
      note.append(definitions);
    } else if (!calendar && record.prereqs === undefined) {
      note.append(element('p', '', 'The UW Flow snapshot has no prerequisite text for this course.'));
    }
  }
  const change = prerequisiteChanges[formerCodes[code] ?? code];
  if (change) {
    const text = change.priorGroups.flatMap(({ options }) => options).join(', ');
    const link = element('a', '', 'Waterloo requisite change ↗');
    link.href = change.source;
    link.target = '_blank'; link.rel = 'noopener';
    const history = element('p', '', `Waterloo removed the ${text} prerequisite starting ${termLabel(change.effectiveTerm)}. `);
    history.append(link);
    note.append(history);
  }
  if (course.manualReview) note.append(element('p', '', 'Confirm any additional conditions in the applicable calendar.'));
  const graph = byId('detail-graph');
  const previous = graph.querySelector('.graph-scroll');
  const graphControl = document.activeElement.dataset.graphControl;
  const scroll = graph.dataset.course === code && previous
    ? { left: previous.scrollLeft, top: previous.scrollTop }
    : null;
  graphCleanup();
  const graphSchedule = withEquivalents(scheduled);
  if (atTerm) graphSchedule.set(code, atTerm);
  graphCleanup = renderGraph(graph, code, (node) => node === code ? course : getCourse(node), graphSchedule, {
    onPlacementChange: changeGraphTerm, view: graphView, favoriteStar, prerequisites,
    outcomeFor: (node) => node === code ? outcome : outcomeFor(node), placementOptions, coursePreferenceButton,
    onPrerequisiteOverride: setPrerequisiteOverride, prerequisiteOverrides,
  });
  graph.dataset.course = code;
  const viewport = graph.querySelector('.graph-scroll');
  byId('placement-form').hidden = Boolean(viewport) || locked;
  if (viewport) viewport.scrollTo(scroll ?? { left: viewport.scrollWidth });
  if (focusCourse) {
    const select = graph.querySelector(`[data-graph-term="${CSS.escape(focusCourse)}"]`);
    if (select && !select.disabled) select.focus();
    else if (!viewport && !locked) byId('target-term').focus();
  } else if (graphControl) {
    (graph.querySelector(`[data-graph-control="${CSS.escape(graphControl)}"]`) ?? graph.querySelector('#graph-slots-title'))
      ?.focus({ preventScroll: true });
  }
}

function addOrMove(value, target, { again = false, exact = false, openEmpty = false, raiseTarget = false, topic = '' } = {}) {
  if (!termsById.has(target)) return;
  const code = actualCode(courseCode(value));
  let attempt = exact ? value : attemptFor(code) ?? code;
  if (again) attempt = nextCourseAttempt(code, attempts.keys());
  const fixed = planWithLockedSuggestions(plan, termLocks);
  const capacity = fixed[target].filter(isAcademicCourse).length + (termNotes[target]?.length ?? 0);
  const minimum = isAcademicCourse(code) ? capacity + Number(!fixed[target].includes(attempt)) : targets[target];
  const canIncrease = minimum <= maxTermTarget && (raiseTarget || ((openEmpty || again) && targets[target] === 0));
  if (minimum > targets[target] && !canIncrease && !fixed[target].includes(attempt)) {
    announce(`${termsById.get(target).label} has no room for another pinned course.`);
    return;
  }
  const next = placeCourse(plan, attempt, target, outcomes);
  if (next === plan) return;
  const moved = attempts.has(attempt);
  releaseSuggestion(attempt);
  if (preferences[code] === 'banned') delete preferences[code];
  plan = next;
  if (canIncrease) targets[target] = Math.max(targets[target], minimum);
  if (topic) attemptTopics[attempt] = topic;
  saveEdit();
  announce(`${attemptLabel(attempt)} ${moved ? 'moved' : 'added'} to ${termsById.get(target).label}.`);
  return attempt;
}

function removeFromPlan(value, exact = false) {
  const code = actualCode(courseCode(value));
  const attempt = exact ? value : attemptFor(code);
  if (!attempt || isPinned(outcomes[attempt])) return;
  const next = removeCourse(plan, attempt, outcomes);
  const released = releaseSuggestion(attempt);
  if (next === plan && !released) {
    if (!attempts.has(attempt)) return;
    autoResult = autoResult && { ...autoResult, suggestions: autoResult.suggestions.filter(([key]) => key !== attempt) };
  }
  plan = next;
  if (attemptsFor(code).length === 1) {
    requestPrerequisites.delete(code);
    if (isAcademicCourse(code)) preferences[code] = 'banned';
  }
  delete outcomes[attempt];
  delete attemptTopics[attempt];
  saveEdit();
  announce(`${attemptLabel(attempt)} removed from the plan.`);
}

function changeGraphTerm(code, target) {
  const request = actualCode(code) === selectedCode && dialogTrigger?.closest('.request-item')?.dataset.course;
  const attempt = code === selectedCode ? selectedAttempt : undefined;
  if (target) addOrMove(attempt ?? (request || code), target, { exact: Boolean(attempt) });
  else removeFromPlan(attempt ?? code, Boolean(attempt));
  updateDetails(code);
}

function warningBadge(attempt, label, reason, cssClass = '') {
  const container = element('div', 'warning-badge');
  const button = makeButton(`warning-trigger ${cssClass}`.trim(), label, '!');
  const tip = element('span', 'warning-tip', reason);
  tip.role = 'tooltip';
  tip.id = `${cssClass || 'prerequisite'}-warning-${flowCode(attempt)}`;
  button.setAttribute('aria-describedby', tip.id);
  button.addEventListener('click', () => showCourse(attempt, button, false, undefined, true));
  container.append(button, tip);
  return container;
}

function showOutcomeMenu(attempt) {
  outcomeCode = attempt;
  const term = termsById.get(attempts.get(attempt));
  if (!term) return;
  byId('outcome-code').textContent = `${attemptLabel(attempt)} · ${term.label}`;
  const choices = Object.entries({ planned: 'Planned', ...outcomeLabels }).map(([outcome, label]) => {
    const button = makeButton('button outcome-option', null, label);
    button.setAttribute('aria-pressed', String((outcomes[attempt] ?? 'planned') === outcome));
    button.addEventListener('click', () => {
      if (outcome !== 'planned' && !isPinned(outcomes[attempt])) {
        releaseSuggestion(attempt);
        plan = placeCourse(plan, attempt, term.id);
      }
      if (outcome === 'planned') delete outcomes[attempt];
      else outcomes[attempt] = outcome;
      outcomeDialog.close();
      saveEdit();
      announce(`${attemptLabel(attempt)} marked ${label.toLowerCase()}.`);
    });
    return button;
  });
  byId('outcome-options').replaceChildren(...choices);
  updateContributions(byId('outcome-contributions'), attempt, true);
  outcomeDialog.showModal();
  setHoveredCourse(undefined);
}

function termCourse(attempt, term, groups, duplicate) {
  const code = courseCode(attempt);
  const course = getCourse(attempt, term.id);
  const nameText = attemptName(attempt);
  const outcome = outcomes[attempt];
  const lockedAttempt = isPinned(outcome);
  const label = attemptLabel(attempt);
  const card = element('div', 'term-course');
  card.dataset.attempt = attempt;
  const manual = plan[term.id].includes(attempt);
  if (!manual && !locked(term.id)) card.classList.add('auto-suggestion');
  makeDraggable(card, code, { attempt });
  const grip = element('span', 'drag-handle');
  grip.setAttribute('aria-hidden', 'true');
  if (lockedAttempt) card.classList.add('course-pinned');
  if (outcome === 'failed') card.classList.add('retake-source');
  if (outcome === 'failed') grip.title = 'Drag to schedule again';
  const open = makeButton('term-course-open', `View ${label} prerequisites in ${term.label}`);
  open.append(element('span', 'course-code', code));
  open.title = nameText;
  open.addEventListener('click', () => showCourse(attempt, open, false, undefined, true));
  const name = element('span', 'term-course-name', nameText);
  name.addEventListener('click', () => showCourse(attempt, open, false, undefined, true));
  if (!lockedAttempt || outcome === 'failed') card.append(grip);
  const info = element('div', 'term-course-info');
  info.append(name);
  if (attempt !== code) info.append(element('span', 'attempt-number', label.slice(code.length + 3)));
  if (isAcademicCourse(code)) {
    const evidence = courseOffering(attempt, term.id, true);
    const badge = offeringBadge(evidence, makeButton('', `${evidence.label} for ${label} in ${term.label}`));
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.onclick = () => showOfferingDetails(attempt, badge, true);
    info.append(badge);
  }
  card.append(withFavorite(open, code));
  if (groups.length) card.append(warningBadge(attempt, `Prerequisite warning for ${label}`, explainMissing(groups, term.id, prerequisites)));
  if (duplicate) {
    const message = isRepeatableCourse(code)
      ? 'This course is scheduled more than once. Confirm each placement is a distinct approved topic.'
      : 'This course is scheduled more than once. Its regular credit counts once.';
    card.append(warningBadge(attempt, `Duplicate placement for ${label}`, message, 'duplicate-warning'));
  }
  if (course.groups?.some((group) => isPrerequisiteOverridden(prerequisiteOverrides, code, group))) {
    const override = makeButton('prerequisite-action card-override', `Review prerequisite overrides for ${code}`, 'Prereq override');
    override.addEventListener('click', () => showCourse(attempt, override, false, undefined, true));
    card.append(override);
  }
  if (outcome) {
    const badge = courseOutcomeBadge(outcome);
    card.classList.add(`outcome-${outcome}`);
    if (lockedAttempt) badge.title = 'Locked to this term';
    card.append(badge);
  }
  const pin = makeButton('term-pin', lockedAttempt ? `${label} is locked` : `${manual ? 'Unpin' : 'Pin'} ${label}`, '📌');
  pin.setAttribute('aria-pressed', String(manual));
  pin.title = outcome ? 'Recorded placement' : manual ? 'Move to Schedule for Me' : 'Pin to this term';
  pin.disabled = Boolean(outcome) || (manual && attemptsFor(code).length > 1);
  pin.addEventListener('click', () => {
    if (manual) moveToRequests(attempt, true, true);
    else addOrMove(attempt, term.id, { exact: true });
  });
  card.append(pin);
  const menu = makeButton('course-outcome-menu', `Change status for ${label} in ${term.label}`, '⋯');
  menu.setAttribute('aria-haspopup', 'dialog');
  menu.addEventListener('click', () => showOutcomeMenu(attempt));
  card.append(menu, info);
  return card;
}

function updateScheduleHighlight(focus = document.activeElement) {
  const focused = focus instanceof Element && focus.matches(':focus-visible')
    ? focus.closest('.term-course')?.dataset.attempt
    : undefined;
  const selected = dialog.open || degreeDialog.open || outcomeDialog.open || termEditor.open || drag?.ghost ? undefined : hoveredCourse ?? focused;
  const groups = requiredPrerequisiteGroups(courseCode(selected), getCourse(selected, attempts.get(selected)).groups, prerequisiteOverrides);
  const required = new Set(groups.flatMap(({ options }) => options.map(actualCode)));
  const target = attempts.get(selected);
  for (const card of board.querySelectorAll('.term-course')) {
    const { course, attempt } = card.dataset;
    const active = attempt === selected;
    const status = !active && required.has(course) ? courseStatus(attempt, target, counted) : undefined;
    card.classList.toggle('schedule-selected', active || attempt === locatedCourse);
    card.classList.toggle('schedule-prerequisite', status === 'planned');
    card.classList.toggle('schedule-prerequisite-late', status === 'late');
    card.classList.toggle('schedule-muted', Boolean(selected) && !active && !status && attempt !== locatedCourse);
  }
}

function setHoveredCourse(code) {
  if (hoveredCourse === code) return;
  hoveredCourse = code;
  updateScheduleHighlight();
}

board.addEventListener('pointerover', (event) => {
  if (event.pointerType === 'touch' || dialog.open || degreeDialog.open || outcomeDialog.open || termEditor.open || drag?.ghost) return;
  setHoveredCourse(event.target.closest('.term-course')?.dataset.attempt);
});
board.addEventListener('pointerleave', () => setHoveredCourse(undefined));
board.addEventListener('focusin', (event) => updateScheduleHighlight(event.target));
board.addEventListener('focusout', (event) => updateScheduleHighlight(event.relatedTarget));
document.addEventListener('pointerdown', (event) => {
  if (!locatedCourse || event.target.closest('.term-course')?.dataset.attempt === locatedCourse) return;
  locatedCourse = undefined;
  updateScheduleHighlight();
});

function termTitle(term) {
  return termTitles[term.id] || defaultTermTitle(term);
}

function defaultTermTitle(term) {
  return term.note ?? term.level ?? (term.work ? 'Co-op' : '');
}

function openTermEditor(term, kind, noteIndex) {
  const editingTitle = kind === 'title';
  const note = termNotes[term.id]?.[noteIndex];
  termEdit = { term, kind, noteIndex };
  byId('term-editor-term').textContent = term.label;
  byId('term-editor-title').textContent = editingTitle ? 'Edit term title' : note ? 'Edit note' : 'Add note';
  byId('save-term-entry').textContent = editingTitle || note ? 'Save' : 'Add note';
  byId('remove-term-note').hidden = !note;
  entryTitle.required = !editingTitle;
  entryTitle.placeholder = editingTitle ? 'e.g. Co-op placement' : 'e.g. Exchange semester';
  entryTitle.value = editingTitle ? termTitle(term) : note?.title ?? '';
  entryTitle.setCustomValidity('');
  entryBody.hidden = byId('term-entry-body-label').hidden = editingTitle;
  entryBody.value = note?.body ?? '';
  termEditor.showModal();
  entryTitle.select();
  setHoveredCourse(undefined);
}

function saveTermEdit(remove = false) {
  const { term, kind, noteIndex } = termEdit;
  const title = entryTitle.value.trim();
  let focus = '.term-title';
  if (kind === 'title') {
    termTitles[term.id] = title;
  } else {
    const notes = termNotes[term.id] ??= [];
    if (remove) {
      notes.splice(noteIndex, 1);
      focus = '.add-term-course';
    } else {
      if (!title) {
        entryTitle.setCustomValidity('Enter a title for this note.');
        entryTitle.reportValidity();
        return;
      }
      const index = noteIndex ?? notes.length;
      notes[index] = { title, body: entryBody.value.trim() };
      focus = `[data-note-index="${index}"]`;
    }
  }
  termEditor.close();
  if (kind === 'note') saveEdit();
  else {
    savePlan();
    renderBoard();
  }
  const cell = board.querySelector(`[data-term="${term.id}"]`);
  (cell?.querySelector(focus) ?? cell?.querySelector('.term-title'))?.focus({ preventScroll: true });
  announce(`${kind === 'title' ? 'Term title saved' : remove ? 'Note removed' : 'Note saved'} for ${term.label}.`);
}

const slotPicker = byId('slot-picker');
const slotSearch = byId('slot-search');
let slotTerm;

function renderSlotResults() {
  const query = slotSearch.value.trim();
  const matches = matchingCourses(query).filter(({ code }) => query || !scheduled.has(actualCode(code)));
  const rows = matches.slice(0, pageSize).map(({ code, name }) => {
    const term = termsById.get(scheduled.get(actualCode(code)));
    const row = element('div', 'slot-result');
    const button = makeButton('slot-course', term ? `Show ${code} in the schedule` : `Add ${code} to ${slotTerm.label}`);
    button.append(element('strong', '', code), element('span', '', name));
    row.append(button);
    const preference = coursePreferenceButton(code);
    if (preference) row.append(preference);
    if (term) {
      const outcome = outcomeFor(code) ?? 'planned';
      row.classList.add(`outcome-${outcome}`);
      button.append(courseOutcomeBadge(outcome));
      button.title = term.label;
      button.onclick = () => {
        slotPicker.close();
        locateCourse(code);
      };
      const again = makeButton('button subtle schedule-again', `Schedule ${code} again in ${slotTerm.label}`, 'Schedule again');
      again.onclick = () => placeIntoSlot(code, true);
      row.append(again);
      return row;
    }
    button.onclick = () => placeIntoSlot(code);
    return row;
  });
  byId('slot-results').replaceChildren(...rows);
  byId('slot-feedback').textContent = matches.length ? '' : 'No matching courses.';
}

function placeIntoSlot(code, again = false) {
  const attempt = addOrMove(code, slotTerm.id, { again, openEmpty: true });
  if (!attempt) {
    byId('slot-feedback').textContent = 'This term is full. Increase its course target to add another course.';
    return;
  }
  slotPicker.close();
  board.querySelector(`[data-attempt="${CSS.escape(attempt)}"] .term-course-open`)?.focus();
}

slotSearch.oninput = renderSlotResults;

function courseSlot(term, slot, zero) {
  const item = makeButton(`add-term-course ${zero ? 'term-empty' : 'empty-slot'}`,
    `Add course in ${term.label}${zero ? '' : `, slot ${slot + 1}`}`);
  const plus = element('span', zero ? 'empty-plus' : '', '+');
  plus.setAttribute('aria-hidden', 'true');
  item.append(plus, element('span', '', zero ? 'Add course and increase target' : 'Add course'));
  item.onclick = () => {
    slotTerm = term;
    byId('slot-title').textContent = `Add a course to ${term.label}`;
    slotSearch.value = '';
    renderSlotResults();
    slotPicker.showModal();
    slotSearch.focus();
  };
  return item;
}

function updateSlots(container, term) {
  const target = targets[term.id];
  const zero = target === 0;
  const classes = displayPlan[term.id].filter(isAcademicCourse).length;
  const emptySlots = target - classes - (zero ? 0 : termNotes[term.id]?.length ?? 0);
  const items = [];
  container.closest('.term-card').classList.toggle('zero-target', zero);
  container.removeAttribute('aria-label');
  container.removeAttribute('role');
  if (emptySlots > 0) {
    container.role = 'group';
    container.setAttribute('aria-label', `${emptySlots} empty ${emptySlots === 1 ? 'slot' : 'slots'}`);
    for (let slot = 0; slot < emptySlots; slot += 1) items.push(courseSlot(term, slot, false));
  } else if (emptySlots < 0) {
    const over = Math.abs(emptySlots);
    const warning = element('div', 'term-over-target', `${over} over target`);
    warning.tabIndex = -1;
    items.push(warning);
  }
  if (zero) items.push(courseSlot(term, 0, true));
  container.replaceChildren(...items);
}

function renderTerm(term, activeByCredit) {
  const cell = element('section', 'term-card');
  cell.dataset.term = term.id;
  cell.setAttribute('aria-label', term.label);
  const heading = element('div', 'term-heading');
  const targetLabel = element('label', 'term-target');
  const target = element('select', '');
  target.setAttribute('aria-label', `Course target for ${term.label}`);
  const limit = maxTermTarget;
  target.replaceChildren(...Array.from({ length: limit + 1 }, (_, count) => new Option(count, count)));
  target.value = Math.min(limit, targets[term.id]);
  targetLabel.append(element('span', '', 'Target'), target);
  heading.append(targetLabel);
  const termHeader = element('div', `season-heading ${term.season.toLowerCase()}`);
  const isLocked = locked(term.id);
  const lock = makeButton('term-lock', `Solver lock for ${term.label}`, isLocked ? '🔒 Locked' : '🔓 Unlocked');
  lock.setAttribute('aria-pressed', String(isLocked));
  lock.title = isLocked ? 'Unlock this term for solver changes' : 'Keep this term fixed during solves';
  lock.onclick = () => toggleTermLock(term.id);
  termHeader.append(element('h3', '', term.label), lock);
  cell.append(termHeader, heading);
  if ((setup?.currentTerm ?? currentTermId()) === term.id) {
    cell.setAttribute('aria-current', 'date');
    termHeader.querySelector('h3').after(element('span', 'current-term', 'Current'));
  }
  const title = termTitle(term);
  const edit = makeButton(`term-title${title ? '' : ' untitled'}`, `Edit title for ${term.label}${title ? `, ${title}` : ''}`);
  edit.setAttribute('aria-haspopup', 'dialog');
  edit.append(element('span', 'term-title-text', title || 'Add term title'));
  const pencil = element('span', 'term-pencil', '✎');
  pencil.setAttribute('aria-hidden', 'true');
  edit.append(pencil);
  edit.addEventListener('click', () => openTermEditor(term, 'title'));
  heading.prepend(edit);
  const notes = termNotes[term.id] ?? [];
  if (displayPlan[term.id].length || notes.length) {
    const list = element('div', 'term-courses');
    for (const attempt of displayPlan[term.id]) {
      const groups = isPinned(outcomes[attempt]) ? [] : missingGroups(getCourse(attempt, term.id), term.id, prerequisites, prerequisiteOverrides);
      const duplicate = outcomes[attempt] !== 'failed' && activeByCredit.get(creditCode(attempt)) > 1;
      if (groups.length) warningList.push({ attempt, term, groups });
      list.append(termCourse(attempt, term, groups, duplicate));
    }
    for (const [noteIndex, note] of notes.entries()) {
      const entry = makeButton('term-note-card', `Edit note ${note.title} in ${term.label}`);
      entry.setAttribute('aria-haspopup', 'dialog');
      entry.dataset.noteIndex = noteIndex;
      entry.append(element('strong', '', note.title), element('span', 'term-note-tag', 'Note'));
      if (note.body) entry.append(element('span', 'term-note-body', note.body));
      entry.addEventListener('click', () => openTermEditor(term, 'note', noteIndex));
      list.append(entry);
    }
    cell.append(list);
  }
  const slots = element('div', 'term-slots');
  cell.append(slots);
  updateSlots(slots, term);
  target.addEventListener('change', () => {
    targets[term.id] = Number(target.value);
    saveEdit();
    announce(`${term.label} course target set to ${target.value}.`);
  });
  return cell;
}

function renderBoard() {
  warningList = [];
  const activeByCredit = new Map();
  for (const attempt of counted.keys()) {
    const credit = creditCode(attempt);
    activeByCredit.set(credit, (activeByCredit.get(credit) ?? 0) + 1);
  }
  const grid = document.createDocumentFragment();
  const terms = timeline();
  const firstTerm = setup?.records?.[0]?.id ?? setup?.profile?.startTerm ?? terms.find((term) => term.level)?.id;
  const visible = terms.filter((term) => targets[term.id] > 0 || displayPlan[term.id].length || termNotes[term.id]?.length
    || (termOrder(term.id) >= (termOrder(firstTerm) ?? -Infinity)
      && (!hideZero || targets[term.id] > 0 || term.id === (setup?.currentTerm ?? currentTermId()))));
  for (const term of visible) grid.append(renderTerm(term, activeByCredit));
  if (!visible.length) grid.append(element('p', 'quiet-message', 'Show empty terms to see more of the calendar.'));
  const years = [...new Set(visible.map((term) => term.year))];
  byId('jump-year').replaceChildren(...years.map((year) => new Option(year, year)));
  board.replaceChildren(grid);
  syncYearNavigation();
  hoveredCourse = board.querySelector('.term-course:hover')?.dataset.attempt;
  updateScheduleHighlight();
  byId('planned-count').textContent = `${[...attempts.keys()].filter(isAcademicCourse).length} ${Object.keys(outcomes).length ? 'courses' : 'planned'}`;
  updateWarningSummary();
}

function updateWarningSummary() {
  const warning = byId('warning-summary');
  const warningTypes = offeringWarnings ? '.warning-trigger, .term-over-target, .offering-alert' : '.warning-trigger, .term-over-target';
  const count = board.querySelectorAll(warningTypes).length;
  warning.disabled = count === 0;
  warning.textContent = count ? `${count} ${count === 1 ? 'warning' : 'warnings'}` : 'No warnings';
}

function renderBuckets() {
  byId('prereq-section').hidden = warningList.length === 0;
  byId('bucket-count').textContent = warningList.length;

  const buckets = warningList.map(({ attempt, term, groups }) => {
    const code = courseCode(attempt);
    const bucket = element('article', 'bucket');
    const label = makeButton('bucket-course', `View ${code} prerequisites`, code);
    const header = element('header', 'bucket-heading');
    label.addEventListener('click', () => showCourse(attempt, label, false, undefined, true));
    header.append(withFavorite(label, code), element('span', '', term.label));
    bucket.append(header);
    for (const group of groups) {
      const { outstanding, remaining } = groupProgress(group, term.id, prerequisites);
      const options = element('div', 'bucket-options');
      const caption = group.options.length === 1
        ? 'Required course'
        : `Choose ${remaining} of ${outstanding.length}${remaining < group.count ? ' remaining' : ''}`;
      options.append(element('div', 'bucket-caption', caption));
      const chips = element('div', 'bucket-chips');
      for (const option of outstanding) {
        const course = getCourse(option);
        const status = outcomeFor(option) === 'failed' ? 'failed' : courseStatus(option, term.id, prerequisites);
        const chip = makeButton('bucket-chip', `${option}, ${course.name}, ${statusText[status]}`, option);
        chip.title = status === 'late' ? `${course.name} · Needs an earlier term` : course.name;
        makeDraggable(chip, option);
        chip.addEventListener('click', () => showCourse(option, chip, true));
        const choice = withFavorite(chip, option);
        const outcome = outcomeFor(option);
        if (outcome) choice.append(courseOutcomeBadge(outcome));
        chips.append(choice);
      }
      const override = makeButton('prerequisite-action', `Mark fulfilled for ${code} (${group.options.join(', ')})`, 'Mark fulfilled');
      override.addEventListener('click', () => {
        setPrerequisiteOverride(code, group, true);
        const remaining = byId('prereq-list').querySelector('.bucket-course')
          ?? board.querySelector(`[data-attempt="${CSS.escape(attempt)}"] .term-course-open`) ?? catalogFocusTarget();
        remaining.focus({ preventScroll: true });
      });
      options.append(chips, override);
      bucket.append(options);
    }
    return bucket;
  });
  byId('prereq-list').replaceChildren(...buckets);
}

function updateDegree() {
  degreeReport = evaluateDegree(requirements, archive, counted, { equivalents, disabledRules });
  exportPlanButton.disabled = autoSolving || exportingPdf;
  const active = degreeReport.total > 0;
  const pending = active && autoSolving;
  const met = active && degreeReport.met === degreeReport.total;
  degreeButton.classList.toggle('met', met);
  byId('degree-percent').textContent = active ? `${degreeReport.percent}%` : '—';
  byId('degree-status').textContent = !active ? 'No active rules' : met ? 'Passes modeled requirements' : 'Degree requirements incomplete';
  byId('degree-rule-count').textContent = active ? `${degreeReport.met} of ${degreeReport.total} rules met` : '';
  byId('degree-report-pending').hidden = !pending;
  byId('degree-course-count').textContent = `${degreeReport.total - degreeReport.met} rules left`;
  byId('degree-section').hidden = met || !active;
  updateDegreeSidebar(degreeReport);
  refreshDegreeReport?.(degreeReport);
  if (dashboardDialog.open) updateDashboard();
}

function setRuleEnabled(id, enabled) {
  if (enabled) disabledRules.delete(id);
  else disabledRules.add(id);
  saveEdit();
  announce(`${requirements.rules.find((rule) => rule.id === id).title} turned ${enabled ? 'on' : 'off'}.`);
}

function catalogCard(course) {
  const { code, name } = course;
  const card = element('div', 'catalog-card');
  makeDraggable(card, code);
  const grip = element('span', outcomeFor(code) === 'passed' ? '' : 'drag-handle');
  grip.setAttribute('aria-hidden', 'true');
  const open = makeButton('catalog-open', `View ${code} prerequisites`);
  open.append(element('span', 'course-code', code));
  open.addEventListener('click', () => showCourse(code, open));
  const info = element('div', 'catalog-info');
  const title = element('span', 'catalog-course-name', name);
  title.addEventListener('click', () => showCourse(code, open));
  info.append(withFavorite(open, code), title);
  const term = termsById.get(scheduled.get(actualCode(code)));
  const actions = element('div', 'catalog-actions');
  if (term) {
    const outcome = outcomeFor(code) ?? 'planned';
    const status = element('div', 'catalog-course-status');
    status.append(courseOutcomeBadge(outcome), element('span', '', term.label));
    if (isAcademicCourse(code)) status.append(offeringBadge(courseOffering(code, term.id)));
    info.append(status);
    card.classList.add(`outcome-${outcome}`);
    const action = makeButton('icon-button catalog-add', `Show ${code} in the schedule`, '→');
    action.title = `Show in ${term.label}`;
    action.onclick = () => locateCourse(code);
    const again = makeButton('icon-button schedule-again', `Schedule ${code} again`, '+');
    again.title = 'Schedule again. Click to choose a term or drag to a term.';
    again.setAttribute('aria-haspopup', 'dialog');
    makeDraggable(again, actualCode(code), { repeat: true });
    again.onclick = () => showRepeatCourse(code);
    actions.append(action, again);
  } else if (!isAcademicCourse(code)) {
    const action = makeButton('icon-button catalog-add', `Schedule ${code}`, '+');
    action.title = `Schedule ${code}`;
    action.onclick = () => showCourse(code, action, true);
    actions.append(action);
  }
  card.append(grip, info);
  if (actions.childElementCount) card.append(actions);
  return card;
}

function renderFavorites() {
  const cards = [...favorites].map((code) => catalogCard(getCourse(code)));
  byId('favorite-count').textContent = favorites.size;
  favoritesList.replaceChildren(...(cards.length ? cards : [element('p', 'quiet-message', 'Star a course to save it here.')]));
}

function matchingCourses(input) {
  const query = input.trim().toLowerCase();
  const compact = flowCode(query);
  const searchTerms = query.split(/\s+/);
  return searchRows.filter(({ keys, text }) => !query || keys.some((key) => key.startsWith(compact))
    || searchTerms.every((word) => text.includes(word)))
    .map(({ course }) => course);
}

function renderCatalog() {
  const query = search.value.trim();
  const matches = matchingCourses(query);
  byId('results-title').textContent = query ? 'Search results' : 'All courses';
  byId('catalog-source').textContent = query ? `${matches.length} found` : `UW Flow · ${catalogDate}`;
  if (!matches.length) {
    courseList.replaceChildren(element('p', 'quiet-message', 'No courses match your search.'));
    return;
  }

  const cards = matches.slice(0, resultLimit).map(catalogCard);
  if (matches.length > resultLimit) {
    const more = makeButton('button load-more', null, 'Show more courses');
    more.addEventListener('click', () => {
      const previousLimit = resultLimit;
      resultLimit += pageSize;
      renderCatalog();
      courseList.querySelectorAll('.catalog-open')[previousLimit]?.focus();
    });
    cards.push(more);
  }
  courseList.replaceChildren(...cards);
}

function renderPlan() {
  const focused = document.activeElement;
  const card = focused.closest('[data-course]');
  const focusCode = card?.dataset.course;
  const focusAttempt = focused.closest('[data-attempt]')?.dataset.attempt;
  const focusLabel = focused.getAttribute('aria-label');
  const focusTerm = focused.closest('[data-term]')?.dataset.term;
  displayPlan = planWithLockedSuggestions(plan, termLocks);
  const fixed = indexPlan(displayPlan);
  const fixedCredits = new Set([...countableSchedule(fixed, outcomes).keys()].map(creditCode));
  if (autoResult) {
    for (const [code, term] of autoResult.suggestions) {
      const limit = targets[term] - (termNotes[term]?.length ?? 0);
      if (displayPlan[term] && !locked(term) && !fixed.has(code) && !fixedCredits.has(creditCode(code)) && preferences[courseCode(code)] !== 'banned'
          && displayPlan[term].filter(isAcademicCourse).length < limit) displayPlan[term].push(code);
    }
  }
  attempts = indexPlan(displayPlan);
  primaryAttempts = representativeAttempts(attempts, outcomes);
  scheduled = new Map([...primaryAttempts].map(([code, attempt]) => [code, attempts.get(attempt)]));
  scheduledCredits = new Map();
  for (const code of scheduled.keys()) {
    const credit = creditCode(code);
    if (!scheduledCredits.has(credit)) scheduledCredits.set(credit, code);
  }
  if (!attempts.has(locatedCourse)) locatedCourse = undefined;
  equivalentPlacements = new Map(Object.entries(equivalents)
    .filter(([actual]) => scheduled.has(actual))
    .map(([actual, required]) => [required, actual]));
  counted = countableSchedule(attempts, outcomes);
  prerequisites = withEquivalents(courseSchedule(counted));
  renderBoard();
  updateDegree();
  renderBuckets();
  renderFavorites();
  renderCatalog();
  renderRequests();
  if (slotPicker.open) renderSlotResults();
  if (byId('engineering-lists').open) renderCourseList();
  if (focusAttempt && focusLabel && !focused.isConnected) {
    board.querySelector(`[data-attempt="${CSS.escape(focusAttempt)}"] [aria-label="${CSS.escape(focusLabel)}"]`)?.focus({ preventScroll: true });
  } else if (focusCode && focusLabel && !focused.isConnected) {
    const targets = [...document.querySelectorAll(`[data-course="${CSS.escape(focusCode)}"] button, button[data-course="${CSS.escape(focusCode)}"]`)];
    targets.find((node) => node.getAttribute('aria-label') === focusLabel)?.focus({ preventScroll: true });
  } else if (focusTerm && focusLabel && !focused.isConnected) board
    .querySelector(`[data-term="${CSS.escape(focusTerm)}"] [aria-label="${CSS.escape(focusLabel)}"]`)?.focus({ preventScroll: true });
}

entryTitle.addEventListener('input', () => entryTitle.setCustomValidity(''));
byId('close-term-editor').addEventListener('click', () => termEditor.close());
byId('remove-term-note').addEventListener('click', () => saveTermEdit(true));
byId('term-editor-form').addEventListener('submit', (event) => {
  event.preventDefault();
  saveTermEdit();
});

search.addEventListener('input', () => {
  resultLimit = pageSize;
  courseList.scrollTop = 0;
  renderCatalog();
});
byId('calendar-link').href = requirements.sources.program;
byId('degree-calendar').textContent = [requirements.program, requirements.calendar, minors.find((m) => m.id === minor)?.name,
  selectedOption && 'AI Option (2023–24)'].filter(Boolean).join(' · ');
byId('warning-summary').addEventListener('click', () => {
  const first = board.querySelector('.term-over-target, .warning-trigger') ?? (offeringWarnings
    ? board.querySelector('.offering-alert[data-offering="unavailable"], .offering-alert[data-offering="unknown"]')
      ?? board.querySelector('.offering-alert') : null);
  first?.scrollIntoView({ block: 'center', inline: 'center' });
  first?.focus({ preventScroll: true });
});

exportPlanButton.onclick = async () => {
  if (autoSolving || exportingPdf) return;
  const error = byId('export-plan-error');
  error.hidden = true;
  exportingPdf = true;
  exportPlanButton.disabled = true;
  exportPlanButton.textContent = 'Preparing PDF…';
  try {
    const terms = timeline().flatMap((term) => {
      const { id, label, work } = term;
      const target = targets[id];
      const codes = displayPlan[id];
      const notes = termNotes[id]?.slice() ?? [];
      if (!target && !codes.length && !notes.length && !termTitles[id] && !work) return [];
      const courses = codes.map((attempt) => ({
        code: attemptLabel(attempt),
        name: attemptName(attempt),
        status: outcomeLabels[outcomes[attempt]] ?? (plan[id].includes(attempt) || locked(id) ? 'Planned' : 'Suggested'),
      }));
      return [{ label, title: termTitle(term), target, academicCount: codes.filter(isAcademicCourse).length, courses, notes }];
    });
    const title = byId('planner-title').textContent.trim();
    const subtitle = byId('planner-subtitle').textContent.trim();
    const degree = degreeReport;
    const { downloadCoursePlan } = await import('./course-plan-pdf.mjs');
    await downloadCoursePlan({ title, subtitle, degree, terms });
    announce('Course plan PDF downloaded.');
  } catch {
    error.textContent = 'Could not export the course plan PDF. Try again.';
    error.hidden = false;
  } finally {
    exportingPdf = false;
    exportPlanButton.disabled = autoSolving;
    exportPlanButton.textContent = 'Export PDF';
  }
};

const clearDialog = byId('clear-dialog');
const clearScope = byId('clear-scope');
const clearTerm = byId('clear-term');
const clearForm = byId('clear-form');
const settings = byId('settings-dialog');
const settingsButton = byId('open-settings');
const automaticSwitch = byId('automatic-planning');
const offeringWarningsSwitch = byId('offering-warnings');
offeringWarningsSwitch.checked = offeringWarnings;

function renderPlanningMode() {
  automaticSwitch.checked = automaticPlanning;
  byId('auto-panel').hidden = !automaticPlanning;
  byId('request-go').hidden = automaticPlanning;
}

settingsButton.onclick = () => {
  byId('settings-error').textContent = '';
  settings.showModal();
};
settings.onclose = () => settingsButton.focus({ preventScroll: true });
automaticSwitch.onchange = () => {
  const next = automaticSwitch.checked;
  const error = byId('settings-error');
  try {
    localStorage.setItem(planningModeKey, next ? 'automatic' : 'go');
  } catch {
    automaticSwitch.checked = automaticPlanning;
    error.textContent = 'Could not save your planning setting in this browser.';
    return;
  }
  error.textContent = '';
  automaticPlanning = next;
  renderPlanningMode();
  autoRunner.cancel();
  autoResult = undefined;
  autoSolving = false;
  autoError = false;
  byId('request-feedback').textContent = '';
  if (automaticPlanning && (saved || personal)) scheduleAuto();
  else renderPlan();
};
offeringWarningsSwitch.onchange = () => {
  const next = offeringWarningsSwitch.checked;
  const error = byId('settings-error');
  try {
    localStorage.setItem(offeringWarningsKey, next ? 'on' : 'off');
  } catch {
    offeringWarningsSwitch.checked = offeringWarnings;
    error.textContent = 'Could not save your offering warning setting in this browser.';
    return;
  }
  error.textContent = '';
  offeringWarnings = next;
  document.documentElement.toggleAttribute('data-offering-warnings', offeringWarnings);
  updateWarningSummary();
  updatePlanningNotesFocus();
};

function termsToClear() {
  const cutoff = termOrder(clearTerm.value);
  return new Set(timeline().filter(({ id }) =>
    clearScope.value === 'all' || (clearScope.value === 'through' ? termOrder(id) <= cutoff : termOrder(id) > cutoff),
  ).map(({ id }) => id));
}

function updateClearScope() {
  const all = clearScope.value === 'all';
  byId('clear-term-field').hidden = all;
  clearTerm.disabled = all;
  const confirm = clearForm.querySelector('button[type="submit"]');
  confirm.disabled = !termsToClear().size;
  confirm.textContent = automaticPlanning ? 'Clear and replan' : 'Clear planned courses';
  const impact = all ? 'Course preferences and term locks will reset.' : 'Placements in other terms stay fixed.';
  byId('clear-impact').textContent = automaticPlanning ? impact + ' The planner will solve again automatically.' : impact;
}

byId('clear-plan').onclick = () => {
  const firstTerm = setup?.records?.[0]?.id ?? setup?.profile?.startTerm ?? timeline().find(({ level }) => level)?.id;
  const options = timeline().filter(({ id }) => termOrder(id) >= (termOrder(firstTerm) ?? -Infinity));
  clearTerm.replaceChildren(...options.map(({ id, label, level }) => new Option([label, level].filter(Boolean).join(' · '), id)));
  if (options.some(({ id }) => id === setup?.currentTerm)) clearTerm.value = setup.currentTerm;
  clearScope.value = 'all';
  updateClearScope();
  clearDialog.showModal();
};
clearScope.onchange = clearTerm.onchange = updateClearScope;
byId('cancel-clear').onclick = () => clearDialog.close();
clearDialog.onclose = () => byId('clear-plan').focus({ preventScroll: true });
clearForm.onsubmit = (event) => {
  event.preventDefault();
  const cleared = termsToClear();
  if (!cleared.size) return;
  const reset = clearedPlan({ plan, displayed: displayPlan, termLocks, targets, outcomes, timeline: timeline(), cleared, notes: termNotes });
  plan = reset.plan;
  termLocks = reset.locks;
  targets = reset.targets;
  for (const attempt of reset.removed) delete attemptTopics[attempt];
  if (clearScope.value === 'all') {
    preferences = {};
    requestPrerequisites.clear();
  } else {
    for (const attempt of reset.removed) {
      const code = courseCode(attempt);
      if (Object.values(plan).some((courses) => courses.some((other) => courseCode(other) === code))) continue;
      delete preferences[code];
      requestPrerequisites.delete(code);
    }
  }
  clearDialog.close();
  autoResult = undefined;
  saveEdit();
  announce(automaticPlanning ? 'Planned courses cleared. Replanning the selected terms.' : 'Planned courses cleared.');
};

function showDegreeRule(id, opener = degreeButton) {
  const report = byId('degree-report');
  dialogTrigger = null;
  if (dialog.open) dialog.close();
  if (outcomeDialog.open) outcomeDialog.close();
  if (!degreeDialog.open) {
    degreeReportOpener = opener;
    refreshDegreeReport = renderDegreeReport(report, degreeReport, requirements, archive, degreeActions);
    report.scrollTop = 0;
    degreeDialog.showModal();
  }
  setHoveredCourse(undefined);
  if (id) {
    const rule = report.querySelector(`[data-degree-rule="${CSS.escape(id)}"]`);
    rule.querySelector('details').open = true;
    rule.querySelector('h3').scrollIntoView({ block: 'start' });
    rule.querySelector('h3').focus({ preventScroll: true });
  }
}
function openDashboardReport(id) {
  dashboardDialog.close();
  showDegreeRule(id, dashboardButton);
}

function updateDashboard() {
  const progress = degreeProgress({
    requirements, archive, scheduled: attempts, outcomes, disabledRules, timeline: timeline(), targets,
    entryTerm: setup?.profile?.startTerm, updating: autoSolving, report: degreeReport,
  });
  renderDegreeDashboard(byId('dashboard-content'), progress, openDashboardReport);
}

dashboardButton.addEventListener('click', () => {
  byId('dashboard-calendar').textContent = `${byId('planner-title').textContent} · ${requirements.calendar}`;
  byId('dashboard-detailed-report').parentElement.hidden = !requirements.rules.length;
  updateDashboard();
  byId('dashboard-content').scrollTop = 0;
  dashboardDialog.showModal();
  setHoveredCourse(undefined);
});
byId('close-degree-dashboard').addEventListener('click', () => dashboardDialog.close());
byId('dashboard-detailed-report').addEventListener('click', () => openDashboardReport());
dashboardDialog.addEventListener('close', () => { if (!degreeDialog.open) dashboardButton.focus({ preventScroll: true }); });
degreeButton.addEventListener('click', () => showDegreeRule());
byId('close-degree-check').addEventListener('click', () => degreeDialog.close());
byId('close-outcome').addEventListener('click', () => outcomeDialog.close());
outcomeDialog.addEventListener('close', () => {
  if (degreeDialog.open || board.contains(document.activeElement)) return;
  board.querySelector(`[data-attempt="${CSS.escape(outcomeCode)}"] .course-outcome-menu`)?.focus({ preventScroll: true });
});
degreeDialog.addEventListener('close', () => {
  if (degreeDialog.open) return;
  refreshDegreeReport = undefined;
  if (!board.contains(document.activeElement)) degreeReportOpener.focus({ preventScroll: true });
});
byId('close-dialog').addEventListener('click', () => dialog.close());
byId('locate-detail-course').addEventListener('click', () => locateCourse(selectedAttempt ?? selectedCode, Boolean(selectedAttempt)));
const repeatDialog = byId('repeat-course-dialog');
const repeatTerm = byId('repeat-term');
const repeatTopic = byId('repeat-topic');
const repeatCapacity = byId('repeat-capacity');
const repeatSubmit = byId('submit-repeat-course');
const repeatFeedback = byId('repeat-feedback');
let repeatCode;

function showRepeatCourse(code) {
  repeatCode = actualCode(courseCode(code));
  byId('repeat-code').textContent = `${repeatCode} · ${getCourse(repeatCode).name}`;
  repeatTerm.replaceChildren(...placementOptions('Choose a term', true, repeatCode));
  repeatTerm.value = '';
  repeatTopic.value = '';
  byId('repeat-topic-field').hidden = !isRepeatableCourse(repeatCode);
  repeatFeedback.hidden = true;
  updateRepeatCapacity();
  repeatDialog.showModal();
  repeatTerm.focus();
}

function updateRepeatCapacity() {
  const term = repeatTerm.value;
  const courses = term ? planWithLockedSuggestions(plan, termLocks)[term] : [];
  const minimum = courses.filter(isAcademicCourse).length + (termNotes[term]?.length ?? 0) + 1;
  const increase = term && isAcademicCourse(repeatCode) && minimum > targets[term];
  repeatCapacity.hidden = !increase;
  repeatCapacity.textContent = minimum > maxTermTarget ? 'This term has reached the maximum course target.'
    : `Schedule again will raise this term’s course target to ${minimum}.`;
  repeatSubmit.disabled = Boolean(increase && minimum > maxTermTarget);
  repeatSubmit.textContent = increase && minimum <= maxTermTarget ? 'Raise target and schedule' : 'Schedule again';
}

byId('repeat-detail-course').onclick = () => showRepeatCourse(selectedCode);
byId('repeat-outcome-course').onclick = () => showRepeatCourse(outcomeCode);
byId('cancel-repeat-course').onclick = () => repeatDialog.close();
repeatTerm.onchange = () => {
  repeatFeedback.hidden = true;
  updateRepeatCapacity();
};
byId('repeat-course-form').onsubmit = (event) => {
  event.preventDefault();
  const attempt = addOrMove(repeatCode, repeatTerm.value, { again: true, raiseTarget: !repeatCapacity.hidden, topic: repeatTopic.value.trim() });
  if (!attempt) {
    repeatFeedback.textContent = 'This term is full. Choose another term or increase its course target.';
    repeatFeedback.hidden = false;
    return;
  }
  repeatDialog.close();
  locateCourse(attempt, true);
};
function catalogFocusTarget() {
  return catalogSection.open ? search : byId('find-title');
}
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  graphCleanup();
  if (dialogTrigger) {
    const opener = dialogTrigger.isConnected && dialogTrigger.getClientRects().length ? dialogTrigger : catalogFocusTarget();
    opener.focus({ preventScroll: true });
  }
  selectedCode = undefined;
  selectedAttempt = undefined;
});
byId('target-term').addEventListener('change', renderPlacementOffering);
byId('placement-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const code = selectedAttempt ?? selectedCode;
  const exact = Boolean(selectedAttempt);
  const target = byId('target-term').value;
  const request = dialogTrigger?.closest('.request-item')?.dataset.course;
  if (!degreeDialog.open) dialogTrigger = null;
  dialog.close();
  const attempt = addOrMove(exact ? code : request ?? code, target, { exact });
  if (degreeDialog.open) return;
  const cell = document.querySelector(`[data-term="${target}"]`);
  const card = attempt && cell?.querySelector(`[data-attempt="${CSS.escape(attempt)}"] .term-course-open`);
  card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  card?.focus({ preventScroll: true });
});
byId('remove-course').addEventListener('click', () => {
  const code = selectedAttempt ?? selectedCode;
  const exact = Boolean(selectedAttempt);
  if (!degreeDialog.open) dialogTrigger = null;
  dialog.close();
  removeFromPlan(code, exact);
  if (!degreeDialog.open) catalogFocusTarget().focus({ preventScroll: true });
});

const degreeActions = {
  records: setup?.records,
  favoriteStar, getCourse, findPlacement, locateCourse, makeDraggable, showCourse, showDegreeRule, setRuleEnabled,
  ruleView: (id) => ruleViews[id] ??= {},
  coursePreferenceButton, getPlan: () => displayPlan,
};
const updateDegreeSidebar = renderDegreeSidebar(byId('degree-course-list'), requirements, archive, degreeActions);
const profileThrough = byId('personal-plan-through');
const profileControls = byId('personal-plan-controls');
const profileLink = byId('open-personal-plan');
function updateProfileLink() {
  const params = new URLSearchParams();
  if (published) params.set('plan', 'personal');
  if (profileThrough.value) params.set('through', profileThrough.value);
  const path = published ? './' : './personal';
  profileLink.href = params.size ? `${path}?${params}` : path;
}
profileThrough.append(...studyLevels.map((level) => new Option(level, level)));
profileThrough.value = view.profileThrough ?? throughLevel;
profileThrough.addEventListener('change', updateProfileLink);
updateProfileLink();
if (personal && !setup) {
  const name = throughLevel ? `Alex’s plan through ${throughLevel}` : 'Alex’s course plan';
  byId('planner-title').textContent = profile ? name : 'Personal plan unavailable';
  byId('open-sample-plan').hidden = false;
  profileControls.hidden = !profile;
}
const onboarding = attachOnboarding(
  (name, data) => switchCalendar(() => calendars.create(name, data, data.setup.imported ? { focusCurrentTerm: true } : undefined)),
  rememberView,
  () => !automaticPlanning,
);
byId('new-calendar').onclick = () => onboarding.open();

attachDegreeSettings(() => ({
  curriculum: curriculum ?? 'se-2024',
  terms: timeline().map((term) => ({ ...term, defaultTitle: defaultTermTitle(term) })),
  courses: [...attempts].filter(([attempt]) => !outcomes[attempt]).sort(([a], [b]) => a.localeCompare(b))
    .map(([attempt, id]) => ({ code: attempt, label: attemptLabel(attempt), term: termLabel(id) })),
  titles: termTitles,
  targets,
}), ({ degreePlan, titles, targets: nextTargets, course, destination }) => {
  const nextPlan = course && attempts.get(course) !== destination ? placeCourse(plan, course, destination, outcomes) : plan;
  const nextLocks = structuredClone(termLocks);
  const nextPreferences = { ...preferences };
  if (nextPlan !== plan) {
    const fixed = planWithLockedSuggestions(plan, termLocks)[destination].filter(isAcademicCourse).length;
    if (isAcademicCourse(course) && fixed + (termNotes[destination]?.length ?? 0) >= nextTargets[destination]) {
      return `Increase the course target for ${termLabel(destination)} to make room for ${attemptLabel(course)}.`;
    }
    const previous = attempts.get(course);
    if (nextLocks[previous]?.suggestions) {
      nextLocks[previous].suggestions = nextLocks[previous].suggestions.filter((code) => code !== course);
    }
    if (nextPreferences[courseCode(course)] === 'banned') delete nextPreferences[courseCode(course)];
  }
  const changedDegree = degreePlan !== (curriculum ?? 'se-2024');
  const nextOption = availableOptions(degreePlan).some(({ id }) => id === engineeringOption) ? engineeringOption : '';
  const nextRange = changedDegree
    ? { ...yearRange, end: Math.max(yearRange.end, Math.min(lastPlanYear, (setup?.entryYear ?? yearRange.start) + (planInfo(degreePlan)?.years ?? 0))) }
    : yearRange;
  try {
    calendars.save({ ...calendarSnapshot(), degreePlan: changedDegree ? degreePlan : curriculum, yearRange: nextRange,
      engineeringOption: nextOption,
      targets: nextTargets, termDetails: { titles, notes: termNotes }, plan: nextPlan, termLocks: nextLocks, preferences: nextPreferences,
      historyPoint: changedDegree ? -1 : historyPoint });
    byId('storage-error').hidden = true;
  } catch {
    return 'Your browser could not save these changes. The settings are still open.';
  }
  if (changedDegree) {
    leavingCalendar = true;
    autoRunner.cancel();
    location.reload();
  } else {
    plan = nextPlan;
    termLocks = nextLocks;
    termTitles = titles;
    targets = nextTargets;
    preferences = nextPreferences;
    if (automaticPlanning) scheduleAuto();
    else renderPlan();
    announce('Degree plan settings saved.');
  }
});

if (!saved && !personal) {
  byId('calendar-link').hidden = true;
  byId('planner-start').hidden = false;
  byId('start-setup').onclick = () => onboarding.open();
} else document.querySelector('main.workspace').hidden = false;
byId('planner-loading').hidden = true;
byId('calendar-picker').replaceChildren(...Object.entries(calendars.names).map(([id, name]) => new Option(name, id)));
byId('calendar-picker').value = calendars.active;
byId('calendar-picker').onchange = (event) => switchCalendar(() => calendars.select(event.target.value));
byId('copy-calendar').onclick = () => {
  const name = window.prompt('Name this calendar copy', `${calendars.names[calendars.active]} copy`)?.trim();
  if (name) switchCalendar(() => calendars.create(name, calendarSnapshot(), currentView()));
};
function switchCalendar(action) {
  if (!savePlan()) return false;
  const snapshot = currentView();
  try {
    calendars.saveView(snapshot);
    action();
  } catch {
    byId('calendar-picker').value = calendars.active;
    storageError();
    return false;
  }
  leavingCalendar = true;
  // Keep the draft on the originating calendar until creation succeeds.
  if (snapshot.onboarding) {
    try { calendars.saveView({ ...snapshot, onboarding: null }); } catch { storageError(); }
  }
  autoRunner.cancel();
  location.reload();
  return true;
}
function restoreHistory(index) {
  const entry = historyEntries[index];
  if (!entry) return;
  autoRunner.cancel();
  const inputs = readRepeatedCourseNotes(structuredClone(entry.inputs));
  yearRange = readYearRange(inputs.yearRange);
  includeCalendarYears([...Object.keys({ ...inputs.plan, ...setup?.levels }), setup?.profile?.startTerm]);
  termsById.clear();
  registerTerms(yearRange);
  plan = readPlan(readImportedPlan(inputs, setup), timeline());
  termLocks = inputs.termLocks ?? {};
  targets = plannerTargets(inputs.targets);
  outcomes = inputs.outcomes;
  attemptTopics = { ...inputs.attemptTopics };
  preferences = inputs.preferences;
  prerequisiteOverrides = readPrerequisiteOverrides(inputs.prerequisiteOverrides);
  requestPrerequisites = new Set(inputs.requestPrerequisites ?? []);
  disabledRules = new Set(inputs.disabledRules);
  termTitles = inputs.termDetails.titles;
  termNotes = inputs.termDetails.notes;
  autoSeed = inputs.autoSeed;
  autoResult = undefined;
  autoError = autoSolving = false;
  historyPoint = index;
  showCachedSolve(entry);
  renderAutoStatus();
  savePlan();
  byId('solve-history').querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
}
if (calendars.active !== 'original') byId('planner-title').textContent = calendars.names[calendars.active];
if (!setup) byId('planner-subtitle').textContent = programRequirements.program + ' · Fall 2023 entry';
if (setup) {
  const student = setup.profile;
  const program = student && curriculum === setup.curriculum
    ? [student.program, student.major].filter((value, i) => !i || !student.program.includes(value)).join(' · ')
    : requirements.program;
  const entry = student ? termLabel(student.startTerm) : setup.entryYear;
  byId('planner-subtitle').textContent = `${program} · ${entry} entry · Current term ${termLabel(setup.currentTerm)}`;
}
if (curriculum === 'none') {
  byId('calendar-link').hidden = true;
  degreeButton.hidden = !minor;
}
attachComparison();

const enhancementsButton = byId('open-enhancements');
const enhancementsDialog = byId('enhancements-dialog');
const enhancementsError = byId('enhancements-error');
const minorPicker = byId('plan-minor');
const optionPicker = byId('plan-engineering-option');
enhancementsButton.hidden = !minors.length && !options.length;
enhancementsButton.onclick = () => {
  setOptionalChoices(minorPicker, minors, minor, 'No minor');
  setOptionalChoices(optionPicker, options, engineeringOption, 'No option');
  enhancementsError.hidden = true;
  enhancementsDialog.showModal();
};
byId('cancel-enhancements').onclick = () => enhancementsDialog.close();
byId('enhancements-form').onsubmit = (event) => {
  event.preventDefault();
  if (minorPicker.value === minor && optionPicker.value === engineeringOption) {
    enhancementsDialog.close();
    return;
  }
  const updated = switchCalendar(() => calendars.save({ ...calendarSnapshot(), minor: minorPicker.value,
    engineeringOption: optionPicker.value, historyPoint: -1 }));
  if (!updated) {
    enhancementsError.textContent = 'Could not save your changes in this browser.';
    enhancementsError.hidden = false;
  }
};

const listProgram = byId('list-program');
listProgram.replaceChildren(...planCatalog.map((p) => new Option(p.program + ' · ' + p.year, p.id)));
listProgram.value = planInfo(curriculum)?.id ?? 'se-2024';
const listCategory = byId('list-category');
let listLimit = 50;
let courseLists = [];
function selectLists() {
  courseLists = referenceLists(listProgram.value);
  listCategory.replaceChildren(...courseLists.map((l, i) => new Option(l.label, i)));
}
selectLists();
function renderCourseList() {
  const shared = courseLists[listCategory.selectedIndex];
  if (!shared) {
    byId('list-count').textContent = 'No course lists in this plan.';
    byId('list-courses').replaceChildren(); byId('list-more').hidden = true;
    byId('list-source').hidden = true; return;
  }
  byId('list-source').hidden = !shared.source;
  const listArchive = planInfo(listProgram.value).year >= 2026 ? archive2026 : archive2024;
  const query = flowCode(byId('list-search').value);
  const listName = (code) => listArchive[code]?.[0] ?? getCourse(code).name;
  const matches = shared.codes.filter((code) =>
    [code, listName(code), ...(getCourse(code).aliases ?? [])].some((value) => flowCode(value).includes(query)));
  byId('list-source').href = shared.source;
  byId('list-count').textContent = `${matches.length} eligible courses`;
  byId('list-courses').replaceChildren(...matches.slice(0, listLimit).map((code) => {
    const item = element('li', '', `${code} · ${listName(code)}`);
    const outcome = outcomeFor(code);
    if (outcome) item.append(' ', courseOutcomeBadge(outcome));
    const preference = coursePreferenceButton(code);
    if (preference) item.append(' ', preference);
    return item;
  }));
  byId('list-more').hidden = matches.length <= listLimit;
}
byId('engineering-lists').ontoggle = () => { if (byId('engineering-lists').open) renderCourseList(); };
for (const id of ['list-program', 'list-category', 'list-search']) {
  byId(id).oninput = () => { if (id === 'list-program') selectLists(); listLimit = 50; renderCourseList(); };
}
byId('list-more').onclick = () => { listLimit += 50; renderCourseList(); };

byId('hide-zero').checked = hideZero;
byId('hide-zero').onchange = (event) => { hideZero = event.target.checked; renderBoard(); savePlan(); };
const jumpYear = byId('jump-year');
function syncYearNavigation() {
  const viewport = board.parentElement;
  const left = viewport.getBoundingClientRect().left;
  const card = [...board.children].find((node) => node.dataset.term && node.getBoundingClientRect().right > left + 20);
  if (viewport.scrollLeft > 0 && viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 2) {
    jumpYear.selectedIndex = jumpYear.length - 1;
  } else if (card) jumpYear.value = termYear(card.dataset.term);
  byId('previous-year').disabled = viewport.scrollLeft < 2;
  byId('next-year').disabled = viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 2;
}
function scrollYear(year) {
  const target = board.querySelector(`[data-term^="${year}-"]`);
  if (target) board.parentElement.scrollLeft += target.getBoundingClientRect().left - board.parentElement.getBoundingClientRect().left - 12;
}
board.parentElement.addEventListener('scroll', syncYearNavigation, { passive: true });
jumpYear.onchange = () => scrollYear(jumpYear.value);
function stepYear(direction) {
  const years = [...jumpYear.options].map((option) => option.value);
  const edge = board.parentElement.getBoundingClientRect().left + 12;
  if (direction < 0) years.reverse();
  const year = years.find((value) => {
    const first = board.querySelector(`[data-term^="${value}-"]`);
    return (first.getBoundingClientRect().left - edge) * direction > 2;
  });
  if (year) scrollYear(year);
  else board.parentElement.scrollLeft = direction > 0 ? board.scrollWidth : 0;
}
byId('previous-year').onclick = () => stepYear(-1);
byId('next-year').onclick = () => stepYear(1);
new ResizeObserver(syncYearNavigation).observe(board.parentElement);
renderPlan();
function changeSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) return;
  autoSeed = seed;
  savePlan();
  scheduleAuto();
}
byId('prev-seed').onclick = () => changeSeed(autoSeed - 1);
byId('next-seed').onclick = () => changeSeed(autoSeed + 1);
byId('solver-seed').onchange = (event) => {
  if (event.target.reportValidity()) changeSeed(event.target.valueAsNumber);
};
const opinionCategory = byId('opinion-category');
opinionCategory.append(new Option('Suggested courses', 'suggested'), new Option('All my opinions', 'all'),
  ...requirements.rules.filter((rule) => rule.list && rule.source).map((rule) => new Option(rule.title, rule.id)));
opinionCategory.value = view.opinionCategory ?? 'suggested';
opinionCategory.addEventListener('change', () => {
  opinionLimit = 10;
  showOpinionList();
});
byId('more-opinions').addEventListener('click', () => {
  opinionLimit += 10;
  showOpinionList();
});
byId('open-opinions').addEventListener('click', () => {
  showOpinionList();
  opinionsDialog.showModal();
});
byId('close-opinions').addEventListener('click', () => opinionsDialog.close());

const scrollRegions = ['.board-scroll', '.sidebar', '#catalog-list', '#degree-course-list', '#prereq-list',
  '#favorites-list', '#request-list', '.solver-panel', '#solve-history', 'dialog[open] .detail-body', '.graph-scroll'];

function forEachScrollRegion(visit) {
  for (const selector of scrollRegions) {
    for (const node of document.querySelectorAll(selector)) {
      const key = node.classList.contains('detail-body') ? node.closest('dialog').id : selector;
      visit(node, key);
    }
  }
}

function scrollPositions() {
  const positions = {};
  forEachScrollRegion((node, key) => {
    if (node.scrollLeft || node.scrollTop) positions[key] = [node.scrollLeft, node.scrollTop];
  });
  if (window.scrollY) positions.page = [0, window.scrollY];
  return positions;
}

function currentView() {
  return {
    search: search.value, resultLimit, opinionCategory: opinionCategory.value, opinionLimit,
    collapsedSidebar: sidebarSections.filter((section) => !section.open).map((section) => section.id),
    profileThrough: profileThrough.value, rules: ruleViews, scroll: scrollPositions(),
    seedInput: byId('solver-seed').valueAsNumber === autoSeed ? undefined : byId('solver-seed').value,
    solverOfferingsOpen: byId('solver-offerings').open,
    onboarding: onboarding.draft(), degreeOpen: degreeDialog.open, opinionsOpen: opinionsDialog.open,
    outcome: outcomeDialog.open ? outcomeCode : null,
    course: dialog.open ? { code: selectedCode, attempt: selectedAttempt, graph: graphView, target: byId('target-term').value,
      offeringsOpen: byId('detail-offerings-history').open,
      request: dialogTrigger?.closest('.request-item')?.dataset.course } : null,
    edit: termEditor.open ? { term: termEdit.term.id, kind: termEdit.kind, noteIndex: termEdit.noteIndex,
      title: entryTitle.value, body: entryBody.value } : null,
  };
}

function flushView() {
  if (viewTimer === undefined || leavingCalendar) return;
  clearTimeout(viewTimer);
  viewTimer = undefined;
  try { calendars.saveView(currentView()); } catch { storageError(); }
}

function rememberView() {
  if (!restoringView && !leavingCalendar && viewTimer === undefined) viewTimer = setTimeout(flushView, 150);
}

function restoreView() {
  for (const section of sidebarSections) section.open = !view.collapsedSidebar?.includes(section.id);
  byId('solver-offerings').open = Boolean(view.solverOfferingsOpen);
  if (view.seedInput !== undefined) byId('solver-seed').value = view.seedInput;
  if (automaticPlanning && view.opinionsOpen) {
    showOpinionList();
    opinionsDialog.showModal();
  }
  if (view.degreeOpen) showDegreeRule();
  if (view.outcome && attempts.has(view.outcome)) showOutcomeMenu(view.outcome);
  if (view.course?.code) {
    const request = view.course.request && byId('request-list')
      .querySelector(`[data-course="${CSS.escape(view.course.request)}"] .request-course`);
    showCourse(view.course.attempt ?? view.course.code, request, false, view.course.graph, Boolean(view.course.attempt));
    byId('detail-offerings-history').open = Boolean(view.course.offeringsOpen);
    byId('target-term').value = view.course.target;
    renderPlacementOffering();
  }
  if (view.edit && termsById.has(view.edit.term)) {
    openTermEditor(termsById.get(view.edit.term), view.edit.kind, view.edit.noteIndex);
    entryTitle.value = view.edit.title;
    entryBody.value = view.edit.body;
  }
  if (view.onboarding || (!saved && !personal)) onboarding.open(view.onboarding);
  forEachScrollRegion((node, key) => {
    if (view.scroll?.[key]) node.scrollTo(...view.scroll[key]);
  });
  if (view.focusCurrentTerm) {
    const current = board.querySelector('[aria-current="date"]');
    if (current) board.parentElement.scrollLeft += current.getBoundingClientRect().left - board.parentElement.getBoundingClientRect().left - 12;
  }
  if (view.scroll?.page) window.scrollTo(...view.scroll.page);
  restoringView = false;
  if (view.focusCurrentTerm) rememberView();
}

// Keep frequent view changes out of the larger calendar and solver history snapshot.
for (const event of ['input', 'change', 'click', 'close', 'toggle', 'scroll']) {
  document.addEventListener(event, rememberView, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flushView(); });
window.addEventListener('pagehide', flushView);

function showCachedSolve(entry) {
  updateLockCutoff();
  const ids = lockedTermIds();
  // A saved solution can predate term locks or cross a term boundary while closed.
  // Freeze its visible placements and recompute any advice under today's locks.
  if (JSON.stringify(entry.result.lockedTerms ?? []) !== JSON.stringify(ids)) {
    for (const [code, id] of entry.result.suggestions) if (locked(id) && allowsOffering(courseCode(code), id)) holdSuggestion(code, id);
    saveEdit();
  } else if (!entry.inputs.automatic || entry.inputs.planningRevision !== planningRevision || entry.inputs.degreePlan !== curriculum
      || (entry.inputs.engineeringOption ?? '') !== engineeringOption
      || (entry.inputs.minor ?? '') !== minor || entry.inputs.offeringRevision !== offeringRevision || entry.inputs.catalogRevision !== catalogDate
      || JSON.stringify(entry.inputs.prerequisiteOverrides ?? {}) !== JSON.stringify(prerequisiteOverrides)
      || JSON.stringify(entry.inputs.equivalents ?? {}) !== JSON.stringify(equivalents)) {
    scheduleAuto();
  } else {
    autoResult = entry.result;
    renderPlan();
  }
}

function checkTermBoundary() {
  if (refreshLockDate()) saveEdit();
}
window.addEventListener('focus', checkTermBoundary);
function checkAtMidnight() {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  setTimeout(() => {
    checkTermBoundary();
    checkAtMidnight();
  }, midnight.getTime() - Date.now());
}
checkAtMidnight();
const restoredSolve = historyEntries[historyPoint];
const savedInputs = restoredSolve && { ...restoredSolve.inputs, engineeringOption: restoredSolve.inputs.engineeringOption ?? '',
  plan: readImportedPlan(restoredSolve.inputs, setup),
  termLocks: restoredSolve.inputs.termLocks ?? {}, equivalents };
renderPlanningMode();
if (automaticPlanning) {
  if (restoredSolve && JSON.stringify(savedInputs) === JSON.stringify(solveInputs())) {
    showCachedSolve(restoredSolve);
  } else if (saved || personal) scheduleAuto();
}
renderAutoStatus();
restoreView();
if (applyProfileUpdate || saved !== calendars.saved || (saved && !saved.yearRange) || (setup?.imported && !saved.equivalents)) savePlan();
if (published && !personal) {
  profileControls.hidden = false;
}
if (!personal && !published && !setup?.imported) {
  request('./api/profile-status').then(({ available }) => {
    profileControls.hidden = !available;
  }).catch(() => {});
}
