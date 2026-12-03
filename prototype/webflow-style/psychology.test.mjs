import test from 'node:test';
import assert from 'node:assert/strict';
import archived from './calendar-courses.json' with { type: 'json' };
import current from './calendar-courses-2026.json' with { type: 'json' };
import { createTerms } from './calendar.mjs';
import { curriculumFor, planCatalog } from './curricula.mjs';
import { evaluateDegree } from './degree.mjs';
import { offeringStatus } from './ratings.mjs';
import { inferSequence, sequenceTargets, startCalendar } from './transcript.mjs';

for (const p of planCatalog.filter((p) => p.sample)) {
  test(p.program + ' ' + p.year + ' manual sample and empty calendar', () => {
    const range = { start: p.year, end: p.year + p.years };
    const profile = { startTerm: p.year + '-fall', program: p.program };
    const sequence = inferSequence(range, p.year, [], [], p.id, undefined, profile);
    const timeline = createTerms(range, { levels: sequence, curriculum: p.id, entryYear: p.year, profile });
    const options = { range, entryYear: p.year, sequence, profile, targets: sequenceTargets(timeline, []), currentTerm: profile.startTerm, curriculum: p.id };
    const data = startCalendar({ ...options, sample: true });
    const archive = p.year === 2024 ? archived : current;
    const courses = new Map(Object.entries(data.plan).flatMap(([term, codes]) => codes.map((c) => [c, term])));
    assert.equal(Object.keys(sequence).length, 2 * p.years);
    assert.equal(timeline.some((t) => t.work), false);
    assert.deepEqual(data.outcomes, {});
    assert.ok([...courses.keys()].every((code) => archive[code]));
    const report = evaluateDegree(curriculumFor(p.id), archive, courses, { timeline });
    assert.deepEqual(report.rules.filter((r) => !r.met).map((r) => r.id), []);
    courses.delete('PSYCH 291');
    assert.ok(evaluateDegree(curriculumFor(p.id), archive, courses, { timeline }).percent < 100);
    assert.deepEqual(Object.values(startCalendar(options).plan).flat(), []);
  });
}

test('Arts breadth assigns a cross-list once and caps Social Sciences by subject', () => {
  const courses = ['PACS 203', 'HIST 232', 'PSYCH 101', 'PSYCH 207', 'PSYCH 211', 'ARTS 130', 'ARTS 140'];
  const rules = evaluateDegree(curriculumFor('psych-ba-honours-2024'), archived, new Map(courses.map((c) => [c, '2024-fall']))).rules;
  const progress = (id) => rules.find((r) => r.id === id).current;
  assert.equal(progress('breadth-1') + progress('breadth-4'), 0.5);
  assert.equal(progress('breadth-3'), 1);
  assert.equal(progress('arts-first'), 2);
});

test('Science block excludes fixed and separately allocated biology credit and caps first-year lectures', () => {
  const codes = ['BIOL 130', 'BIOL 150', 'EARTH 121', 'EARTH 122', 'PHYS 111', 'PHYS 112'];
  const rules = evaluateDegree(curriculumFor('psych-bsc-honours-2024'), archived, new Map(codes.map((c) => [c, '2024-fall']))).rules;
  assert.equal(rules.find((r) => r.id === 'biology').current, 1);
  assert.equal(rules.find((r) => r.id === 'science-pool').current, 1.5);
});

test('PSYCH timetable distinguishes published sections from courses absent that term', () => {
  assert.equal(offeringStatus('PSYCH 230', '2026-fall'), 'listed');
  assert.equal(offeringStatus('PSYCH 230', '2027-winter'), 'unlisted');
});

test('Honours co-op follows the faculty sequence and keeps the first spring off', () => {
  const terms = createTerms({ start: 2024, end: 2029 }, { entryYear: 2024, curriculum: 'psych-bsc-honours-2024', stream: 'Co-op' });
  assert.deepEqual(terms.filter((t) => t.work).map((t) => t.id),
    ['2026-spring', '2027-winter', '2027-fall', '2028-spring', '2028-fall']);
  assert.equal(terms.find((t) => t.level === '4B').id, '2029-winter');
});
