import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleRequested, solveAuto } from './auto-plan.mjs';
import { sampleCatalog, termOrder, terms } from './calendar.mjs';
import { evaluateDegree } from './degree.mjs';
import { prerequisiteKey } from './model.mjs';
import { allowsOffering, offeringEvidence, offeringStatus, offerings } from './ratings.mjs';
import requirements from './degree-requirements.json' with { type: 'json' };
import archive from './calendar-courses.json' with { type: 'json' };

function inputs(overrides = {}) {
  return {
    plan: Object.fromEntries(terms.map(({ id }) => [id, []])),
    timeline: terms,
    activeTerms: terms.map(({ id }) => id),
    targets: Object.fromEntries(terms.map(({ id, target }) => [id, target])),
    groups: Object.fromEntries([...sampleCatalog].map(([code, course]) => [code, course.groups])),
    requirements,
    archive,
    ...overrides,
  };
}

test('a blank auto plan meets every enabled rule and fits the academic term targets', () => {
  const data = inputs();
  const progress = [];
  const result = solveAuto(data, (value) => progress.push(value));
  assert.equal(result.suggestions.length, 44);
  assert.deepEqual(result.issues, []);
  assert.equal(progress.at(-1), 1);
  const schedule = new Map(result.suggestions);
  for (const [code, id] of schedule) assert.ok(allowsOffering(code, id), `${code} in ${id}`);
  assert.equal(evaluateDegree(requirements, archive, schedule).percent, 100);
  for (const { id, level, target } of terms) {
    assert.ok(result.suggestions.filter(([, term]) => term === id).length <= target);
    for (const code of requirements.coreByLevel[level] ?? []) assert.equal(schedule.get(code), id);
  }
});

test('must-take courses get prerequisites and banned alternatives stay out of the plan', () => {
  const result = solveAuto(inputs({ preferences: { 'CS 488': 'required', 'CS 371': 'banned', 'CS 370': 'interested' } }));
  const schedule = new Map(result.suggestions);
  assert.equal(result.met, result.total);
  assert.equal(schedule.has('CS 371'), false);
  assert.ok(termOrder(schedule.get('CS 370')) < termOrder(schedule.get('CS 488')));
  assert.deepEqual(result.unscheduled, {});
  assert.equal(result.suggestions.length, 44);
});

test('a prerequisite override satisfies only its course and prerequisite group in both solvers', () => {
  const choice = { count: 1, options: ['CS 145', 'CS 135'] };
  const previous = '2026-fall';
  const target = '2027-winter';
  const data = inputs({
    plan: { [previous]: ['CS 137'], [target]: [] },
    targets: { [previous]: 1, [target]: 2 },
    activeTerms: [target], lockedTerms: [previous], outcomes: { 'CS 137': 'passed' },
    disabled: requirements.rules.map(({ id }) => id),
    groups: { 'CS 138': [choice, { count: 1, options: ['CS 137'] }], 'CS 136': [choice] },
    preferences: { 'CS 138': 'required' },
  });
  const prerequisiteOverrides = { 'CS 138': [prerequisiteKey({ ...choice, options: ['CS 135', 'CS 145'] })] };
  for (const solve of [scheduleRequested, solveAuto]) {
    const placements = (overrides) => {
      const result = solve({ ...data, ...overrides });
      return result.placements ?? result.suggestions;
    };
    assert.deepEqual(placements({}), []);
    assert.deepEqual(placements({ prerequisiteOverrides }), [['CS 138', target]]);
    assert.deepEqual(placements({ prerequisiteOverrides, plan: { [previous]: [], [target]: [] } }), []);
    assert.deepEqual(placements({ prerequisiteOverrides, preferences: { 'CS 136': 'required' } }), []);
  }
});

test('historical offering records are chronological, with listed terms taking precedence over projections', () => {
  assert.equal(offerings.size, 35);
  for (const { history, upcoming } of offerings.values()) {
    const orders = [...history, ...upcoming].map(termOrder);
    assert.ok(history.length > 0);
    assert.deepEqual(orders, [...new Set(orders)].sort((a, b) => a - b));
  }
  assert.equal(offeringStatus('CS 448', '2026-winter'), 'listed');
  assert.equal(offeringStatus('CS 448', '2027-winter'), 'unlisted');
  assert.equal(offeringStatus('CS 448', '2028-winter'), 'projected');
  assert.equal(offeringStatus('CS 488', '2027-winter'), 'listed');
  assert.equal(offeringStatus('CS 488', '2027-spring'), 'projected');
  assert.equal(offeringStatus('CS 488', '2027-fall'), 'off-season');
  assert.equal(offeringStatus('ANTH 106', '2029-fall'), 'projected');
  assert.equal(offeringStatus('ANTH 106', '2029-spring'), 'off-season');
  assert.equal(offeringStatus('CS 241E', '2027-spring'), 'unknown');
});

test('OfCourse treats online, on-campus, and combined projections as available', () => {
  assert.equal(offeringStatus('AFM 101', '2027-winter'), 'odyssey-projected'); // O
  assert.equal(offeringStatus('ACTSC 446', '2027-winter'), 'odyssey-projected'); // C
  assert.equal(offeringStatus('AFM 101', '2027-fall'), 'odyssey-projected'); // C/O
  assert.equal(offeringStatus('ACTSC 446', '2027-spring'), 'odyssey-unavailable');
  assert.equal(offeringStatus('CS 432', '2027-spring'), 'odyssey-unavailable');
  assert.equal(offeringStatus('AFM 101', '2026-spring'), 'unknown');
  assert.equal(offeringStatus('AFM 101', '2031-winter'), 'unknown');
  assert.equal(offeringStatus('SE 350', '2027-spring'), 'unknown');
  assert.equal(offeringStatus('ECON 101', '2027-winter'), 'listed');
  assert.equal(offeringStatus('CS 371', '2027-fall'), 'odyssey-unavailable');
});

test('offering labels distinguish listings, forecasts, unknowns, and unavailable terms', () => {
  assert.equal(offeringEvidence('ECON 101', '2027-winter').tone, 'listed');
  assert.equal(offeringEvidence('PSYCH 101', '2027-spring').label, 'Preliminary listing');
  assert.equal(offeringEvidence('AFM 101', '2027-winter').label, 'OfCourse forecast');
  assert.equal(offeringEvidence('CS 448', '2028-winter').label, 'Seasonal forecast');
  assert.equal(offeringEvidence('SE 350', '2027-spring').tone, 'unknown');
  assert.match(offeringEvidence('CS 241E', '2027-spring').detail, /give no offering information/);
  assert.equal(offeringEvidence('ACTSC 446', '2027-spring').tone, 'unavailable');
  assert.ok(allowsOffering('SE 350', '2027-spring'));
  assert.equal(allowsOffering('ACTSC 446', '2027-spring'), false);
});

test('both solvers use OfCourse when choosing a term for a requested course', () => {
  const data = inputs({
    activeTerms: ['2027-spring', '2027-winter'],
    targets: { '2027-spring': 1, '2027-winter': 1 },
    preferences: { 'ACTSC 446': 'required' },
    disabled: requirements.rules.map(({ id }) => id),
  });
  assert.deepEqual(solveAuto(data).suggestions, [['ACTSC 446', '2027-winter']]);
  assert.deepEqual(scheduleRequested(data).placements, [['ACTSC 446', '2027-winter']]);
  const onlySpring = { ...data, activeTerms: ['2027-spring'] };
  assert.match(solveAuto(onlySpring).unscheduled['ACTSC 446'], /OfCourse/);
  assert.deepEqual(scheduleRequested(onlySpring).missing, ['ACTSC 446']);
});

test('must-takes and their prerequisites need compatible offering seasons', () => {
  const data = inputs({ activeTerms: ['2027-spring', '2027-fall', '2028-winter'],
    targets: { '2027-spring': 2, '2027-fall': 2, '2028-winter': 1 },
    preferences: { 'CS 448': 'required' }, groups: { 'CS 448': [{ options: ['BIOL 110'], count: 1 }] },
    disabled: requirements.rules.map(({ id }) => id) });
  assert.deepEqual(new Map(solveAuto(data).suggestions), new Map([['BIOL 110', '2027-fall'], ['CS 448', '2028-winter']]));
  const failed = solveAuto({ ...data, activeTerms: ['2027-spring', '2027-fall'] });
  assert.equal(failed.fits, false);
  assert.deepEqual(failed.suggestions, []);
  assert.deepEqual(failed.alternatives, []);
  assert.match(failed.unscheduled['CS 448'], /offering.*Winter/);
  assert.equal(solveAuto({ ...data, lockedTerms: ['2027-fall'] }).fits, false);
});

test('a manual off-season pin stays put and blocks the solve, while a recorded enrollment stands', () => {
  const data = inputs({ plan: { '2027-spring': ['BIOL 110'] }, targets: { '2027-spring': 1 },
    disabled: requirements.rules.map(({ id }) => id) });
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.match(result.issues.join(' '), /BIOL 110 is pinned.*Spring 2027.*Fall/);
  assert.deepEqual(result.alternatives, []);
  assert.deepEqual(data.plan['2027-spring'], ['BIOL 110']);
  assert.equal(solveAuto({ ...data, outcomes: { 'BIOL 110': 'enrolled' } }).fits, true);
});

test('a locked CS 241E satisfies the CS 241 prerequisite for CS 348', () => {
  const data = inputs({ plan: { '2024-fall': ['CS 241E'], '2025-spring': [] },
    activeTerms: ['2024-fall', '2025-spring'], lockedTerms: ['2024-fall'],
    targets: { '2024-fall': 1, '2025-spring': 1 }, outcomes: { 'CS 241E': 'passed' },
    preferences: { 'CS 348': 'required' }, disabled: requirements.rules.map(({ id }) => id) });
  assert.deepEqual(solveAuto(data).suggestions, [['CS 348', '2025-spring']]);
  const both = { ...data, plan: { ...data.plan, '2024-spring': ['CS 241'] },
    targets: { ...data.targets, '2024-spring': 1 }, outcomes: { 'CS 241E': 'passed', 'CS 241': 'failed' } };
  assert.deepEqual(solveAuto(both).suggestions, [['CS 348', '2025-spring']]);
  const failed = solveAuto({ ...data, outcomes: { 'CS 241E': 'failed' } });
  assert.equal(failed.fits, false);
});

test('Auto moves a required course when its suggested term cannot hold the full course set', () => {
  const data = inputs();
  const result = solveAuto({ ...data, targets: { ...data.targets, '2026-fall': 4, '2027-spring': 7 } });
  const schedule = new Map(result.suggestions);
  const rule = evaluateDegree(requirements, archive, schedule).rules.find(({ id }) => id === 'core-3b');
  assert.equal(rule.met, true);
  const elsewhere = rule.matched.filter((code) => schedule.get(code) !== '2026-fall');
  assert.equal(elsewhere.length, 1);
  assert.ok(['SE 390', 'SE 464'].includes(elsewhere[0]));
});

test('both solvers accept an open term with capacity when the suggested term is locked', () => {
  const expected = '2023-fall';
  const available = '2024-spring';
  const data = inputs({
    plan: { [expected]: [], [available]: [] },
    activeTerms: [expected, available], lockedTerms: [expected], targets: { [expected]: 1, [available]: 1 },
    preferences: { 'CS 137': 'required' },
    requirements: { ...requirements, rules: [{ id: 'programming', type: 'required', level: '1A', codes: ['CS 137'] }] },
  });
  assert.deepEqual(solveAuto(data).suggestions, [['CS 137', available]]);
  assert.deepEqual(scheduleRequested(data).placements, [['CS 137', available]]);
});

test('an incomplete plan explains when locks or course targets leave no free slots', () => {
  const term = '2023-fall';
  const data = inputs({
    activeTerms: [term], targets: { [term]: 1 }, plan: { [term]: ['MATH 117'] },
    requirements: { ...requirements, rules: [{ id: 'programming', title: 'Programming', type: 'required', codes: ['CS 137'] }] },
  });
  const locked = solveAuto({ ...data, lockedTerms: [term] });
  assert.deepEqual(locked.unmet, ['Programming']);
  assert.match(locked.issues.join(' '), /no unlocked terms available/);
  assert.deepEqual(locked.alternatives, []);
  const full = solveAuto(data);
  assert.deepEqual(full.unmet, ['Programming']);
  assert.match(full.issues.join(' '), /no free course slots in unlocked terms/);
  assert.deepEqual(full.alternatives, [{ [term]: 2 }]);
  assert.equal(solveAuto({ ...data, targets: full.alternatives[0] }).fits, true);
});

test('opinions break ties without adding courses and seeds can change the proposed plan', () => {
  const options = inputs({ preferences: { 'EARTH 121': 'interested', 'BIOL 110': 'dislike' } });
  const first = solveAuto(options);
  const second = solveAuto({ ...options, seed: 1 });
  for (const result of [first, second]) {
    const codes = new Set(result.suggestions.map(([code]) => code));
    assert.equal(result.suggestions.length, 44);
    assert.ok(codes.has('EARTH 121'));
    assert.ok(!codes.has('BIOL 110'));
  }
  assert.notDeepEqual(new Map(first.suggestions), new Map(second.suggestions));
});

test('impossible constraints keep pinned attempts and explain unplaced requests', () => {
  const plan = inputs().plan;
  plan['2023-fall'].push('CS 137');
  const data = inputs({
    plan,
    targets: Object.fromEntries(terms.map(({ id }) => [id, 0])),
    outcomes: { 'CS 137': 'failed' },
    preferences: { 'CS 137': 'required', 'CS 488': 'required' },
  });
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(plan['2023-fall'], ['CS 137']);
  assert.deepEqual(result.suggestions, []);
  assert.match(result.unscheduled['CS 137'], /failed attempt/);
  assert.ok(result.unscheduled['CS 488']);
  assert.match(result.issues[0], /pinned classes/);
});

test('automatic planning recovers a failed requirement in a valid later term', () => {
  const failedTerm = '2024-winter';
  const course = 'CS 137';
  const plan = inputs().plan;
  plan[failedTerm].push(course);
  const required = { id: 'required-retake', type: 'required', title: 'Required class', codes: [course] };
  const data = inputs({ plan, groups: {}, outcomes: { [course]: 'failed' },
    requirements: { ...requirements, rules: [required] },
    activeTerms: ['2023-fall', '2024-winter', '2024-fall'], lockedTerms: ['2024-winter'],
  });
  const result = solveAuto(data);
  assert.equal(result.fits, true);
  assert.deepEqual(result.suggestions, [['CS 137#2', '2024-fall']]);
  assert.deepEqual(plan[failedTerm], [course]);
  assert.deepEqual(solveAuto({ ...data, disabled: [required.id] }).suggestions, []);
  const recovered = { ...plan, '2024-fall': ['CS 137#2'] };
  assert.deepEqual(solveAuto({ ...data, plan: recovered, outcomes: { [course]: 'failed', 'CS 137#2': 'passed' } }).suggestions, []);
});

test('a failed elective is not requested again when another course fills its requirement', () => {
  const plan = inputs().plan;
  plan['2023-fall'].push('EARTH 121');
  plan['2024-fall'].push('BIOL 110');
  const science = { id: 'science', title: 'Science', type: 'elective', list: 'science', count: 1 };
  const result = solveAuto(inputs({ plan, groups: {}, outcomes: { 'EARTH 121': 'failed', 'BIOL 110': 'passed' },
    requirements: { ...requirements, rules: [science], lists: { science: [['EARTH 121'], ['BIOL 110']] } },
  }));
  assert.equal(result.fits, true);
  assert.deepEqual(result.suggestions, []);
});

test('an overloaded manual calendar fails atomically and suggests a verified single-target repair', () => {
  const data = inputs();
  data.plan['2023-fall'] = [...requirements.coreByLevel['1A']];
  data.targets['2023-fall'] = 5;
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(result.suggestions, []);
  assert.deepEqual(result.alternatives, [{ '2023-fall': 6 }]);
  assert.equal(solveAuto({ ...data, targets: { ...data.targets, ...result.alternatives[0] } }).fits, true);
  assert.equal(data.targets['2023-fall'], 5);
  assert.equal(data.plan['2023-fall'].length, 6);
});

test('no partial electives appear if a must-take cannot fit even with every degree rule disabled', () => {
  const data = inputs({ preferences: { 'CS 488': 'required' }, disabled: requirements.rules.map((rule) => rule.id) });
  data.activeTerms = ['2023-fall'];
  data.targets = { '2023-fall': 1 };
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(result.suggestions, []);
  assert.ok(result.unscheduled['CS 488']);
});

test('electives prefer the most rated eligible option, with reproducible placements for a seed', () => {
  const data = inputs({ disabled: requirements.rules.filter(({ id }) => id !== 'mechanics').map(({ id }) => id) });
  const first = solveAuto(data);
  assert.equal(first.fits, true);
  assert.deepEqual(first.suggestions.map(([code]) => code), ['ECE 105']);
  assert.deepEqual(solveAuto(data).suggestions, first.suggestions);
  const springOnly = solveAuto({ ...data, activeTerms: ['2027-spring'] });
  assert.equal(springOnly.fits, true);
  assert.equal(springOnly.suggestions.length, 1);
  assert.ok(['ECE 105', 'PHYS 115'].includes(springOnly.suggestions[0][0]));
  assert.equal(springOnly.suggestions[0][1], '2027-spring');
});

test('notes alone cannot exceed a positive term target during a solve', () => {
  const data = inputs({ disabled: requirements.rules.map((rule) => rule.id), notes: { '2023-fall': 3 } });
  data.targets['2023-fall'] = 2;
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(result.alternatives, [{ '2023-fall': 3 }]);
});

test('a verified alternative can open an additional term while leaving its target at zero', () => {
  const timeline = terms.filter(({ id }) => ['2023-fall', '2024-spring'].includes(id))
    .map((term, i) => ({ ...term, level: undefined, target: i ? 0 : 1, work: false }));
  const data = inputs({
    plan: { '2023-fall': ['CS 100'], '2024-spring': [] },
    timeline, activeTerms: timeline.map(({ id }) => id),
    targets: { '2023-fall': 1, '2024-spring': 0 },
    preferences: { 'EARTH 121': 'required' }, disabled: requirements.rules.map((rule) => rule.id),
  });
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(result.suggestions, []);
  assert.deepEqual(result.alternatives, [{ '2024-spring': 1 }]);
  assert.equal(data.targets['2024-spring'], 0);
});

test('capacity advice for a recorded term preserves attempts and only places new courses in active terms', () => {
  const data = inputs({
    plan: { '2023-fall': ['CS 100', 'CS 137'], '2024-winter': [] },
    activeTerms: ['2024-winter'], visibleTerms: ['2023-fall', '2024-winter'],
    targets: { '2023-fall': 1, '2024-winter': 1 },
    outcomes: { 'CS 100': 'passed', 'CS 137': 'passed' }, preferences: { 'EARTH 121': 'required' },
    disabled: requirements.rules.map((rule) => rule.id),
  });
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(result.alternatives, [{ '2023-fall': 2 }]);
  const verified = solveAuto({ ...data, targets: { ...data.targets, ...result.alternatives[0] } });
  assert.deepEqual(verified.suggestions, [['EARTH 121', '2024-winter']]);
});

test('a locked term can supply earned prerequisites but cannot receive a missing prerequisite', () => {
  const past = '2023-fall';
  const future = '2024-winter';
  const data = inputs({
    activeTerms: [past, future], lockedTerms: [past],
    targets: { [past]: 2, [future]: 1 }, plan: { [past]: [], [future]: ['CS 138'] },
    disabled: requirements.rules.map(({ id }) => id),
  });
  assert.equal(solveAuto(data).fits, false);
  assert.deepEqual(solveAuto({ ...data, lockedTerms: [] }).suggestions, [['CS 137', past]]);
  data.plan[past] = ['CS 137'];
  data.outcomes = { 'CS 137': 'passed' };
  const result = solveAuto(data);
  assert.equal(result.fits, true);
  assert.deepEqual(result.suggestions, []);
});

test('capacity trials leave a locked term fixed, including when a zero-target term could otherwise open', () => {
  const past = '2023-fall';
  const future = '2024-winter';
  const data = inputs({
    activeTerms: [past, future], visibleTerms: [past, future], lockedTerms: [future],
    targets: { [past]: 1, [future]: 0 }, plan: { [past]: ['CS 137'], [future]: [] },
    preferences: { 'EARTH 121': 'required' }, disabled: requirements.rules.map(({ id }) => id),
  });
  const result = solveAuto(data);
  assert.equal(result.fits, false);
  assert.deepEqual(result.alternatives, [{ [past]: 2 }]);
  const overloaded = solveAuto({ ...data, plan: { [past]: [], [future]: ['CS 137'] } });
  assert.equal(overloaded.fits, false);
  assert.deepEqual(overloaded.alternatives, []);
  assert.match(overloaded.issues.join(' '), /Winter 2024 is locked/);
});

test('Go places only requests and shared prerequisite chains, and is idempotent', () => {
  const data = inputs({ preferences: { 'PSYCH 330': 'required', 'PSYCH 230': 'required' } });
  const result = scheduleRequested(data);
  assert.deepEqual(result.missing, []);
  const placements = new Map(result.placements);
  assert.equal(placements.size, 3);
  const intro = placements.get('PSYCH 101') ?? placements.get('PSYCH 101R');
  const law = placements.get('PSYCH 230') ?? placements.get('LS 272');
  assert.ok(termOrder(intro) < termOrder(law));
  assert.ok(termOrder(law) < termOrder(placements.get('PSYCH 330')));
  for (const [c, t] of placements) data.plan[t].push(c);
  assert.deepEqual(scheduleRequested(data), { missing: [], placements: [] });
  assert.deepEqual(scheduleRequested({ ...data, plan: {}, lockedTerms: data.activeTerms }).placements, []);
});

test('Go completes prerequisites for a course already on the board and rejects an impossible batch', () => {
  const data = inputs({ preferences: { 'PSYCH 330': 'required' }, plan: { '2028-winter': ['PSYCH 330'] } });
  assert.equal(scheduleRequested(data).placements.length, 2);
  const blocked = scheduleRequested({ ...data, activeTerms: [] });
  assert.deepEqual(blocked, { missing: ['PSYCH 330'], placements: [] });
});
