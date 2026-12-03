import { evaluateUnitRules } from './unit-audit.mjs';
import { attemptCredit, courseCode, courseCredit, isRepeatableCourse } from './calendar.mjs';
import { isAcademicCourse } from './model.mjs';

export const requiredCodes = (requirements, rule) => rule.codes ?? requirements.coreByLevel[rule.level];
export const planningRules = (requirements) => requirements.rules.filter(({ type }) => type !== 'electiveTiming');
const fixedCourses = (requirements) => requirements.rules.filter(({ type }) => type === 'required')
  .flatMap((rule) => requiredCodes(requirements, rule));
const academicUnits = (archive, code) => isAcademicCourse(code) ? archive[courseCode(code)]?.[1] ?? 0 : 0;
const isHalfCreditElective = (archive, code) => academicUnits(archive, code) === 0.5;

function courseSets(requirements, archive, rule, creditFor) {
  const { lists } = requirements;
  if (rule.type === 'required') {
    return [{ options: requiredCodes(requirements, rule).map((code) => [code]) }];
  }
  if (rule.id === 'technical-additional') {
    const primary = new Set([...lists['technical-cs'], ...lists['technical-ece']].map(([code]) => code));
    return [
      { title: 'CS list', options: lists['technical-cs'] },
      { title: 'ECE list', options: lists['technical-ece'] },
      { title: 'Extended list', options: lists[rule.list].filter(([code]) => !primary.has(code)) },
    ];
  }
  if (rule.type === 'academicUnits') {
    return [{ options: Object.keys(archive).filter((code) => academicUnits(archive, code) > 0).map((code) => [code]) }];
  }
  if (rule.type === 'engineeringOption') {
    return rule.groups.map(({ title, lists: eligible }) => ({ title, options: eligible.flatMap((id) => lists[id]) }));
  }
  if (rule.list) return [{ options: lists[rule.list] }];

  const approved = new Map();
  const reserved = new Set(fixedCourses(requirements).map(creditFor));
  const known = new Set();
  for (const elective of requirements.rules.filter(({ type }) => type === 'elective')) {
    for (const choice of lists[elective.list]) {
      if (reserved.has(creditFor(choice[0]))) continue;
      approved.set(choice.join('|'), choice);
      choice.forEach((code) => known.add(creditFor(code)));
    }
  }
  const halfCredit = Object.keys(archive).filter((code) => {
    const credit = creditFor(code);
    return isHalfCreditElective(archive, code) && !reserved.has(credit) && !known.has(credit);
  }).map((code) => [code]);
  return [
    { title: 'Published elective lists', options: [...approved.values()] },
    { title: 'Other 0.50-unit courses', options: halfCredit },
  ];
}

export function degreeCourseSets(requirements, archive, rule, { remainingOnly = false, countedElsewhere = [], equivalents = requirements.equivalents } = {}) {
  if (remainingOnly && (rule.met || rule.disabled)) return [];
  const creditFor = (code) => courseCredit(archive, code, equivalents);
  const sets = courseSets(requirements, archive, rule, creditFor);
  if (!remainingOnly) return sets;

  const missing = rule.missing && new Set(rule.missing);
  const counted = new Set((rule.type === 'engineeringOption' ? rule.matched : [...rule.matched, ...countedElsewhere]).map(creditFor));
  return sets.map((set) => ({
    ...set,
    options: set.options.map((codes) => codes.filter((code) =>
      missing ? missing.has(code) : isRepeatableCourse(code) || !counted.has(creditFor(code)),
    )).filter((codes) => codes.length),
  })).filter(({ options }) => options.length);
}

function assignElectiveSlots(rules, candidatesByRule) {
  const creditsToSlots = new Map();
  const slots = rules.flatMap((rule) =>
    Array.from({ length: rule.count }, () => rule.id),
  );

  function assign(slot, tried) {
    for (const credit of candidatesByRule.get(slots[slot]).keys()) {
      if (tried.has(credit)) continue;
      tried.add(credit);
      const owner = creditsToSlots.get(credit);
      // Move an earlier assignment to another valid choice before reusing its credit.
      if (owner === undefined || assign(owner, tried)) {
        creditsToSlots.set(credit, slot);
        return true;
      }
    }
    return false;
  }

  slots.forEach((_, index) => assign(index, new Set()));
  const byRule = new Map(rules.map(({ id }) => [id, []]));
  for (const [credit, slot] of creditsToSlots) {
    const rule = slots[slot];
    byRule.get(rule).push(candidatesByRule.get(rule).get(credit));
  }
  return byRule;
}

function minorProgress(requirements, placements, creditFor) {
  const available = new Map();
  for (const [code] of requirements.lists['psych-total']) {
    const credit = creditFor(code);
    const placement = placements.get(credit)?.[0];
    if (placement && !available.has(credit)) available.set(credit, { code, actual: placement.code, units: requirements.minorUnits[code] });
  }
  const all = [...available.values()];
  const used = new Set();
  const take = (options) => {
    const course = options.map((code) => available.get(creditFor(code))).find((c) => c && !used.has(c));
    if (course) used.add(course);
    return course;
  };
  const intro = take(['PSYCH 101', 'PSYCH 101R']);
  const core = [];
  // Choose an anchor first, then prefer lower-level courses to leave upper electives available.
  const disciplines = requirements.disciplines.map((group) => group.filter((code) => available.has(creditFor(code))))
    .filter((group) => group.length).sort((a, b) => Number.parseInt(a[0].slice(6)) - Number.parseInt(b[0].slice(6)));
  const anchor = take(['PSYCH 207', 'PSYCH 261']);
  if (anchor) core.push(anchor);
  for (const group of disciplines) {
    if (core.length === 3) break;
    if (anchor && group.some((code) => creditFor(code) === creditFor(anchor.code))) continue;
    const course = take(group);
    if (course) core.push(course);
  }
  const sum = (chosen) => chosen.reduce((total, c) => total + c.units, 0);
  function electives(eligible) {
    const chosen = [];
    for (const c of all) {
      if (used.has(c) || !eligible(c)) continue;
      used.add(c);
      chosen.push(c);
      if (sum(chosen) >= 1 && (!requirements.checklist || chosen.length >= 2)) break;
    }
    return chosen;
  }
  const upper = electives((c) => Number.parseInt(c.code.slice(6)) >= 300);
  const additional = electives(() => true);
  const electiveProgress = (chosen) => Math.min(1, sum(chosen), requirements.checklist ? chosen.length / 2 : Infinity);
  return Object.fromEntries(Object.entries({
    intro: [intro ? [intro] : [], Number(Boolean(intro))], anchor: [anchor ? [anchor] : [], Number(Boolean(anchor))],
    core: [core, core.length], upper: [upper, electiveProgress(upper)], additional: [additional, electiveProgress(additional)],
    total: [all, Math.min(4, sum(all), requirements.checklist ? all.length / 2 : Infinity)],
  }).map(([id, [courses, current]]) => ['psych-' + id, { matched: courses.map((c) => c.actual), additional: [], current }]));
}

function engineeringOptionProgress(rule, lists, placements, creditFor, fixed) {
  const eligible = new Map();
  rule.groups.forEach(({ lists: sourceLists }, index) => {
    for (const [code] of sourceLists.flatMap((list) => lists[list])) {
      const credit = creditFor(code);
      const placement = placements.get(credit)?.[0];
      if (!placement) continue;
      if (!eligible.has(credit)) eligible.set(credit, { code: placement.code, slots: new Set(), core: Number(fixed.has(credit)) });
      eligible.get(credit).slots.add(index);
    }
  });

  const empty = { counts: rule.groups.map(() => 0), faculties: 0, core: 0, matched: [], covered: 0 };
  const states = new Map([['empty', empty]]);
  let best = empty;
  for (const { code, slots, core } of eligible.values()) {
    const subject = courseCode(code).split(' ')[0];
    const mask = rule.faculties.reduce((bits, { subjects }, index) => bits | (subjects.includes(subject) ? 1 << index : 0), 0);
    // Take each credit once, even when it is eligible for more than one list.
    for (const state of [...states.values()]) {
      const usedCore = state.core + core;
      if (usedCore > rule.count - rule.minElectives) continue;
      const faculties = state.faculties | mask;
      const covered = rule.faculties.filter((_, index) => faculties & (1 << index)).length;
      const length = state.matched.length + 1;
      if (rule.count - length < rule.faculties.length - covered) continue;
      for (const index of slots) {
        if (state.counts[index] === rule.groups[index].count) continue;
        const counts = [...state.counts];
        counts[index] += 1;
        const key = `${counts.join(',')}/${faculties}/${usedCore}`;
        if (states.has(key)) continue;
        const next = { counts, faculties, core: usedCore, matched: [...state.matched, code], covered };
        states.set(key, next);
        if (length > best.matched.length || (length === best.matched.length && covered > best.covered)) best = next;
      }
    }
  }
  return {
    current: best.matched.length, target: rule.count, matched: best.matched,
    additional: [...eligible.values()].map(({ code }) => code).filter((code) => !best.matched.includes(code)),
    checks: [
      ...rule.groups.map(({ title, count }, index) => ({ title, current: best.counts[index], target: count })),
      { title: 'Elective courses', current: best.matched.length - best.core, target: rule.minElectives },
      ...rule.faculties.map(({ title }, index) => ({ title, current: Number(Boolean(best.faculties & (1 << index))), target: 1 })),
    ],
  };
}

export function evaluateDegree(requirements, archive, scheduled, { equivalents = requirements.equivalents, disabledRules = new Set() } = {}) {
  const creditFor = (code) => courseCredit(archive, code, equivalents);
  const creditForAttempt = (code) => attemptCredit(archive, code, equivalents);
  const placements = new Map();
  for (const [code, term] of scheduled) {
    const credit = creditFor(code);
    if (!placements.has(credit)) placements.set(credit, []);
    placements.get(credit).push({ code, term });
  }

  const fixed = new Set(fixedCourses(requirements).map(creditFor));
  const reserved = new Set(fixed);
  const electiveRules = requirements.rules.filter(({ type }) => type === 'elective');

  function optionsFor(list) {
    const candidates = new Map();
    for (const [lead, ...associated] of requirements.lists[list]) {
      const credit = creditFor(lead);
      if (reserved.has(credit)) continue;
      const available = placements.get(credit);
      if (!available?.length) continue;
      const supporting = associated.map((code) => placements.get(creditFor(code))?.[0]?.code);
      if (!supporting.every(Boolean)) continue;
      for (const primary of isRepeatableCourse(lead) ? available : available.slice(0, 1)) {
        const key = creditForAttempt(primary.code);
        if (!reserved.has(key) && !candidates.has(key)) candidates.set(key, { ...primary, codes: [primary.code, ...supporting] });
      }
    }
    return candidates;
  }

  const coreChoices = new Map();
  for (const rule of requirements.rules.filter(({ core }) => core)) {
    const options = [...optionsFor(rule.list).entries()];
    for (const [credit] of options.slice(0, rule.count)) reserved.add(credit);
    coreChoices.set(rule.id, options.map(([, placement]) => placement));
  }

  const electiveCandidates = new Map(electiveRules.map((rule) => [rule.id, optionsFor(rule.list)]));
  const assignment = assignElectiveSlots(electiveRules.filter(({ id }) => !disabledRules.has(id)), electiveCandidates);
  const electiveCredits = new Map();
  const associatedCredits = new Set();
  for (const rule of electiveRules) {
    for (const row of requirements.lists[rule.list]) {
      if (row.length > 1) row.forEach((code) => associatedCredits.add(creditFor(code)));
    }
    for (const [credit, placement] of optionsFor(rule.list)) electiveCredits.set(credit, placement);
  }
  for (const [credit, choices] of placements) {
    if (reserved.has(credit) || associatedCredits.has(credit)) continue;
    for (const elective of choices.filter(({ code }) => isHalfCreditElective(archive, code))) {
      const key = creditForAttempt(elective.code);
      if (!reserved.has(key) && !electiveCredits.has(key)) electiveCredits.set(key, { ...elective, codes: [elective.code] });
    }
  }
  const categoryCredits = new Set([...assignment.values()].flatMap((choices) => choices.map(({ code }) => creditForAttempt(code))));
  const electiveChoices = [...electiveCredits.values()].sort((a, b) =>
    Number(categoryCredits.has(creditForAttempt(b.code))) - Number(categoryCredits.has(creditForAttempt(a.code))),
  );

  const minor = requirements.disciplines && minorProgress(requirements, placements, creditFor);
  const units = evaluateUnitRules(requirements, archive, placements, creditFor, assignment, disabledRules);
  const evaluations = planningRules(requirements).map((rule) => {
    if (disabledRules.has(rule.id)) return { ...rule, disabled: true, matched: [], additional: [] };
    if (units[rule.id]) return { ...rule, ...units[rule.id] };
    if (rule.type === 'minor') return { ...rule, ...minor[rule.id], target: rule.count };
    if (rule.type === 'engineeringOption') {
      return { ...rule, ...engineeringOptionProgress(rule, requirements.lists, placements, creditFor, fixed) };
    }
    if (rule.type === 'required') {
      const codes = requiredCodes(requirements, rule);
      const matched = [];
      const missing = [];
      for (const code of codes) {
        const placement = placements.get(creditFor(code))?.[0];
        if (placement) matched.push(placement.code);
        else missing.push(code);
      }
      return { ...rule, current: matched.length, target: codes.length, matched, missing, additional: [] };
    }
    if (rule.type === 'academicUnits') {
      let current = 0;
      const matched = [];
      const additional = [];
      const seen = new Set();
      for (const choices of placements.values()) {
        for (const { code } of choices) {
          const unit = academicUnits(archive, code);
          const key = creditForAttempt(code);
          if (!unit || seen.has(key)) continue;
          seen.add(key);
          if (current >= rule.count) additional.push(code);
          else {
            matched.push(code);
            current += unit;
          }
        }
      }
      return { ...rule, current: Math.min(current, rule.count), target: rule.count, matched, additional };
    }

    const target = rule.count;
    let candidates = [];
    let selected = [];
    let current = 0;
    switch (rule.type) {
      case 'elective':
        candidates = [...electiveCandidates.get(rule.id).values()];
        selected = assignment.get(rule.id);
        current = selected.length;
        break;
      case 'electiveTotal':
        candidates = electiveChoices;
        selected = candidates.slice(0, target);
        current = selected.length;
        break;
      case 'choose':
        candidates = coreChoices.get(rule.id) ?? [...optionsFor(rule.list).values()];
        selected = candidates.slice(0, target);
        current = selected.length;
        break;
      default:
        throw new Error(`Unsupported degree rule: ${rule.type}`);
    }
    const matched = selected.flatMap(({ codes }) => codes);
    const matchedCodes = new Set(matched);
    const additional = [...new Set(candidates.flatMap(({ codes }) => codes))].filter((code) => !matchedCodes.has(code));
    return { ...rule, current, target, matched, additional, available: candidates.length };
  }).map((rule) => ({ ...rule, met: !rule.disabled && rule.current === rule.target }));
  const met = evaluations.filter((rule) => rule.met).length;
  const total = evaluations.filter((rule) => !rule.disabled).length;
  return { rules: evaluations, met, total, percent: total ? Math.round(met * 100 / total) : 0 };
}
