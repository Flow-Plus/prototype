import { courseCode, isRepeatableCourse } from './calendar.mjs';

// Cache calendar identities so recalculating a small schedule does not rescan the catalog.
const eligibility = new WeakMap();
function eligible(list, creditFor) {
  if (!eligibility.has(list)) {
    const byCredit = new Map();
    for (const [code] of list) {
      const key = creditFor(code);
      if (!byCredit.has(key)) byCredit.set(key, []);
      byCredit.get(key).push(code);
    }
    eligibility.set(list, byCredit);
  }
  return eligibility.get(list);
}

export function evaluateUnitRules(requirements, archive, placements, creditFor, assignment, disabled) {
  const result = {};
  const breadth = [];
  const courses = [...placements].flatMap(([credit, entries]) => (isRepeatableCourse(entries[0].code) ? entries : entries.slice(0, 1))
    .map(({ code }) => ({ credit, code, units: archive[courseCode(code)]?.[1] ?? 0 })));
  const excluded = new Set((assignment.get('biology') ?? []).map((c) => creditFor(c.code)));
  let science;
  const advanced = requirements.rules.find((r) => r.id === 'science-upper');
  if (advanced && !disabled.has('science-pool')) {
    const fixed = requirements.rules.find((r) => r.id === 'fixed');
    for (const code of fixed.codes) excluded.add(creditFor(code));
    const pool = eligible(requirements.lists['science-pool'], creditFor);
    const eligibleUpper = eligible(requirements.lists[advanced.list], creditFor);
    science = scienceSelection(courses.filter((c) => pool.has(c.credit) && !excluded.has(c.credit)), pool, eligibleUpper, archive);
  }
  for (const rule of requirements.rules) {
    if (!['breadth', 'listedUnits', 'scienceUnits'].includes(rule.type) || disabled.has(rule.id)) continue;
    const list = eligible(requirements.lists[rule.list], creditFor);
    if (rule.type === 'breadth') { breadth.push({ ...rule, list }); continue; }
    let chosen = courses.filter((c) => list.has(c.credit));
    if (science && (rule.type === 'scienceUnits' || rule.id === 'science-upper')) chosen = science.filter((c) => list.has(c.credit));
    result[rule.id] = tally(chosen, rule.count);
  }
  if (breadth.length) Object.assign(result, allocateBreadth(breadth, courses));
  return result;
}

function tally(courses, count) {
  return { matched: courses.map((c) => c.code), additional: [], target: count,
    current: Math.min(count, courses.reduce((sum, c) => sum + c.units, 0)) };
}

function scienceSelection(courses, list, upper, archive) {
  let states = new Map([['0,0,0,0', { caps: [0, 0, 0], upper: 0, units: 0, courses: [] }]]);
  for (const c of courses) {
    const next = new Map(states);
    const code = list.get(c.credit).includes(courseCode(c.code)) ? courseCode(c.code) : list.get(c.credit)[0];
    const lab = /\dL$/.test(code) || /\blaboratory\b/i.test(archive[code]?.[0]);
    for (const state of states.values()) {
      const caps = [code.startsWith('SCI '), !lab && / 1\d\d/.test(code), lab]
        .map((applies, i) => state.caps[i] + (applies ? c.units : 0));
      if (caps[0] > 2 || caps[1] > 1.5 || caps[2] > 1.25) continue;
      const advanced = Math.min(2, state.upper + (upper.has(c.credit) ? c.units : 0));
      const key = [...caps, advanced].join(',');
      const units = state.units + c.units;
      if ((next.get(key)?.units ?? -1) < units) next.set(key, { caps, upper: advanced, units, courses: [...state.courses, c] });
    }
    states = next;
  }
  const progress = (s) => Math.min(5.25, s.units) / 5.25 + s.upper / 2;
  return [...states.values()].sort((a, b) => progress(b) - progress(a) || b.units - a.units)[0].courses;
}

function allocateBreadth(rules, courses) {
  // Only ambiguous cross-listings branch. Equivalent allocations share a state.
  const candidates = courses.map((course) => ({ course, choices: rules.flatMap((rule, i) =>
    [...new Set((rule.list.get(course.credit) ?? []).map((code) => rule.subjectCap ? code.split(' ')[0] : ''))]
      .map((subject) => ({ i, subject }))) })).filter((c) => c.choices.length)
    .sort((a, b) => a.choices.length - b.choices.length);
  const empty = rules.map(() => []);
  let best = empty, score = 0;
  const seen = new Set();
  function visit(index, groups, totals, subjects) {
    const total = totals.reduce((s, n) => s + n, 0);
    if (total > score) { score = total; best = groups; }
    if (index === candidates.length || totals.every((n, i) => n >= rules[i].count)) return;
    const key = JSON.stringify([index, totals, subjects]);
    if (seen.has(key)) return;
    seen.add(key);
    const { course, choices } = candidates[index];
    let assigned = false;
    for (const { i, subject } of choices) {
      if (totals[i] >= rules[i].count || (subject && (subjects[subject] ?? 0) + course.units > rules[i].subjectCap)) continue;
      const next = [...totals]; next[i] = Math.min(rules[i].count, next[i] + course.units);
      visit(index + 1, groups.map((g, j) => i === j ? [...g, course] : g), next,
        subject ? { ...subjects, [subject]: (subjects[subject] ?? 0) + course.units } : subjects);
      assigned = true;
    }
    if (!assigned || choices.length > 1 || choices[0].subject) visit(index + 1, groups, totals, subjects);
  }
  visit(0, empty, rules.map(() => 0), {});
  return Object.fromEntries(rules.map((r, i) => [r.id, tally(best[i], r.count)]));
}
