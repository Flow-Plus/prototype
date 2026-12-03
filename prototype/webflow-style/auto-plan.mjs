import { attemptLabel, courseCode, courseCredit, termOrder } from './calendar.mjs';
import { degreeCourseSets, evaluateDegree, planningRules, requiredCodes } from './degree.mjs';
import { allowsOffering, byRatings, hasOfferingData, offeringWarning, offerings, offeringStatus, ratings } from './ratings.mjs';
import { explainMissing, isAcademicCourse, maxTermTarget, nextCourseAttempt, prerequisiteGroupsAt, requiredPrerequisiteGroups } from './model.mjs';

export const opinions = {
  required: { symbol: '✓', label: 'Must take', score: 0 },
  interested: { symbol: '+', label: 'Interested', score: 1 },
  neutral: { symbol: '=', label: 'Neutral', score: 0 },
  dislike: { symbol: '−', label: 'Prefer to avoid', score: -1 },
  banned: { symbol: '×', label: 'Ban', score: 0 },
};

function variety(code, seed) {
  let hash = seed ^ 0x9e3779b9;
  for (const char of code) hash = Math.imul(hash ^ char.charCodeAt(0), 0x45d9f3b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

function searchPlan({
  plan, timeline, activeTerms, targets, notes = {}, outcomes = {}, preferences = {},
  requirements, archive, requestsOnly = false, groups = {}, disabled = [], equivalents = requirements.equivalents ?? {},
  formerCodes = {}, seed = 0, lockedTerms = [], prerequisiteOverrides,
}, progress = () => {}) {
  const active = new Set(activeTerms);
  const disabledRules = new Set(disabled);
  const rules = planningRules(requirements).filter(({ id }) => !disabledRules.has(id));
  const termByLevel = new Map();
  for (const { id, level } of timeline) if (level && !termByLevel.has(level)) termByLevel.set(level, id);
  const coreByCode = new Map(rules.filter(({ type }) => type === 'required').flatMap((rule) =>
    requiredCodes(requirements, rule).map((code) => [code, termByLevel.get(rule.level)]),
  ));
  const pins = new Map(Object.entries(plan).flatMap(([term, codes]) => codes.map((code) => [code, term])));
  const repeats = new Map();
  for (const attempt of pins.keys()) {
    const code = courseCode(attempt);
    if (attempt === code) continue;
    if (!repeats.has(code)) repeats.set(code, []);
    repeats.get(code).push(attempt);
  }
  const capacities = new Map(timeline.map(({ id }) => {
    const limit = targets[id] ?? 0;
    return [id, Math.max(0, limit - (limit ? notes[id] ?? 0 : 0))];
  }));
  const openTerms = timeline.map(({ id }) => id).filter((id) => active.has(id) && capacities.get(id) > 0);
  const requested = Object.keys(preferences).filter((code) => preferences[code] === 'required');
  const score = (code) => opinions[preferences[code]]?.score ?? 0;
  const credit = (code) => courseCredit(archive, code, equivalents);
  const failedAfter = new Map();
  for (const [attempt, term] of pins) {
    if (outcomes[attempt] !== 'failed') continue;
    const key = credit(attempt);
    failedAfter.set(key, Math.max(failedAfter.get(key) ?? -Infinity, termOrder(term)));
  }
  const recoveryAttempts = new Map();
  const recoveryCount = (codes) => failedAfter.size ? codes.filter((code) => failedAfter.has(credit(code))).length : 0;
  const aliases = new Map();
  for (const [code, required] of Object.entries(equivalents)) {
    if (!aliases.has(required)) aliases.set(required, []);
    aliases.get(required).push(code);
  }
  const banned = (code) => preferences[courseCode(code)] === 'banned' || preferences[equivalents[courseCode(code)]] === 'banned';
  const canonical = (attempt) => equivalents[courseCode(attempt)] ?? courseCode(attempt);
  const ruleOptions = new Map(rules.filter(({ type }) => !requestsOnly && type !== 'required').map((rule) => [
    rule.id, degreeCourseSets(requirements, archive, rule, { equivalents }).flatMap((set) => set.options),
  ]));
  const evaluated = (state) => evaluateDegree(requirements, archive,
    new Map([...state].filter(([code]) => outcomes[code] !== 'failed')), { equivalents, disabledRules });
  const count = (state, term) => [...state].filter(([code, id]) => id === term && isAcademicCourse(code)).length;
  function earliestAttempt(state, code) {
    let earliest = outcomes[code] === 'failed' ? undefined : state.get(code);
    for (const attempt of repeats.get(code) ?? []) {
      const term = outcomes[attempt] === 'failed' ? undefined : state.get(attempt);
      if (term && (!earliest || termOrder(term) < termOrder(earliest))) earliest = term;
    }
    return earliest;
  }
  const position = (state, code) => {
    const required = formerCodes[courseCode(code)] ?? courseCode(code);
    let earliest = earliestAttempt(state, required);
    for (const alternate of aliases.get(required) ?? []) {
      const term = earliestAttempt(state, alternate);
      if (term && (!earliest || termOrder(term) < termOrder(earliest))) earliest = term;
    }
    if (requestsOnly && !earliest) {
      for (const [placed, term] of state) if (outcomes[placed] !== 'failed' && credit(placed) === credit(code)) return term;
    }
    return earliest;
  };
  const fulfilled = (state, code, term) => termOrder(position(state, code)) < termOrder(term);
  const courseGroups = (attempt, term) => {
    const code = courseCode(attempt);
    return requiredPrerequisiteGroups(code,
      prerequisiteGroupsAt(formerCodes[code] ?? code, term, groups[code] ?? groups[canonical(code)]), prerequisiteOverrides);
  };
  const unmetPrerequisites = (state, code, term) => courseGroups(code, term).filter(({ options, count }) =>
    options.filter((option) => fulfilled(state, option, term)).length < count);
  const warnings = (state) => [...state].filter(([code, term]) =>
    outcomes[code] !== 'passed' && outcomes[code] !== 'failed' && unmetPrerequisites(state, code, term).length,
  );
  const misses = (state) => requested.filter((code) => !position(state, code));
  const planScore = (state) => [...state.keys()].reduce((sum, code) => sum + score(code), 0);
  const totalProgress = (report) => report.rules.reduce((sum, rule) => sum + (rule.disabled ? 0 : rule.current / rule.target), 0);
  const isBetter = (left, right) => {
    if (!right) return true;
    for (let i = 0; i < left.length; i += 1) if (left[i] !== right[i]) return left[i] > right[i];
    return false;
  };
  let best;
  let bestRank;

  const attempts = 4;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const attemptSeed = seed + attempt * 131;
    let budget = 50000;
    let state = new Map(pins);
    const tie = (a, b) => variety(a, attemptSeed) - variety(b, attemptSeed);
    const byPreference = (a, b) => score(b) - score(a) || tie(a, b);
    const byLoad = (a, b) => Math.max(0, count(state, a) - 4) - Math.max(0, count(state, b) - 4) || tie(a, b);

    function withPrerequisites(base, code, term, trail) {
      let result = base;
      for (const group of courseGroups(code, term)) {
        const options = group.options;
        const earlier = options.filter((option) => fulfilled(result, option, term));
        const satisfied = requestsOnly ? [...new Map(earlier.map((c) => [credit(c), c])).values()] : earlier;
        let remaining = group.count - satisfied.length;
        if (requestsOnly) {
          for (const option of satisfied.slice(0, group.count)) {
            const withChain = place(result, option, undefined, termOrder(term), trail);
            if (!withChain) return null;
            result = withChain;
          }
        }
        if (remaining <= 0) continue;
        const choices = options.filter((option) => !fulfilled(result, option, term)).sort(byPreference);
        while (remaining > 0) {
          let bestChoice;
          let choiceRank;
          for (const option of choices) {
            if (fulfilled(result, option, term)) continue;
            const candidate = place(result, option, undefined, termOrder(term), trail);
            if (!candidate) continue;
            const rank = [result.size - candidate.size, ...(requestsOnly ? [Number(requested.includes(option))] : []), planScore(candidate)];
            if (isBetter(rank, choiceRank)) {
              bestChoice = candidate;
              choiceRank = rank;
            }
          }
          if (!bestChoice) return null;
          result = bestChoice;
          remaining -= 1;
        }
      }
      return result;
    }

    function place(base, code, allowed, before = Infinity, trail = new Set()) {
      if (--budget < 0 || trail.has(canonical(code))) return null;
      const existing = position(base, code);
      if (existing) {
        if (termOrder(existing) >= before) return null;
        if (!requestsOnly) return base;
        const placed = [...base.keys()].find((c) => credit(c) === credit(code) && base.get(c) === existing && outcomes[c] !== 'failed');
        if (outcomes[placed] === 'passed') return base;
        return withPrerequisites(base, placed, existing, new Set([...trail, canonical(placed)]));
      }
      if ((base.has(code) && outcomes[code] !== 'failed') || banned(code) || !isAcademicCourse(code)) return null;
      if ([...base].some(([chosen]) => outcomes[chosen] !== 'failed' && credit(chosen) === credit(code))) return null;
      const course = canonical(code);
      const suggestedTerm = coreByCode.get(course);
      const nextTrail = new Set([...trail, course]);
      const afterFailure = failedAfter.get(credit(code)) ?? -Infinity;
      const available = (allowed ?? openTerms).filter((term) => active.has(term) && termOrder(term) > afterFailure && termOrder(term) < before
        && allowsOffering(code, term)
        && count(base, term) < capacities.get(term));
      if (!allowed) available.sort((a, b) => {
        if (a === suggestedTerm || b === suggestedTerm) return a === suggestedTerm ? -1 : 1;
        if (before !== Infinity) return termOrder(b) - termOrder(a);
        return Math.max(0, count(base, a) - 4) - Math.max(0, count(base, b) - 4) || tie(a, b);
      });
      let bestPlacement;
      let placementRank;
      let attemptId = code;
      if (base.has(code) && available.length) {
        if (!recoveryAttempts.has(code)) {
          const next = nextCourseAttempt(code, pins.keys());
          recoveryAttempts.set(code, next);
          repeats.set(code, [...(repeats.get(code) ?? []), next]);
        }
        attemptId = recoveryAttempts.get(code);
      }
      for (const term of available) {
        const result = withPrerequisites(new Map(base).set(attemptId, term), code, term, nextTrail);
        if (!result) continue;
        const rank = [base.size - result.size, planScore(result)];
        if (isBetter(rank, placementRank)) {
          bestPlacement = result;
          placementRank = rank;
        }
        if (result.size === base.size + 1) break;
      }
      return bestPlacement ?? null;
    }

    if (requestsOnly) {
      const missing = [];
      for (const code of [...requested].sort(tie)) {
        const next = place(state, code);
        if (next) state = next;
        else missing.push(code);
      }
      const rank = [-missing.length, -state.size, planScore(state)];
      if (isBetter(rank, bestRank)) { best = { state, missing }; bestRank = rank; }
      if (!missing.length) break;
      continue;
    }

    // Reserve room for the published sequence before moving courses that need another term.
    if (attempt < attempts - 1) {
      for (const [code, suggested] of coreByCode) if (suggested) state = place(state, code, [suggested]) ?? state;
    }
    for (const code of coreByCode.keys()) state = place(state, code) ?? state;

    // A pinned course can still need prerequisites. Passed and failed attempts are historical.
    for (const [code, term] of pins) {
      if (outcomes[code] === 'passed' || outcomes[code] === 'failed') continue;
      state = withPrerequisites(state, code, term, new Set([canonical(code)])) ?? state;
    }

    let report = evaluated(state);
    function pick(rule, choices, termsForChoice, priority) {
      const before = report.rules.find(({ id }) => id === rule.id);
      if (before.met || !termsForChoice.length) return false;
      const ranked = choices.filter((codes) => codes.some((code) => !position(state, code))
        && codes.every((code) => position(state, code) || !banned(code)))
        .sort((a, b) => {
          const needed = (codes) => codes.filter((code) => !position(state, code)).length;
          const knownWork = (codes) => codes.reduce((sum, code) =>
            sum + courseGroups(code).filter((group) => group.options.every((option) => !position(state, option))).length, 0);
          return recoveryCount(a) - recoveryCount(b) || needed(a) - needed(b) || knownWork(a) - knownWork(b)
            || score(b[0]) - score(a[0]) || byRatings(a[0], b[0]) || tie(a[0], b[0]);
        });
      let winner;
      let winnerReport;
      let winnerRank;
      let tried = 0;
      let evaluatedChoices = 0;
      for (const codes of ranked) {
        const missing = codes.filter((code) => !position(state, code));
        const eligible = termsForChoice.filter((term) => missing.every((code) => allowsOffering(code, term)));
        for (const term of eligible.slice(0, 5)) {
          let proposal = state;
          for (const code of codes) {
            proposal = place(proposal, code, [term]);
            if (!proposal) break;
          }
          if (!proposal || proposal === state) continue;
          evaluatedChoices += 1;
          const nextReport = evaluated(proposal);
          const next = nextReport.rules.find(({ id }) => id === rule.id);
          if (next.current <= before.current || nextReport.met < report.met) continue;
          const rank = [-recoveryCount(missing), state.size - proposal.size, totalProgress(nextReport), planScore(proposal),
            ratings[codes[0]]?.filled_count ?? 0, ratings[codes[0]]?.liked ?? 0,
            -Math.max(0, count(proposal, term) - 5), priority(term)];
          if (isBetter(rank, winnerRank)) {
            winner = proposal;
            winnerReport = nextReport;
            winnerRank = rank;
          }
          tried += 1;
        }
        if ((winner && tried >= 14) || evaluatedChoices >= 70 || budget < 0) break;
      }
      if (!winner) return false;
      state = winner;
      report = winnerReport;
      return true;
    }

    const byId = new Map(rules.map((rule) => [rule.id, rule]));
    const applyRule = (rule) => {
      const suggested = termByLevel.get(rule.level);
      const before = termOrder(termByLevel.get(rule.before));
      const from = termOrder(termByLevel.get(rule.fromLevel));
      const priority = (term) => Number(term === suggested || termOrder(term) < before || termOrder(term) >= from);
      const location = openTerms.filter((term) => count(state, term) < capacities.get(term));
      location.sort((a, b) => priority(b) - priority(a) || byLoad(a, b));
      const choices = ruleOptions.get(rule.id);
      return pick(rule, choices, location, priority);
    };

    for (const rule of rules.filter(({ core }) => core)) applyRule(rule);
    // Requested courses get first use of the capacity that remains after core placements.
    for (const code of requested.sort(tie)) {
      if (position(state, code)) continue;
      const ordered = [...openTerms].sort(byLoad);
      const next = place(state, code, ordered);
      if (next) {
        state = next;
        report = evaluated(state);
      }
    }

    const orderedIds = requirements.solveOrder ?? ['communication', 'mechanics', 'sustainability', 'science', 'impact', 'humanities',
      'technical-cs', 'technical-ece', 'technical-additional', 'demo-course', 'elective-total', 'academic-units'];
    const optionIds = rules.filter(({ type }) => type === 'engineeringOption').map(({ id }) => id);
    const remainingRules = [...new Set([...optionIds, ...orderedIds, ...byId.keys()])]
      .map((id) => byId.get(id)).filter((rule) => rule && rule.type !== 'required' && !rule.core);
    for (let round = 0; round < 2; round += 1) {
      for (const rule of remainingRules) {
        let additions = 0;
        while (additions < 15 && budget > 0 && applyRule(rule)) additions += 1;
      }
    }

    // A course can become redundant after another choice fills overlapping requirements.
    const baselineWarnings = new Set(warnings(state).map(([code]) => code));
    for (const code of [...state.keys()].filter((code) => !pins.has(code)).sort((a, b) => score(a) - score(b))) {
      const shorter = new Map(state);
      shorter.delete(code);
      if (misses(shorter).length > misses(state).length
        || warnings(shorter).some(([warning]) => !baselineWarnings.has(warning))) continue;
      const nextReport = evaluated(shorter);
      if (nextReport.rules.some((rule, i) => rule.current < report.rules[i].current)) continue;
      state = shorter;
      report = nextReport;
    }
    const rank = [-misses(state).length, report.met, totalProgress(report), -warnings(state).length, -state.size, planScore(state)];
    if (isBetter(rank, bestRank)) {
      best = { state, report };
      bestRank = rank;
    }
    progress((attempt + 1) / attempts);
  }

  if (requestsOnly) return {
    missing: best.missing,
    placements: best.missing.length ? [] : [...best.state].filter(([code]) => !pins.has(code)),
  };
  const issues = [];
  for (const { id, label } of timeline) {
    const target = targets[id] ?? 0;
    if (count(pins, id) + (target ? notes[id] ?? 0 : 0) > target) {
      issues.push(lockedTerms.includes(id) ? `${label} is locked and already exceeds its target.`
        : `${label} has more pinned classes or reserved slots than its target.`);
    }
  }
  for (const [code, term] of pins) {
    if (banned(code)) issues.push(`${attemptLabel(code)} is both pinned and banned.`);
    const warning = !outcomes[code] && offeringWarning(courseCode(code), term);
    if (warning) issues.push(`${attemptLabel(code)} is pinned. ${warning}`);
  }
  for (const [code, term] of warnings(best.state)) {
    const label = timeline.find(({ id }) => id === term)?.label ?? term;
    const missing = unmetPrerequisites(best.state, code, term);
    const placements = new Map(missing.flatMap(({ options }) => options.map((option) => [option, position(best.state, option)])));
    issues.push(`${attemptLabel(code)} in ${label}. ${explainMissing(missing, term, placements)}`);
  }
  const unscheduled = {};
  for (const code of misses(best.state)) {
    if (failedAfter.has(credit(code))) {
      unscheduled[code] = 'No later term fits this failed attempt’s retake. Check prerequisites, offerings and available slots.';
    } else if (openTerms.length && hasOfferingData(code) && !openTerms.some((term) => allowsOffering(code, term))) {
      const historical = offerings.get(code);
      unscheduled[code] = openTerms.some((term) => offeringStatus(code, term) === 'odyssey-unavailable')
        ? 'No open target term matches its offerings. Check the Waterloo OfCourse projections in course details.'
        : historical ? `No open target term matches its offerings. Projected seasons: ${historical.expected.join(', ')} (from ${historical.year}).`
          : 'No section is listed in the open target terms.';
    } else {
      unscheduled[code] = 'No placement fits the available slots and known prerequisites.';
    }
  }
  const suggestions = [...best.state].filter(([code]) => !pins.has(code));
  const unmet = best.report.rules.filter((rule) => !rule.disabled && !rule.met).map((rule) => rule.title);
  const missingRetakes = new Set(best.report.rules.flatMap(({ missing }) => missing ?? []).filter((code) => failedAfter.has(credit(code))));
  for (const code of missingRetakes) {
    if (!Object.hasOwn(unscheduled, code)) issues.push(`${code} needs a retake. No eligible later term fits the current plan.`);
  }
  if ((unmet.length || Object.keys(unscheduled).length) && !openTerms.some((term) => count(pins, term) < capacities.get(term))) {
    issues.push(active.size ? 'There are no free course slots in unlocked terms.' : 'There are no unlocked terms available to the solver.');
  }
  const fits = !issues.length && !unmet.length && !Object.keys(unscheduled).length;
  return { fits, suggestions: fits ? suggestions : [], unscheduled, issues, unmet, met: best.report.met, total: best.report.total };
}

export function scheduleRequested(inputs) {
  const locked = new Set(inputs.lockedTerms);
  return searchPlan({ ...inputs, requestsOnly: true, activeTerms: inputs.activeTerms.filter((id) => !locked.has(id)) });
}

// Try small changes first. Use a separate search for each counterfactual, so
// the editor and the failed solve never receive a relaxed target or placement.
export function solveAuto(inputs, progress = () => {}) {
  const locked = new Set(inputs.lockedTerms ?? []);
  const data = {
    ...inputs,
    activeTerms: inputs.activeTerms.filter((id) => !locked.has(id)),
    visibleTerms: (inputs.visibleTerms ?? inputs.activeTerms).filter((id) => !locked.has(id)),
  };
  const result = searchPlan(data, progress);
  result.lockedTerms = [...locked];
  result.alternatives = [];
  if (result.fits) return result;

  const active = new Set(data.activeTerms);
  const visible = new Set(data.visibleTerms ?? data.activeTerms);
  const used = (id) => (data.plan[id] ?? []).filter(isAcademicCourse).length;
  const notes = (id) => data.notes?.[id] ?? 0;
  const blocked = data.timeline.some(({ id }) => !visible.has(id) && used(id) > (data.targets[id] ?? 0))
    || Object.entries(data.plan).some(([term, courses]) => courses.some((code) => data.preferences?.[courseCode(code)] === 'banned'
      || (!data.outcomes?.[code] && !allowsOffering(courseCode(code), term))));
  if (blocked) return result;

  const candidates = data.timeline.filter(({ id }) => visible.has(id));
  const open = candidates.filter(({ id, target }) => (active.has(id) && target > 0) || data.targets[id] > 0 || used(id) > 0);
  const extra = candidates.find(({ id }) => active.has(id) && !data.targets[id] && !used(id)
    && termOrder(id) > (termOrder(open.at(-1)?.id) ?? -Infinity));

  const minimum = { ...data.targets };
  const program = { ...data.targets };
  const roomier = { ...data.targets };
  for (const { id, target } of open) {
    minimum[id] = Math.max(data.targets[id] ?? 0, used(id) + notes(id));
    program[id] = active.has(id) ? Math.max(minimum[id], target) : minimum[id];
    roomier[id] = active.has(id) ? Math.min(maxTermTarget, program[id] + 2) : minimum[id];
  }
  const trials = [minimum, program];
  if (extra) trials.push({ ...minimum, [extra.id]: 5 });
  trials.push(roomier);
  if (extra) trials.push({ ...roomier, [extra.id]: 5 });

  const tried = new Set([JSON.stringify(data.targets)]);
  for (const targets of trials) {
    const key = JSON.stringify(targets);
    if (tried.has(key) || Object.values(targets).some((value) => value > maxTermTarget)) continue;
    tried.add(key);
    const trial = searchPlan({ ...data, targets });
    if (!trial.fits) continue;

    const changes = {};
    for (const { id } of candidates) {
      const load = used(id) + notes(id) + trial.suggestions.filter(([, term]) => term === id).length;
      if (load > (data.targets[id] ?? 0) && targets[id] > (data.targets[id] ?? 0)) changes[id] = load;
    }
    if (!Object.keys(changes).length) continue;
    const trimmed = { ...data.targets, ...changes };
    if (JSON.stringify(trimmed) === key || searchPlan({ ...data, targets: trimmed }).fits) {
      result.alternatives.push(changes);
    } else {
      result.alternatives.push(Object.fromEntries(Object.entries(targets).filter(([id, value]) => value !== data.targets[id])));
    }
    break;
  }
  return result;
}
