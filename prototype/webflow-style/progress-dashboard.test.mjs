import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateDegree } from './degree.mjs';
import { degreeProgress } from './progress-dashboard.mjs';

const requirements = {
  equivalents: { 'CS 137E': 'CS 137' },
  lists: { elective: [['PSYCH 101']] },
  rules: [
    { id: 'core', type: 'required', codes: ['CS 137', 'MATH 117'] },
    { id: 'elective', type: 'elective', list: 'elective', count: 1 },
    { id: 'units', type: 'academicUnits', count: 1.5 },
  ],
};
const archive = {
  'CS 137': ['Programming', 0.5, 'cs137'],
  'MATH 117': ['Calculus', 0.5, 'math117'],
  'PSYCH 101': ['Psychology', 0.5, 'psych101'],
  'ENGL 109': ['Writing', 0.5, 'engl109'],
  'PD 19': ['Workplace skills', 0.5, 'pd19'],
};
const timeline = [
  { id: '2024-winter', target: 2 }, { id: '2024-spring', target: 0 }, { id: '2024-fall', target: 0 },
  { id: '2025-winter', target: 2 },
];
const targets = { '2024-winter': 2, '2025-winter': 2 };

function progress(scheduled, outcomes = {}, extra = {}) {
  const { disabledRules, ...options } = extra;
  const counted = new Map([...scheduled].filter(([code]) => outcomes[code] !== 'failed'));
  return degreeProgress({ requirements, archive, scheduled, outcomes, timeline, targets, disabledRules,
    report: evaluateDegree(requirements, archive, counted, { disabledRules }), ...options });
}

test('a complete projection counts distinct passed degree courses and keeps planned progress separate', () => {
  const scheduled = new Map([
    ['CS 137', '2024-winter'], ['CS 137E', '2024-winter'], ['MATH 117', '2025-winter'],
    ['PSYCH 101', '2025-winter'], ['ENGL 109', '2025-winter'], ['PD 19', '2024-winter'],
  ]);
  const result = progress(scheduled, { 'CS 137': 'passed', 'CS 137E': 'passed', 'ENGL 109': 'passed', 'PD 19': 'passed', 'PSYCH 101': 'enrolled' });
  assert.deepEqual(result.courses, { total: 3, passed: 1, left: 2, percent: 33, estimated: false });
  assert.deepEqual(result.requirements, { total: 3, earned: 0, projected: 3, updating: false });
  assert.deepEqual(result.rules.find(({ id }) => id === 'core'), {
    id: 'core', title: undefined, target: 2, planned: 2, earned: 1,
  });
});

test('a partial plan estimates the course load and excludes failed courses and disabled rules', () => {
  const scheduled = new Map([['CS 137', '2024-winter'], ['MATH 117', '2024-winter'], ['PSYCH 101', '2025-winter']]);
  const result = progress(scheduled, { 'CS 137': 'passed', 'MATH 117': 'failed', 'PSYCH 101': 'enrolled' },
    { disabledRules: new Set(['elective']) });
  assert.deepEqual(result.courses, { total: 4, passed: 1, left: 3, percent: 25, estimated: true });
  assert.deepEqual(result.requirements, { total: 2, earned: 0, projected: 0, updating: false });
  assert.deepEqual(result.rules.map(({ id }) => id), ['core', 'units']);
});

test('meeting the course load estimate cannot hide an outstanding required course', () => {
  const scheduled = new Map([['CS 137', '2024-winter'], ['PSYCH 101', '2024-winter'], ['ENGL 109', '2024-winter']]);
  const result = progress(scheduled, { 'CS 137': 'passed', 'PSYCH 101': 'passed', 'ENGL 109': 'passed' },
    { timeline: [{ id: '2024-winter', target: 3 }] });
  assert.deepEqual(result.courses, { total: 4, passed: 3, left: 1, percent: 75, estimated: true });
});

test('time progress spans calendar breaks and ends after the final study term', () => {
  const atDate = (today) => progress(new Map(), {}, { entryTerm: '2024-winter', today }).time;
  const midway = atDate(new Date(2024, 8, 1));
  assert.deepEqual([midway.start, midway.end, midway.percent], ['2024-winter', '2025-winter', 50]);
  assert.equal(atDate(new Date(2023, 11, 1)).percent, 0);
  assert.equal(atDate(new Date(2025, 0, 1)).percent, 75);
  assert.equal(atDate(new Date(2025, 4, 1)).percent, 100);
});
