import { sampleCatalog } from './calendar.mjs';
import { parseCoursePrerequisites, prerequisiteChanges } from './model.mjs';
import snapshot from './uwflow-courses.json' with { type: 'json' };

export const catalogDate = snapshot.asOf;
export const formerCodes = snapshot.aliases;

const aliasesByCourse = new Map();
for (const [alias, code] of Object.entries(formerCodes)) {
  if (!aliasesByCourse.has(code)) aliasesByCourse.set(code, []);
  aliasesByCourse.get(code).push(alias);
}

export function calendarWithAliases(calendar) {
  const expanded = { ...calendar };
  for (const [code, aliases] of aliasesByCourse) {
    const record = calendar[code] ?? aliases.map((alias) => calendar[alias]).find(Boolean);
    if (!record) continue;
    for (const name of [code, ...aliases]) expanded[name] ??= record;
  }
  return expanded;
}

function dumpPrerequisites(code, record, known) {
  const { prereqs, prereqCodes = [] } = record;
  const parsed = parseCoursePrerequisites(prereqs);
  const [head, ...conditions] = prereqs?.split(/;|,\s*(?=level at least\b)/i) ?? [];
  // A separate restriction can qualify an otherwise complete course expression.
  const independentConditions = conditions.length && conditions.every((condition) =>
    !/^\s*(?:or|and|either)\b/i.test(condition) && !parseCoursePrerequisites(condition).references.length);
  const groups = (prereqs !== undefined && (independentConditions ? parseCoursePrerequisites(head) : parsed).groups)
    || undefined;
  const normalized = groups?.map(({ count, options }) => ({
    count, options: [...new Set(options.map((option) => formerCodes[option] ?? option))],
  }));
  const references = [...new Set([...parsed.references, ...prereqCodes].map((option) => formerCodes[option] ?? option))]
    .filter((option) => option !== code && known.has(option));
  const usable = normalized && (normalized.length || !references.length) && normalized.every(({ count, options }) =>
    options.length >= count && options.every((option) => option !== code && known.has(option)));
  return { groups: usable ? normalized : undefined, references, manualPrerequisites: !usable || Boolean(independentConditions) };
}

function calendarPrerequisites(code, text) {
  // Structured calendar clauses can be checked individually. Nested
  // alternatives and enrollment conditions still need review.
  const [direct] = text.split(/Complete (?:1|at least) of the following/);
  const groups = [];
  for (const match of direct.matchAll(/Must have completed (?:at least (\d+) of )?the following: ((?:[A-Z]+ \d{2,3}[A-Z]*\b[ ]*)+)/g)) {
    const options = match[2].trim().match(/[A-Z]+ \d+[A-Z]*/g);
    if (options.includes(code)) continue;
    if (match[1]) groups.push({ count: Number(match[1]), options });
    else groups.push(...options.map((option) => ({ count: 1, options: [option] })));
  }
  return {
    groups: groups.length || !text ? groups : sampleCatalog.get(code)?.groups,
    manualPrerequisites: Boolean(text && (!groups.length || /Enrolled in|minimum|level|Complete (?:\d+|at least) of the following/i.test(text))),
  };
}

export function createCourseCatalog(archive, additionalCourses = {}, calendarRecords = {}) {
  const codes = new Set([...Object.keys(snapshot.courses), ...Object.keys(archive), ...Object.keys(additionalCourses), ...sampleCatalog.keys()]);
  const catalog = new Map();
  for (const code of [...codes].sort()) {
    const canonical = formerCodes[code] ?? code;
    const record = snapshot.courses[canonical];
    const sample = sampleCatalog.get(code);
    const calendar = calendarRecords[code];
    const change = prerequisiteChanges[canonical];
    const course = {
      code, name: archive[code]?.[0] ?? record?.name ?? additionalCourses[code]?.[0] ?? sample?.name ?? code,
      record, calendar, aliases: aliasesByCourse.get(canonical) ?? [],
    };
    // The dump still links ECE 358 after Waterloo removed it from ECE 409.
    if (change) Object.assign(course, { groups: change.currentGroups, manualPrerequisites: true });
    else if (calendar) Object.assign(course, calendarPrerequisites(code, calendar.prerequisites));
    else if (record) {
      Object.assign(course, dumpPrerequisites(canonical, record, codes));
      if (record.prereqs === undefined && !course.references.length) course.groups ??= sample?.groups;
    } else course.groups = sample?.groups;
    course.manualReview = course.manualPrerequisites
      || !course.groups || Boolean(record?.coreqs || record?.coreqCodes || record?.antireqs || record?.antireqCodes);
    catalog.set(code, course);
  }
  return catalog;
}

export function indexCourseDependents(catalog, equivalents = formerCodes) {
  const index = new Map();
  const canonical = (code) => equivalents[code] ?? code;

  function prerequisiteRoles(groups, references) {
    const roles = new Map(references.map((code) => [canonical(code), 'reference']));
    for (const { count, options } of groups ?? []) {
      const required = count === options.length;
      for (const code of options.map(canonical)) {
        if (required || roles.get(code) !== 'required') roles.set(code, required ? 'required' : 'option');
      }
    }
    return roles;
  }

  for (const course of catalog.values()) {
    const { code, groups, calendar } = course;
    if (formerCodes[code] && catalog.has(formerCodes[code])) continue;
    const references = course.references ?? parseCoursePrerequisites(calendar?.prerequisites).references;
    const change = prerequisiteChanges[code];
    const current = prerequisiteRoles(groups, references);
    const prior = prerequisiteRoles(change?.priorGroups, []);
    for (const prerequisite of new Set([...current.keys(), ...prior.keys()])) {
      if (prerequisite === canonical(code) || !catalog.has(prerequisite)) continue;
      const dependents = index.get(prerequisite) ?? [];
      dependents.push({ code, role: current.get(prerequisite), priorRole: prior.get(prerequisite), effectiveTerm: change?.effectiveTerm });
      index.set(prerequisite, dependents);
    }
  }
  return index;
}
