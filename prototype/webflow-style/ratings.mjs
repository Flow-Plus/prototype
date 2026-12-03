import scheduleData from './psychology-courses.json' with { type: 'json' };
import snapshot from './elective-ratings.json' with { type: 'json' };
import publicRatings from './uwflow-ratings.json' with { type: 'json' };
import offeringProjections from './ofcourse-offerings.json' with { type: 'json' };
import { seasons, termLabel, termOrder } from './calendar.mjs';

export { offeringProjections };
export const ratings = { ...snapshot.courses, ...publicRatings.courses };
export const offeringHistory = snapshot.offeringHistory;
export const offeringRevision = `${offeringHistory.retrieved}/${offeringProjections.sourceSha256}`;
const coverageStart = termOrder(offeringHistory.from);
const coverageEnd = termOrder(offeringHistory.publishedThrough);
const observedEnd = termOrder(offeringHistory.observedThrough);
const projectionColumns = new Map(offeringProjections.terms.map((term, index) => [term, index]));
const projectedModalities = new Set(['C', 'O', 'C/O']);

// Waterloo timetable IDs encode the year since 1900 and the term's starting month.
function calendarTerm(id) {
  const season = seasons[(id % 10 - 1) / 4];
  return `${1900 + Math.floor(id / 10)}-${season.toLowerCase()}`;
}

export const offerings = new Map(Object.entries(snapshot.courses).map(([code, data]) => {
  const terms = data.offeredTerms.map(calendarTerm);
  const history = terms.filter((term) => termOrder(term) <= observedEnd);
  const upcoming = terms.slice(history.length);
  const year = history.at(-1).slice(0, 4);
  const expected = seasons.filter((season) => history.includes(`${year}-${season.toLowerCase()}`));
  return [code, { history, upcoming, listed: new Set(terms), year, expected }];
}));

const scheduleTerms = new Set(Object.values(scheduleData.schedule).flat());
export const isPsychologyUndergraduate = (code) => /^PSYCH [1-4]\d{2}[A-Z]*$/.test(code);

export function hasOfferingData(code) {
  return offerings.has(code) || Object.hasOwn(offeringProjections.courses, code) || isPsychologyUndergraduate(code);
}

export function odysseyProjectedTerms(code) {
  const cells = offeringProjections.courses[code];
  return cells ? offeringProjections.terms.filter((_, index) => projectedModalities.has(cells[index])) : [];
}

export function offeringStatus(code, term) {
  if (isPsychologyUndergraduate(code) && scheduleTerms.has(term)) return scheduleData.schedule[code]?.includes(term) ? 'listed' : 'unlisted';
  const course = offerings.get(code);
  const order = termOrder(term);
  if (course?.listed.has(term)) return 'listed';
  if (course && order >= coverageStart && order <= coverageEnd) return 'unlisted';

  const cells = offeringProjections.courses[code];
  if (cells && projectionColumns.has(term)) {
    const projection = cells[projectionColumns.get(term)];
    if (projectedModalities.has(projection)) return 'odyssey-projected';
    return projection === '' ? 'odyssey-unavailable' : 'unknown';
  }
  if (!course || order === undefined || order <= coverageEnd) return 'unknown';
  return course.expected.some((season) => season.toLowerCase() === term.slice(5)) ? 'projected' : 'off-season';
}

export function allowsOffering(code, term) {
  const status = offeringStatus(code, term);
  return status !== 'unlisted' && status !== 'off-season' && status !== 'odyssey-unavailable';
}

export function offeringWarning(code, term) {
  return unavailableMessage(code, term, offeringStatus(code, term));
}

function unavailableMessage(code, term, status) {
  if (status === 'unlisted') return `No section is listed for ${termLabel(term)}.`;
  if (status === 'odyssey-unavailable') return `Waterloo OfCourse projects no offering for ${termLabel(term)}.`;
  if (status === 'off-season') {
    const { year, expected } = offerings.get(code);
    return `${termLabel(term)} is outside the projected seasons (${expected.join(', ')}, based on ${year}).`;
  }
  return '';
}

export function offeringEvidence(code, term) {
  const status = offeringStatus(code, term);
  const when = termLabel(term);
  switch (status) {
    case 'listed':
      if (isPsychologyUndergraduate(code) && term === '2027-spring') {
        return { tone: 'forecast', label: 'Preliminary listing', detail: `The preliminary Psychology timetable lists this course for ${when}.` };
      }
      return { tone: 'listed', label: 'Timetable listed', detail: `The bundled timetable lists a section for ${when}.` };
    case 'odyssey-projected':
      return { tone: 'forecast', label: 'OfCourse forecast', detail: `Waterloo OfCourse tentatively projects an offering for ${when}. Check the timetable when it is published.` };
    case 'projected':
      return { tone: 'forecast', label: 'Seasonal forecast', detail: `Past timetable listings suggest this course may run in ${when}. Check the timetable when it is published.` };
    case 'unknown': {
      const pending = offeringProjections.courses[code]?.[projectionColumns.get(term)] === '?';
      const detail = pending ? `Waterloo OfCourse marks ${when} as pending.` : `The available sources give no offering information for ${when}.`;
      return { tone: 'unknown', label: 'Offering unknown', detail };
    }
    default: {
      const labels = { unlisted: 'No listed section', 'off-season': 'Outside usual terms', 'odyssey-unavailable': 'Projected unavailable' };
      return { tone: 'unavailable', label: labels[status], detail: unavailableMessage(code, term, status) };
    }
  }
}

export function byRatings(a, b) {
  return (ratings[b]?.filled_count ?? 0) - (ratings[a]?.filled_count ?? 0)
    || (ratings[b]?.liked ?? 0) - (ratings[a]?.liked ?? 0);
}

export function ratingLabel(code, detailed = false) {
  const rating = ratings[code];
  if (!rating) return '';
  const metrics = detailed ? [['liked', 'liked'], ['useful', 'useful'], ['easy', 'easy']] : [['liked', 'liked']];
  const labels = metrics.flatMap(([field, label]) => rating[field] == null ? [] : [`${Math.round(100 * rating[field])}% ${label}`]);
  if (rating.filled_count) labels.unshift(`${rating.filled_count} ${rating.filled_count === 1 ? 'rating' : 'ratings'}`);
  return labels.join(' · ');
}
