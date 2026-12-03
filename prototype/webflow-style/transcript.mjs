import { createTerms, defaultYearRange, isRepeatableCourse, preloadCore, termLabel, termOrder, terms as sampleTerms } from './calendar.mjs';
import requirements from './degree-requirements.json' with { type: 'json' };
import { curriculumFor } from './curricula.mjs';
import { indexPlan, isAcademicCourse, nextCourseAttempt } from './model.mjs';

export const levels = Object.keys(requirements.coreByLevel);
export const programName = 'Software Engineering, Honours';

// Read physical rows, since PDF text items need not be emitted in reading order.
export function pageLines(items) {
  const rows = [];
  const positioned = items.filter((item) => item.str?.trim())
    .sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  for (const item of positioned) {
    const y = item.transform[5];
    if (!rows.length || rows.at(-1).y - y > 2) rows.push({ y, items: [] });
    rows.at(-1).items.push(item);
  }
  return rows.map((row) => row.items.sort((a, b) => a.transform[4] - b.transform[4])
    .map((item) => item.str.trim()).join(' ').replace(/\s+/g, ' '));
}

export async function readTranscript(file) {
  const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: false });
  try {
    const pdf = await task.promise;
    const lines = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      lines.push(...pageLines((await page.getTextContent()).items));
    }
    return parseTranscript(lines);
  } finally {
    await task.destroy();
  }
}

export function parseTranscript(lines) {
  const terms = {};
  let term;
  let table = false;
  for (const line of lines) {
    const heading = /^(Winter|Spring|Fall)\s+(\d{4})$/i.exec(line);
    if (heading) {
      const id = `${heading[2]}-${heading[1].toLowerCase()}`;
      term = terms[id] ??= { id, courses: [] };
      table = false;
      continue;
    }
    const degree = /^Program:\s*(.+)$/i.exec(line);
    if (!term) continue;
    if (degree) term.program = degree[1];
    const field = /^(Faculty|Major):\s*(.+)$/i.exec(line);
    if (field) term[field[1].toLowerCase()] = field[2];
    if (/^Academic Standing:\s*Failed\b/i.test(line)) term.failedStanding = true;
    const study = /Level:\s*([1-4][AB])\b.*?Form Of Study:\s*(.+)/i.exec(line);
    if (study) {
      term.work = /co-?op work/i.test(study[2]);
      term.level = study[1].toUpperCase();
    }
    if (/^Course\s+Description\b/i.test(line)) { table = true; continue; }
    if (/^(?:Term (?:GPA|Totals)|Academic Standing|Milestones|Scholarships|End of Undergraduate)/i.test(line)) table = false;
    const row = table && /^([A-Z]{2,12})\s*(\d{1,4}[A-Z]?)\s+(.+)$/.exec(line);
    if (!row) continue;
    const units = /\s+(\d+\.\d+)\s+(\d+\.\d+)(?:\s+([\dA-Z+-]+))?$/.exec(row[3]);
    const grade = units?.[3];
    const attempted = units ? Number(units[1]) : null;
    const earned = units ? Number(units[2]) : null;
    const creditGraded = ['COOP', 'PD'].includes(row[1]);
    const pending = ['IP', 'INC', 'UR'].includes(grade) || (creditGraded ? !grade : !units);
    const passed = creditGraded ? grade === 'CR' : attempted === earned;
    const outcome = pending ? 'enrolled' : passed ? 'passed' : 'failed';
    term.courses.push({ code: `${row[1]} ${row[2]}`, name: row[3].slice(0, units?.index).trim(), attempted, earned, outcome, ...(creditGraded && grade ? { grade } : {}) });
  }
  const ordered = Object.values(terms).sort((a, b) => termOrder(a.id) - termOrder(b.id));
  if (!ordered.some(({ courses }) => courses.length)) throw new Error('No course rows were found. Choose a text-based Waterloo transcript.');
  const records = ordered.filter((term) => !term.failedStanding);
  const excludedTerms = ordered.filter((term) => term.failedStanding).map(({ id }) => id);
  const latest = records.at(-1) ?? {};
  const program = latest.program ?? '';
  const se = isSoftwareEngineering(program);
  const ce = /computer engineering/i.test(program);
  const faculty = latest.faculty ?? (se || ce ? 'Engineering' : /bachelor of arts|\barts\b/i.test(program) ? 'Arts' : /bachelor of science|\bbsc\b/i.test(program) ? 'Science' : /math|data science|computer science/i.test(program) ? 'Mathematics' : '');
  const major = latest.major ?? ['Software Engineering', 'Computer Engineering', 'Data Science', 'Computer Science', 'Psychology']
    .find((name) => program.toLowerCase().includes(name.toLowerCase())) ?? '';
  return { program, faculty, major, startTerm: ordered[0].id, records, excludedTerms };
}

export function isSoftwareEngineering(program) {
  return /\bsoftware engineering\b/i.test(program);
}

export function entryCalendarYear(startTerm) {
  return Number(startTerm.slice(0, 4)) - Number(!startTerm.endsWith('-fall'));
}

export function futureCoreStart(records, currentTerm) {
  if (!records.length) return termOrder(currentTerm) ?? -Infinity;
  const completed = records.filter(({ courses }) => courses.some(({ outcome }) => outcome !== 'enrolled'));
  const lastCompleted = termOrder(completed.at(-1)?.id) ?? -Infinity;
  return Math.max(lastCompleted, termOrder(currentTerm) ?? -Infinity) + 1;
}

export function inferRange(records, today = new Date()) {
  const byLevel = new Map(sampleTerms.filter((term) => term.level).map((term) => [term.level, term.year]));
  const academic = records.filter((term) => !term.work && byLevel.has(term.level));
  const first = academic[0];
  const last = academic.at(-1);
  const start = first ? Number(first.id.slice(0, 4)) - (byLevel.get(first.level) - defaultYearRange.start)
    : Number(records[0]?.id.slice(0, 4)) || today.getFullYear();
  const remainingYears = last ? defaultYearRange.end - byLevel.get(last.level) : 0;
  return {
    start: Math.min(start, Number(records[0]?.id.slice(0, 4)) || start),
    end: Math.max(start + defaultYearRange.end - defaultYearRange.start,
      last ? Number(last.id.slice(0, 4)) + remainingYears : start, Number(records.at(-1)?.id.slice(0, 4)) || start),
  };
}

export function inferSequence(range, entryYear, records = [], excludedTerms = [], curriculum, stream, profile) {
  const levels = Object.keys(curriculumFor(curriculum).coreByLevel);
  const all = createTerms(range, { entryYear, excludedTerms, curriculum, stream, profile });
  const recorded = new Map(records.map((term) => [term.id, term]));
  const anchors = new Map(records.filter((term) => !term.work && levels.includes(term.level)).map((term) => [term.level, term.id]));
  const sequence = {};
  let last = -Infinity;
  for (const [index, level] of levels.entries()) {
    const anchor = anchors.get(level);
    const next = levels.slice(index + 1).map((key) => anchors.get(key)).find(Boolean);
    const available = all.filter(({ id }) => termOrder(id) > last && (!next || termOrder(id) < termOrder(next)) && !recorded.has(id));
    const nominal = all.find((term) => term.level === level);
    const id = anchor ?? (available.find((term) => termOrder(term.id) >= termOrder(nominal?.id)) ?? available.at(-1))?.id;
    if (id && all.some((term) => term.id === id)) {
      sequence[id] = level;
      last = termOrder(id);
    }
  }
  return sequence;
}

export function startCalendar({ range, entryYear, sequence, targets, records = [], currentTerm, profile, excludedTerms = [], curriculum, stream, sample = false, prefillExpected = false }) {
  const setup = { entryYear, levels: sequence, currentTerm, imported: records.length > 0, records, profile, excludedTerms, curriculum, stream };
  const terms = createTerms(range, setup);
  const plan = Object.fromEntries(terms.map(({ id }) => [id, []]));
  const outcomes = {};
  const courses = [];
  const attempts = new Set();
  const attemptTopics = {};
  for (const term of records) {
    for (const { code, name, outcome } of term.courses) {
      const attempt = nextCourseAttempt(code, attempts);
      attempts.add(attempt);
      plan[term.id].push(attempt);
      outcomes[attempt] = outcome;
      if (name && isRepeatableCourse(code)) attemptTopics[attempt] = name;
      courses.push({ code, name });
    }
  }
  const last = records.at(-1);
  if (last) {
    const transcriptLimit = termOrder(last.id) + Number(!last.courses.some((course) => course.outcome === 'enrolled'));
    setup.solveFrom = Math.max(transcriptLimit, termOrder(currentTerm) ?? transcriptLimit);
  }
  const example = !records.length && sample && curriculumFor(curriculum).sample;
  if (example) for (const term of terms) {
    plan[term.id] = [...(example[term.level] ?? [])];
    targets[term.id] = Math.max(targets[term.id] ?? 0, plan[term.id].length);
  }
  if (!example && prefillExpected && curriculum !== 'none') {
    const start = records.length ? futureCoreStart(records, currentTerm) : -Infinity;
    const suggested = preloadCore(plan, terms, start, curriculumFor(curriculum).equivalents);
    for (const { id } of terms) {
      const available = (targets[id] ?? 0) - plan[id].filter(isAcademicCourse).length;
      if (available > 0) plan[id].push(...suggested[id].slice(plan[id].length, plan[id].length + available));
    }
  }
  return {
    setup, yearRange: range, plan, equivalents: curriculumFor(curriculum).equivalents,
    hideZero: Boolean(curriculumFor(curriculum).regular), targets, outcomes, courses, attemptTopics,
  };
}

export function readRepeatedCourseNotes(inputs) {
  const storedNotes = inputs?.termDetails?.notes;
  if (!storedNotes) return inputs;
  let migrated;
  const attempts = indexPlan(inputs.plan ?? {});
  for (const [term, notes] of Object.entries(storedNotes)) {
    if (!Array.isArray(inputs.plan?.[term]) || !Array.isArray(notes)) continue;
    for (const [index, note] of notes.entries()) {
      if (note?.body !== 'Earlier or repeated transcript attempt.') continue;
      const match = /^([A-Z]+ \d{1,4}[A-Z]*) · (passed|failed|enrolled)$/.exec(note.title);
      if (!match) continue;
      migrated ??= { ...inputs, plan: { ...inputs.plan }, outcomes: { ...inputs.outcomes },
        termDetails: { ...inputs.termDetails, notes: { ...storedNotes } } };
      const attempt = nextCourseAttempt(match[1], attempts.keys());
      attempts.set(attempt, term);
      migrated.plan[term] = [...migrated.plan[term], attempt];
      if (migrated.termDetails.notes[term] === notes) migrated.termDetails.notes[term] = [...notes];
      migrated.termDetails.notes[term][index] = null;
      migrated.outcomes[attempt] = match[2];
    }
    if (migrated && migrated.termDetails.notes[term] !== notes) migrated.termDetails.notes[term] = migrated.termDetails.notes[term].filter(Boolean);
  }
  return migrated ?? inputs;
}

// Older transcript calendars preloaded an extra CS 241 into the prescribed 2A term.
// Keep recorded attempts and placements the student explicitly requested or moved.
export function readImportedPlan(inputs, setup) {
  const { plan, outcomes, preferences } = inputs;
  if (!setup?.imported || inputs.equivalents?.['CS 241E'] === 'CS 241' || !outcomes?.['CS 241E']
      || outcomes['CS 241'] || preferences?.['CS 241'] === 'required') return plan;
  const levelTerm = Object.keys(setup.levels ?? {}).find((id) => setup.levels[id] === '2A');
  const enrichedTerm = Object.keys(plan).find((id) => Array.isArray(plan[id]) && plan[id].includes('CS 241E'));
  if (!enrichedTerm || !Array.isArray(plan[levelTerm]) || !plan[levelTerm].includes('CS 241')
      || (outcomes['CS 241E'] === 'failed' && enrichedTerm !== levelTerm)) return plan;
  return { ...plan, [levelTerm]: plan[levelTerm].filter((code) => code !== 'CS 241') };
}

export function sequenceTargets(terms, records) {
  const recorded = new Map(records.map((term) => [term.id, term]));
  return Object.fromEntries(terms.map(({ id, target }) => {
    const term = recorded.get(id);
    return [id, term ? Math.max(target, term.courses.filter(({ code }) => isAcademicCourse(code)).length) : target];
  }));
}

export function describeTerm(id, level) {
  return [termLabel(id), level].filter(Boolean).join(' · ');
}
