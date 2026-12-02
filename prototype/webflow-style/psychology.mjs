import records from './psychology-programs.json' with { type: 'json' };
import archived from './calendar-courses.json' with { type: 'json' };
import current from './calendar-courses-2026.json' with { type: 'json' };

export const psychologyPlans = records.degrees;
const base = 'https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog';
const levels = ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B'];
const scienceSubjects = ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'];
// These subjects are administered outside Arts. Unidentified transfer subjects need advisor review.
const outsideArts = new Set('ACTSC AE AHS BET AMATH ARCH ASTRN AVIA BIOL BME CHE CHEM CIVE CO CS EARTH ECE ENBUS ENVE ENVS ERS FARM GENE GEOE GEOG GERON HEALTH HLTH INDEV INTEG KIN MATBUS MATH ME MNS MSCI MSE MTHEL MTE NE OPTOM PHARM PHYS PLAN PMATH REC SCBUS SCI SE STAT STV SYDE'.split(' '));
const number = (code) => parseInt(code.split(' ')[1]);
const subject = (code) => code.split(' ')[0];

export function psychologyProgram(id) {
  const p = psychologyPlans[id];
  const arts = p.faculty === 'Arts';
  const catalog = p.year === 2024 ? archived : current;
  const codes = Object.keys(catalog).filter((c) => catalog[c][1] > 0 && !/^(COOP|PD|WKRPT) /.test(c));
  const psych = codes.filter((c) => subject(c) === 'PSYCH');
  const url = base + (p.year === 2024 ? '/archive/2024-2025' : '') + '#/programs/';
  const sources = { program: url + p.pid, faculty: url + (arts ? 'SyLzAe5R3' : 'BJod_8jW6') };
  const rules = [];
  const lists = {};
  function rule(id, type, title, count, eligible, source = 'program', extra = {}) {
    lists[id] = eligible.map((c) => [c]);
    rules.push({ id, type, list: id, title, count, source,
      description: type === 'elective' ? `Choose ${count} distinct course${count === 1 ? '' : 's'}.` : `Complete ${count} units.`, ...extra });
  }
  rules.push({ id: 'fixed', title: 'Required major courses', type: 'required', source: 'program', codes: p.fixed,
    description: 'Complete each listed course.' });
  for (const [i, group] of p.choices.entries()) {
    rule('choice-' + i, 'elective', group.codes.length <= 3 ? group.codes.join(' or ') : group.codes.includes('PSYCH 420') ? 'Advanced seminar or applied psychology' : 'Core disciplines',
      group.count, group.codes, group.codes.includes('COMMST 193') ? 'faculty' : 'program');
  }
  rule('upper-psych', 'elective', 'Additional 300-level or higher Psychology', p.upperCourses, psych.filter((c) => number(c) >= 300));
  rule('extra-psych', 'elective', 'Additional Psychology courses', p.additionalCourses, psych);
  rule('psych-units', 'listedUnits', 'Total Psychology units', p.psychUnits, psych);
  if (arts) {
    if (p.year === 2024) rules.push({ id: 'arts-first', type: 'required', title: 'Arts First communication', separateTerms: true, codes: ['ARTS 130', 'ARTS 140'],
      description: 'Complete both courses in separate terms.', source: 'faculty' });
    else rule('arts-first', 'elective', 'Arts First communication', 1, ['ARTS 160', 'ARTS 160E'], 'faculty');
    rule('senior', 'listedUnits', '200-level or higher across the degree', 8, codes.filter((c) => number(c) >= 200), 'faculty');
    for (const [i, b] of records.arts[p.year].entries()) {
      const eligible = codes.filter((c) => !['ARTS 130', 'ARTS 140', 'ARTS 160', 'ARTS 160E'].includes(c) &&
        (b.subjects.includes(subject(c)) || (i === 4 && outsideArts.has(subject(c)))));
      rule('breadth-' + i, 'breadth', b.name, b.units, eligible, 'faculty', { subjectCap: i === 3 ? 1 : undefined });
    }
  } else {
    rule('biology', 'elective', 'Additional first- or second-year Biology', 1, codes.filter((c) =>
      subject(c) === 'BIOL' && number(c) < 300 && catalog[c][1] === 0.5 && !['BIOL 225','BIOL 280'].includes(c)));
    const science = codes.filter((c) => scienceSubjects.includes(subject(c)) && !p.fixed.includes(c));
    rule('science-upper', 'listedUnits', 'Advanced Science within the Science block', 2,
      science.filter((c) => number(c) >= 300 && subject(c) !== 'SCI'));
    rule('science-pool', 'scienceUnits', 'Additional Science units', 5.25, science, 'program',
      { description: 'Include 2.0 advanced non-SCI units. Count up to 2.0 SCI units, 1.5 first-year lecture units and 1.25 lab units.' });
  }
  rules.push({ id: 'degree-units', type: 'academicUnits', count: p.totalUnits, title: 'Total degree units',
    description: arts ? 'Includes major, breadth and elective credit.' : 'Includes 9.0 Psychology units, 9.5 Science/Mathematics units including communication, and 2.5 elective units.',
    source: arts ? 'faculty' : 'program' });
  const manualReview = [{ title: 'Academic averages', description: `Confirm a 60% overall average and a ${p.majorAverage}% Psychology average.${arts ? '' : ' A 60% Science average is also required.'}`, source: 'program' }];
  if (arts) {
    manualReview.push({ title: 'Arts First timing and exceptions', description: p.year === 2024 ? 'Take one Arts First course by the end of 2A and both by the end of 3A, in separate terms. Confirm any transfer exemptions.' : 'Take Arts First by the end of 1B. Confirm any transfer exemptions or transition rules.', source: 'faculty' },
      { title: 'Breadth substitutions', description: 'Confirm language transfer credits, renamed subjects and courses with an unrecognized home faculty.', source: 'faculty' });
    if (p.year === 2024) manualReview.push({ title: 'Mathematics corequisite', description: 'Students without Grade 12 university mathematics or an approved equivalent take MATH 103 with PSYCH 291.', source: 'program' });
  }
  if (!arts || p.year === 2024) manualReview.push({ title: 'Declaration', description: arts
    ? 'To declare, complete 4.0 academic units, introductory Psychology and one core discipline course.'
    : 'Admission is normally reviewed after Year One. Confirm the required first-year Biology, Chemistry, Mathematics and Psychology courses and averages.', source: 'program' });
  if (p.program.includes('Honours')) manualReview.push({ title: 'Co-operative study only', source: 'faculty',
    description: `For co-op, complete four credited work terms including three standard terms. Take PD 1 before the first work term, ${arts ? 'PD 12' : 'PD 11'} in the first work term, and two additional PD courses in subsequent work terms.` });

  const study = levels.slice(0, p.years * 2);
  return { streams: p.program.includes('Honours') ? records.honoursStreams : undefined, program: p.program, calendar: p.year === 2024 ? '2024–25' : '2026–27', faculty: p.faculty, years: p.years,
    coreByLevel: Object.fromEntries(study.map((l) => [l, []])), termElectives: Object.fromEntries(study.map((l) => [l, [5, 5]])),
    rules, lists, manualReview, sources, outOfSequence: [], equivalents: {}, solveOrder: rules.map((r) => r.id), sample: Object.fromEntries(study.map((l, i) => [l, p.sample[i]])), regular: true };
}
