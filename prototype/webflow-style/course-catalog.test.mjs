import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scheduleRequested, solveAuto } from './auto-plan.mjs';
import { courseCredit, createTerms, isTermLocked, solverLockCutoff, terms } from './calendar.mjs';
import { calendarWithAliases, createCourseCatalog, formerCodes, indexCourseDependents } from './course-catalog.mjs';
import { curriculumFor, suggestedDegreePlan } from './curricula.mjs';
import { offeringStatus, ratingLabel } from './ratings.mjs';
import calendar from './calendar-courses-2026.json' with { type: 'json' };
import psychology from './psychology-courses.json' with { type: 'json' };
import historicalCalendar from './calendar-courses.json' with { type: 'json' };

const archive = calendarWithAliases(calendar);
const catalog = createCourseCatalog(archive, psychology.courses, psychology.details['2026']);

test('a blank Software Engineering calendar can solve from its historical entry term', () => {
  const profile = { faculty: 'Engineering', major: 'Software Engineering', program: 'Software Engineering, Honours', startTerm: '2023-fall' };
  const degree = suggestedDegreePlan(profile, 2023);
  assert.equal(degree.id, 'se-2024');
  const setup = { curriculum: degree.id, entryYear: 2023, currentTerm: '2026-fall', profile };
  const timeline = createTerms({ start: 2023, end: 2028 }, setup);
  const cutoff = solverLockCutoff(setup, new Date(2026, 11, 3));
  const lockedTerms = timeline.filter(({ id }) => isTermLocked(id, {}, cutoff)).map(({ id }) => id);
  const historical = calendarWithAliases(historicalCalendar);
  const courseCatalog = createCourseCatalog(historical, psychology.courses, psychology.details['2024']);
  const requirements = curriculumFor(degree.id);
  const result = solveAuto({
    timeline, lockedTerms, activeTerms: timeline.map(({ id }) => id),
    targets: Object.fromEntries(timeline.map(({ id, target }) => [id, target])),
    plan: Object.fromEntries(timeline.map(({ id }) => [id, []])),
    requirements, archive: historical, formerCodes, equivalents: { ...formerCodes, ...requirements.equivalents },
    groups: Object.fromEntries([...courseCatalog].filter(([, course]) => course.groups).map(([code, course]) => [code, course.groups])),
    disabled: ['demo-course'], preferences: { 'ENGL 109': 'required' },
  });
  assert.deepEqual(result.unmet, []);
  assert.equal(result.fits, true);
  assert.equal(result.suggestions.find(([code]) => code === 'CS 137')?.[1], '2023-fall');
  assert.ok(result.suggestions.some(([code]) => code === 'ENGL 109'));
});

test('renamed courses share rating evidence and use the same calendar credit', () => {
  const course = catalog.get('MSE 343');
  assert.ok(course.aliases.includes('MSCI 343'));
  assert.equal(courseCredit(archive, 'MSCI 343', formerCodes), courseCredit(archive, 'MSE 343'));
  assert.equal(archive['MSCI 343'][1], archive['MSE 343'][1]);
  assert.equal(ratingLabel('MSCI 343', true), '21 ratings · 67% liked · 75% useful · 84% easy');
  assert.equal(ratingLabel('MSE 343', true), ratingLabel('MSCI 343', true));
});

test('Schedule for Me uses an imported prerequisite without inferring an offering', () => {
  const code = 'PMATH 446';
  const prerequisite = 'PMATH 348';
  const course = catalog.get(code);
  const prior = '2026-winter';
  const target = '2026-spring';
  assert.deepEqual(course.groups, [{ count: 1, options: [prerequisite] }]);
  assert.equal(offeringStatus(code, target), 'unknown');
  assert.equal(offeringStatus('PSYCH 626', target), 'unknown');
  const inputs = {
    plan: { [prior]: [], [target]: [] }, timeline: terms, activeTerms: [target],
    targets: { [prior]: 1, [target]: 1 }, preferences: { [code]: 'required' },
    groups: { [code]: course.groups }, archive,
    requirements: { rules: [], outOfSequence: [] },
  };
  assert.deepEqual(scheduleRequested(inputs), { missing: [code], placements: [] });
  assert.deepEqual(scheduleRequested({
    ...inputs, plan: { ...inputs.plan, [prior]: [prerequisite] }, outcomes: { [prerequisite]: 'passed' },
  }), { missing: [], placements: [[code, target]] });
});

test('linked references preserve complex prerequisites for manual review', () => {
  const course = catalog.get('CS 241E');
  assert.match(course.record.prereqs, /85%/);
  assert.ok(course.references.includes('CS 136L'));
  assert.equal(course.groups, undefined);
  assert.equal(course.manualReview, true);
  assert.equal(catalog.get('CS 241').groups, undefined);
  assert.deepEqual(catalog.get('ECE 240').record.coreqCodes, ['ECE 205', 'MATH 211', 'MATH 213']);
});

test('direct dependents distinguish prerequisite types and preserve effective terms', () => {
  const index = indexCourseDependents(catalog);
  const dependent = (prerequisite, code) => index.get(prerequisite)?.find((entry) => entry.code === code);
  assert.equal(dependent('CS 137', 'CS 138').role, 'required');
  assert.equal(dependent('CS 370', 'CS 488').role, 'option');
  assert.equal(dependent('PSYCH 230', 'PSYCH 330').role, 'option');
  assert.equal(dependent('CS 136L', 'CS 241').role, 'reference');
  assert.equal(dependent('CS 137', 'MSE 343').role, 'option');
  assert.equal(dependent('CS 137', 'MSCI 343'), undefined);
  assert.equal(dependent('ECE 205', 'ECE 240'), undefined);
  assert.deepEqual(dependent('ECE 358', 'ECE 409'), {
    code: 'ECE 409', role: undefined, priorRole: 'required', effectiveTerm: '2025-fall',
  });
});

test('both solvers reject ECE 358 in the same or a later term when it is a prerequisite', () => {
  for (const [code, target] of [['ECE 409', '2025-winter'], ['ECE 416', '2025-winter']]) {
    const groups = { [code]: catalog.get(code).groups };
    for (const prerequisiteTerm of ['2024-fall', target, '2025-spring']) {
      const plan = { [target]: [code] };
      (plan[prerequisiteTerm] ??= []).push('ECE 358');
      const input = {
        plan, timeline: terms, activeTerms: [target], targets: { [target]: 2, [prerequisiteTerm]: 2 },
        preferences: { [code]: 'required' }, groups, archive, requirements: { rules: [], outOfSequence: [] },
      };
      const fits = prerequisiteTerm === '2024-fall';
      const result = solveAuto(input);
      assert.equal(result.fits, fits, `${code} with ECE 358 in ${prerequisiteTerm}`);
      if (!fits) assert.match(result.issues.join('\n'), new RegExp(`${code}.*ECE 358.*earlier term`));
      assert.deepEqual(scheduleRequested(input).missing, fits ? [] : [code]);
    }
  }
});

test('ECE 409 can be planned alongside ECE 358 from the Fall 2025 requisite change', () => {
  const term = '2025-fall';
  const input = {
    plan: { [term]: ['ECE 409', 'ECE 358'] }, timeline: terms, activeTerms: [term], targets: { [term]: 2 },
    preferences: { 'ECE 409': 'required' }, groups: { 'ECE 409': catalog.get('ECE 409').groups },
    archive, requirements: { rules: [], outOfSequence: [] },
  };
  assert.equal(solveAuto(input).fits, true);
  assert.deepEqual(scheduleRequested(input).missing, []);
});
