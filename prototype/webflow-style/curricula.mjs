import registry from './degree-plans.json' with { type: 'json' };
import { psychologyPlans, psychologyProgram } from './psychology.mjs';
import legacy from './degree-requirements.json' with { type: 'json' };
import engineering from './engineering-2026.json' with { type: 'json' };
import courses from './calendar-courses-2026.json' with { type: 'json' };

const calendar = 'https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog#/programs/';
const rows = (codes) => [...new Set(codes)].map((code) => [code]);

export function engineeringLists(curriculum) {
  if (curriculum === 'se-2024') return {
    source: legacy.sources.complementary, A: legacy.lists.impact.flat(), B: legacy.lists['engineering-b'].flat(),
    C: legacy.lists.humanities.flat(), D: legacy.lists['engineering-d'].flat(),
  };
  const { courses: named, subjects, pid } = engineering.engineering;
  const program = engineering.programs[curriculum];
  const communication = program?.lists['Undergraduate Communication Requirement'] ?? program?.terms['1A'].choices ?? [];
  const credit = (code) => courses[code]?.[2] ?? code;
  const expand = (list) => [...new Set([...named[list], ...Object.keys(courses).filter((code) =>
    subjects[list].includes(code.split(' ')[0]) && courses[code][1] >= 0.5)])].sort();
  const d = expand('List D');
  const exclusions = new Set([...d, ...named.Exclusions, ...communication].map(credit));
  return { source: calendar + pid, A: named['List A'], B: named['List B'],
    C: expand('List C').filter((code) => !exclusions.has(credit(code))), D: d };
}

function engineeringProgram(id) {
  const program = engineering.programs[id];
  const se = id === 'se-2026';
  const shared = engineeringLists(id);
  const lists = {};
  const rules = [];
  const coreByLevel = {};
  const termElectives = {};
  function choice(key, title, count, codes, extra = {}) {
    lists[key] = rows(codes);
    rules.push({ id: key, type: 'elective', list: key, count, title, description: title, source: 'program', ...extra });
  }

  for (const [level, { fixed, choices, electives }] of Object.entries(program.terms)) {
    coreByLevel[level] = fixed;
    if (fixed.length) rules.push({ id: 'core-' + level, type: 'required', level, title: level + ' required courses',
      description: 'Complete the credit-bearing courses prescribed for this term.', source: 'program' });
    if (choices.length) choice('choice-' + level, level + ' required course choice', 1, choices, { type: 'choose', core: true, level });
    const slots = electives + (!se && level === '3B' ? 3 : 0);
    termElectives[level] = [slots, slots];
    if (slots) rules.push({ id: 'timing-' + level, type: 'electiveTiming', level, levels: [level], minimumByLevel: { [level]: slots },
      count: slots, title: level + ' elective placements', description: 'Schedule the prescribed electives in this term.', source: 'program' });
  }

  const pool = program.lists;
  if (se) choice('cse-a', 'Engineering List A · Technology and society', 1, shared.A, { source: 'complementary' });
  choice('cse-c', 'Engineering List C · Humanities and social sciences', se ? 1 : 2, shared.C, { source: 'complementary' });
  if (!se) choice('cse-acd', 'Additional Engineering List A, C or D course', 1, [...shared.A, ...shared.C, ...shared.D], { source: 'complementary' });
  choice('science', 'Natural science lectures and required labs', se ? 3 : 2, pool['Natural Science List']);
  const science = new Set(pool['Natural Science List']);
  lists.science = [...science].filter((code) => !(code.endsWith('L') && science.has(code.slice(0, -1))))
    .map((code) => science.has(code + 'L') ? [code, code + 'L'] : [code]);

  const technical = (n) => pool['List ' + n];
  if (se) {
    choice('communication', 'Communication course before 3A', 1, pool['Undergraduate Communication Requirement'], { before: '3A' });
    choice('te-1', 'Technical elective · List 1', 1, technical(1), { fromLevel: '3A' });
    choice('te-2', 'Technical elective · List 2', 1, technical(2), { fromLevel: '3A' });
    choice('te-extra', 'Two additional technical electives · Lists 1–3', 2, [1,2,3].flatMap(technical), { fromLevel: '3A' });
    choice('sustainability', 'Sustainability course', 1, pool['Additional Requirements'], { type: 'choose' });
  } else {
    choice('te-1', '3B technical electives · List 1', 2, technical(1), { level: '3B' });
    choice('te-2', 'Third 3B technical elective · List 1 or 2', 1, [1,2].flatMap(technical), { level: '3B' });
    choice('te-3', 'Technical electives · List 3', 3, technical(3));
    choice('te-4', 'Technical elective · List 4', 1, technical(4));
    choice('te-extra', 'Additional technical elective · Lists 1–5', 1, [1,2,3,4,5].flatMap(technical));
    choice('ethics', 'Ethics course, including eligible PD credit', 1, pool['Ethics List'], { type: 'choose' });
  }
  rules.push({ id: 'elective-total', type: 'electiveTotal', count: se ? 12 : 13, title: 'Approved academic electives',
    description: 'Each elective counts once toward the total.', source: 'program' },
  { id: 'academic-units', type: 'academicUnits', count: se ? 21.5 : 21.25, title: 'Total academic units',
    description: 'Excludes co-op and professional development courses.', source: 'program' });
  const manualReview = [
    ['Academic standing', 'Confirm cumulative and term averages of at least 60% and any approved exceptions.'],
    ['Co-op and professional development', se ? 'Five credited work terms and PD 10, 11, 19 and 20 are required.'
      : 'Five credited work terms are required, including three standard terms. Complete PD 19 and PD 20 in the first two work terms and two additional PD courses.'],
    se ? ['Communication grade', 'Confirm at least 60% in the communication course.']
      : ['External engineering electives', 'Confirm ECE office approval for one or two technical electives from another engineering plan.'],
  ].map(([title, description]) => ({ title, description, source: 'program', workReport: title === 'Co-op and professional development' }));
  return { calendar: '2026–27', program: program.name, sources: { program: calendar + program.pid, complementary: shared.source },
    coreByLevel, termElectives, rules, lists, manualReview,
    solveOrder: ['communication', 'te-1', 'te-2', 'te-3', 'te-4', 'ethics', 'te-extra', 'sustainability',
      'science', 'cse-a', 'cse-c', 'cse-acd', ...rules.filter((r) => r.type === 'electiveTiming').map((r) => r.id),
      'elective-total', 'academic-units'],
    equivalents: se ? legacy.equivalents : {}, outOfSequence: se ? legacy.outOfSequence : [] };
}

export const planCatalog = [
  ...Object.entries(registry.degrees).map(([id, p]) => ({ id, ...p })),
  ...Object.entries(psychologyPlans).map(([id, p]) => ({ id, ...p, major: 'Psychology' })),
];
export const planInfo = (id) => planCatalog.find((p) => p.id === id);
export const availableMinors = (id) => registry.minors.filter((m) => m.major !== planInfo(id)?.major);
export const availableOptions = (id) => registry.options.filter(({ faculty }) => faculty === planInfo(id ?? 'se-2024')?.faculty);
export const planLabel = (p) => p.program + ' · ' + p.year + '–' + String(p.year + 1).slice(-2);

export function suggestedDegreePlan({ faculty, program, major }, entryYear) {
  const matches = planCatalog.filter((plan) => plan.faculty.toLowerCase() === faculty.toLowerCase()
    && (plan.program.toLowerCase() === program.toLowerCase()
      || (plan.major === plan.program && major.toLowerCase().includes(plan.major.toLowerCase()))));
  const chronological = matches.sort((a, b) => a.year - b.year);
  return chronological.findLast((plan) => plan.year <= entryYear) ?? chronological[0];
}

const curricula = new Map();
export function curriculumFor(id) {
  const entry = registry.degrees[id];
  if (entry?.requirements) {
    if (!curricula.has(id)) {
      const levels = Array.from({ length: entry.years * 2 }, (_, i) => String(1 + Math.floor(i / 2)) + (i % 2 ? 'B' : 'A'));
      curricula.set(id, { program: entry.program, calendar: String(entry.year) + '–' + String(entry.year + 1).slice(-2),
        regular: true, equivalents: {}, outOfSequence: [], lists: {}, manualReview: [],
        coreByLevel: Object.fromEntries(levels.map((l) => [l, []])),
        termElectives: Object.fromEntries(levels.map((l) => [l, [5, 5]])), ...entry.requirements });
    }
    return curricula.get(id);
  }
  if (psychologyPlans[id]) {
    if (!curricula.has(id)) curricula.set(id, psychologyProgram(id));
    return curricula.get(id);
  }
  if (!engineering.programs[id]) return legacy;
  if (!curricula.has(id)) curricula.set(id, engineeringProgram(id));
  return curricula.get(id);
}

export function referenceLists(id) {
  if (planInfo(id)?.courseLists === 'engineering') {
    const { source, ...lists } = engineeringLists(id);
    return Object.entries(lists).map(([label, codes]) => ({ label: 'Engineering List ' + label, codes, source }));
  }
  const req = curriculumFor(id);
  return req.rules.filter((r) => r.list || r.codes || r.type === 'required').map((r) => ({
    label: r.title, codes: r.codes ?? (r.list ? req.lists[r.list].flat() : req.coreByLevel[r.level]), source: req.sources[r.source],
  }));
}

export function addMinor(requirements, archive, id) {
  const minor = registry.minors.find((m) => m.id === id);
  if (!minor) return requirements;
  const data = minor.requirements;
  if (!data) return addPsychologyMinor(requirements, archive, id);
  return addRequirements(requirements, data);
}

export function addEngineeringOption(requirements, degreePlan, id) {
  const option = availableOptions(degreePlan).find((entry) => entry.id === id);
  return option ? addRequirements(requirements, option.requirements) : requirements;
}

function addRequirements(requirements, data) {
  return { ...requirements, rules: [...requirements.rules, ...data.rules],
    lists: { ...requirements.lists, ...data.lists }, sources: { ...requirements.sources, ...data.sources },
    manualReview: [...requirements.manualReview, ...(data.manualReview ?? [])] };
}

export function addPsychologyMinor(requirements, archive, version) {
  if (!version) return requirements;
  const current = version === 'psych-2026';
  const disciplines = [['PSYCH 207'], ['PSYCH 261'], ['PSYCH 211'], ['PSYCH 238'], ['PSYCH 253', 'PSYCH 253R'], ['PSYCH 257', 'PSYCH 257R']];
  if (!current) {
    disciplines[3].push('PSYCH 338');
    disciplines[4].push('PSYCH 220R');
    disciplines[5].push('PSYCH 323R');
  }
  const psychologyCatalog = current ? courses : archive;
  const psych = Object.keys(psychologyCatalog).filter((code) => code.startsWith('PSYCH ') && psychologyCatalog[code][1] > 0);
  const lists = { ...requirements.lists };
  const rules = [...requirements.rules];
  for (const [id, title, count, codes] of [
    ['intro', 'Introductory psychology', 1, ['PSYCH 101', 'PSYCH 101R']],
    ['anchor', 'Cognition or physiology within the core', 1, disciplines.slice(0, 2).flat()],
    ['core', 'Three distinct core disciplines', 3, disciplines.flat()],
    ['upper', '300-level or higher', 1, psych.filter((code) => Number.parseInt(code.slice(6)) >= 300)],
    ['additional', 'Additional psychology units', 1, psych],
    ['total', 'Total psychology units', 4, psych],
  ]) {
    const list = 'psych-' + id;
    lists[list] = rows(codes);
    rules.push({ id: list, list, count, type: 'minor', title: 'Psychology minor · ' + title,
      description: ['upper','additional','total'].includes(id) ? `Complete ${count.toFixed(1)} units.` : title, source: 'minor' });
  }
  return { ...requirements, rules, lists, disciplines, checklist: !current,
    minorUnits: Object.fromEntries(psych.map((code) => [code, psychologyCatalog[code][1]])), sources: { ...requirements.sources, minor: current ? calendar + 'rJzve1RAin'
    : 'https://uwaterloo.ca/psychology/sites/default/files/uploads/documents/new_psych_minor_checklist.pdf' },
    manualReview: [...requirements.manualReview, { title: 'Psychology minor eligibility', source: 'minor',
      description: 'Confirm the 65% cumulative psychology average, residency and declaration-year eligibility.' }] };
}
