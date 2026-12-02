import { evaluateUnitRules } from './unit-audit.mjs';
import { courseCredit, termOrder, terms } from './calendar.mjs';
import { isAcademicCourse } from './model.mjs';

const requiredCodes = (requirements, rule) => rule.codes ?? requirements.coreByLevel[rule.level];
const fixedCourses = (requirements) => requirements.rules.filter(({ type }) => type === 'required')
  .flatMap((rule) => requiredCodes(requirements, rule));
const academicUnits = (archive, code) => isAcademicCourse(code) ? archive[code]?.[1] ?? 0 : 0;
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
  const counted = new Set([...rule.matched, ...countedElsewhere].map(creditFor));
  return sets.map((set) => ({
    ...set,
    options: set.options.map((codes) => codes.filter((code) =>
      missing ? missing.has(code) : !counted.has(creditFor(code)),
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

export function evaluateDegree(requirements, archive, scheduled, { timeline = terms, equivalents = requirements.equivalents, disabledRules = new Set() } = {}) {
  const termsByLevel = new Map(timeline.filter(({ level }) => level).map(({ level, id }) => [level, id]));
  const flexible = new Set(requirements.outOfSequence);
  const inSequence = (rule, code, term) => !rule.level || term === termsByLevel.get(rule.level) || flexible.has(code);
  const creditFor = (code) => courseCredit(archive, code, equivalents);
  const placements = new Map();
  for (const [code, term] of scheduled) {
    const credit = creditFor(code);
    if (!placements.has(credit)) placements.set(credit, []);
    placements.get(credit).push({ code, term });
  }

  const reserved = new Set(fixedCourses(requirements).map(creditFor));
  const electiveRules = requirements.rules.filter(({ type }) => type === 'elective');

  function optionsFor(list, eligible = () => true) {
    const candidates = new Map();
    for (const [lead, ...associated] of requirements.lists[list]) {
      const credit = creditFor(lead);
      if (reserved.has(credit) || candidates.has(credit)) continue;
      const primary = placements.get(credit)?.find(({ term }) => eligible(term, lead));
      if (!primary) continue;
      const supporting = associated.map((code) => placements.get(creditFor(code))?.[0]?.code);
      if (supporting.every(Boolean)) {
        candidates.set(credit, { ...primary, codes: [primary.code, ...supporting] });
      }
    }
    return candidates;
  }

  const coreChoices = new Map();
  for (const rule of requirements.rules.filter(({ core }) => core)) {
    const options = [...optionsFor(rule.list, (term, code) => inSequence(rule, code, term)).entries()];
    for (const [credit] of options.slice(0, rule.count)) reserved.add(credit);
    coreChoices.set(rule.id, options.map(([, placement]) => placement));
  }

  const electiveCandidates = new Map(electiveRules.map((rule) => [
    rule.id, optionsFor(rule.list, (term) => {
      const order = termOrder(term);
      return (!rule.level || term === termsByLevel.get(rule.level)) && (!rule.before || order < termOrder(termsByLevel.get(rule.before))) &&
        (!rule.fromLevel || order >= termOrder(termsByLevel.get(rule.fromLevel)));
    }),
  ]));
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
    const elective = choices.find(({ code }) => isHalfCreditElective(archive, code));
    if (elective && !reserved.has(credit) && !associatedCredits.has(credit) && !electiveCredits.has(credit)) {
      electiveCredits.set(credit, { ...elective, codes: [elective.code] });
    }
  }
  const categoryCredits = new Set([...assignment.values()].flatMap((choices) => choices.map(({ code }) => creditFor(code))));
  const electiveChoices = [...electiveCredits.values()].sort((a, b) =>
    Number(categoryCredits.has(creditFor(b.code))) - Number(categoryCredits.has(creditFor(a.code))),
  );

  const minor = requirements.disciplines && minorProgress(requirements, placements, creditFor);
  const units = evaluateUnitRules(requirements, archive, placements, creditFor, assignment, disabledRules);
  const evaluations = requirements.rules.map((rule) => {
    if (disabledRules.has(rule.id)) return { ...rule, disabled: true, matched: [], additional: [] };
    if (units[rule.id]) return { ...rule, ...units[rule.id] };
    if (rule.type === 'minor') return { ...rule, ...minor[rule.id], target: rule.count };
    if (rule.type === 'required') {
      const codes = requiredCodes(requirements, rule);
      const matched = [];
      const missing = [];
      const elsewhere = [];
      const usedTerms = new Set();
      for (const code of codes) {
        const choices = placements.get(creditFor(code));
        const placement = choices?.find(({ term }) => inSequence(rule, code, term) && (!rule.separateTerms || !usedTerms.has(term)));
        if (placement) { matched.push(placement.code); usedTerms.add(placement.term); }
        else {
          missing.push(code);
          if (choices?.length) elsewhere.push({ required: code, scheduled: choices[0].code });
        }
      }
      return { ...rule, current: matched.length, target: codes.length, matched, missing, elsewhere, additional: [] };
    }
    if (rule.type === 'academicUnits') {
      let current = 0;
      const matched = [];
      const additional = [];
      for (const choices of placements.values()) {
        const placement = choices.find(({ code }) => academicUnits(archive, code) > 0);
        if (!placement) continue;
        if (current >= rule.count) additional.push(placement.code);
        else {
          matched.push(placement.code);
          current += academicUnits(archive, placement.code);
        }
      }
      return { ...rule, current: Math.min(current, rule.count), target: rule.count, matched, additional };
    }

    const target = rule.count;
    let candidates = [];
    let selected = [];
    let current = 0;
    let counts;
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
      case 'electiveTiming': {
        const minimums = rule.levels.map((level) => rule.minimumByLevel?.[level] ?? 0);
        const byLevel = rule.levels.map((level) => electiveChoices.filter(({ term }) => term === termsByLevel.get(level)));
        counts = rule.levels.map((label, index) => ({ label, count: byLevel[index].length }));
        candidates = byLevel.flat();
        const perTerm = byLevel.flatMap((choices, index) => choices.slice(0, minimums[index]));
        const remaining = byLevel.flatMap((choices, index) => choices.slice(minimums[index]));
        const perTermShortfall = minimums.reduce((sum, minimum) => sum + minimum, 0) - perTerm.length;
        current = Math.min(target - perTermShortfall, candidates.length);
        selected = [...perTerm, ...remaining.slice(0, current - perTerm.length)];
        break;
      }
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
    return { ...rule, current, target, matched, additional, available: candidates.length, counts };
  }).map((rule) => ({ ...rule, met: !rule.disabled && rule.current === rule.target }));
  const met = evaluations.filter((rule) => rule.met).length;
  const total = evaluations.filter((rule) => !rule.disabled).length;
  return { rules: evaluations, met, total, percent: total ? Math.round(met * 100 / total) : 0 };
}
