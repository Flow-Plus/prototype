import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTerms } from './calendar.mjs';
import { addPsychologyMinor, curriculumFor, engineeringLists } from './curricula.mjs';
import { evaluateDegree } from './degree.mjs';
import archive from './calendar-courses-2026.json' with { type: 'json' };

const range = { start: 2026, end: 2031 };
const timeline = (curriculum, stream) => createTerms(range, { entryYear: 2026, curriculum, stream });
const report = (requirements, planned, terms) => new Map(evaluateDegree(requirements, archive, new Map(planned), { timeline: terms })
  .rules.map((rule) => [rule.id, rule]));

test('2026 programs use their published course placements and stream sequences', () => {
  const se = curriculumFor('se-2026');
  assert.ok(se.coreByLevel['1B'].includes('ECE 192'));
  assert.ok(se.coreByLevel['3A'].includes('SE 464'));
  assert.ok(!curriculumFor('se-2024').coreByLevel['1B'].includes('ECE 192'));
  const term = (program, stream, level) => timeline(program, stream).find((t) => t.level === level);
  assert.equal(term('se-2026', '8X', '4A').id, '2030-fall');
  assert.equal(term('se-2026', '8Y', '4A').id, '2030-winter');
  assert.equal(term('ce-2026', '4F', '1B').id, '2027-spring');
  assert.equal(term('ce-2026', '8', '1B').id, '2027-winter');
  assert.equal(term('ce-2026', '8', '3B').target, 5);
});

test('List C expands subjects with unit, List D, exclusion and major-specific communication filters', () => {
  const archived = engineeringLists('se-2024');
  assert.ok(archived.C.includes('PSYCH 330'));
  assert.ok(!archived.C.includes('CLAS 390'));
  const se = engineeringLists('se-2026');
  const ce = engineeringLists('ce-2026');
  assert.ok(se.A.includes('CS 492'));
  assert.ok(se.B.includes('MSE 261'));
  assert.ok(se.C.includes('PSYCH 330'));
  assert.ok(se.D.includes('COMMST 100'));
  assert.ok(!se.C.includes('COMMST 100'));
  assert.ok(!se.C.includes('ECON 211'));
  assert.ok(!se.C.includes('ENGL 109'));
  assert.ok(se.C.includes('ENGL 192'));
  assert.ok(!ce.C.includes('ENGL 192'));
});

test('CE requires separate CSE credits and places its first technical electives in 3B', () => {
  const ce = curriculumFor('ce-2026');
  const terms = timeline('ce-2026', '8');
  const list1 = ce.lists['te-1'][0][0];
  const placed = [['PSYCH 330', '2030-winter'], ['CS 492', '2030-spring'], [list1, '2030-spring'], ['PD 22', '2030-winter']];
  const checked = report(ce, placed, terms);
  assert.equal(checked.get('cse-c').current + checked.get('cse-acd').current, 2);
  assert.equal(checked.get('te-1').current, 0);
  assert.equal(checked.get('ethics').met, true);
  placed[2][1] = terms.find((t) => t.level === '3B').id;
  assert.equal(report(ce, placed, terms).get('te-1').current, 1);
});

test('the psychology minor shares credit with the major and keeps distinct courses within the minor', () => {
  const requirements = addPsychologyMinor(curriculumFor('ce-2026'), archive, 'psych-2026');
  const codes = ['PSYCH 101', 'PSYCH 101R', 'PSYCH 207', 'PSYCH 211', 'PSYCH 253', 'PSYCH 330', 'PSYCH 307', 'PSYCH 230', 'PSYCH 232'];
  const checked = report(requirements, codes.map((c) => [c, '2030-winter']), timeline('ce-2026'));
  assert.equal(checked.get('psych-total').current, 4);
  assert.ok([...checked.values()].filter((r) => r.type === 'minor').every((r) => r.met));
  assert.equal(checked.get('cse-c').met, true);
  const missing = report(requirements, codes.filter((c) => c !== 'PSYCH 307' && c !== 'PSYCH 207').map((c) => [c, '2030-winter']), timeline('ce-2026'));
  assert.equal(missing.get('psych-anchor').met, false);
  assert.equal(missing.get('psych-upper').current, 0.5);
  assert.equal(missing.get('psych-total').current, 3);
});
