import { searchable } from './picker.mjs';
import { availableMinors, availableOptions, curriculumFor, planCatalog, planInfo, planLabel, suggestedDegreePlan } from './curricula.mjs';
import { createTerms, currentTermId, firstPlanYear, lastPlanYear, preloadCore, programStreams, termOrder } from './calendar.mjs';
import { courseOutcomeBadge, element } from './graph.mjs';
import { maxTermTarget } from './model.mjs';
import { describeTerm, entryCalendarYear, futureCoreStart, inferRange, inferSequence, levels, readTranscript, sequenceTargets, startCalendar } from './transcript.mjs';

export function attachOnboarding(createCalendar, rememberView, prefillExpected) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId('onboarding');
  const form = byId('setup-form');
  const file = byId('transcript-file');
  const current = byId('setup-current');
  const error = byId('setup-error');
  let records = [];
  let sequence;
  let targets;
  let range;
  let entryYear;
  let generation = 0;

  let excludedTerms = [];
  const field = (name) => byId(`setup-${name}`);
  const curriculum = field('curriculum');
  const syncDegree = searchable(curriculum, 'Search degree plans');
  const syncMinor = searchable(field('minor'), 'Search minors', true);
  field('entry').min = firstPlanYear;
  field('entry').max = lastPlanYear;
  function academicProfile() {
    return {
      faculty: field('faculty').value.trim(), program: field('program').value.trim(),
      minor: field('minor').value, engineeringOption: field('engineering-option').value, major: field('major').value.trim(),
      startTerm: field('entry').value && field('season').value ? `${field('entry').value}-${field('season').value.toLowerCase()}` : '',
    };
  }

  function curriculumOptions(previous) {
    const profile = academicProfile();
    const options = [new Option('Choose a degree plan', ''), ...planCatalog.map((p) =>
      new Option(planLabel(p), p.id)), new Option('Plan courses without degree rules', 'none')];
    curriculum.replaceChildren(...options);
    const match = suggestedDegreePlan(profile, entryCalendarYear(profile.startTerm));
    curriculum.value = options.some((o) => o.value === previous) ? previous : match?.id ?? '';
    syncDegree();

  }

  function streamOptions(previous) {
    const configured = curriculumFor(curriculum.value).streams;
    const streams = configured ? Object.entries(configured).map(([name, s]) => [name, s.study]) : Object.entries(programStreams[curriculum.value] ?? {});
    field('stream').replaceChildren(new Option('', ''), ...streams.map(([name]) => new Option(name, name)));
    byId('stream-field').hidden = !streams.length;
    field('stream').required = Boolean(streams.length);
    if (!streams.length) return;
    const levelsByOffset = records.filter((term) => !term.work && levels.includes(term.level))
      .map((term) => [levels.indexOf(term.level), termOrder(term.id) - termOrder(academicProfile().startTerm)]);
    const score = (offsets) => levelsByOffset.filter(([level, offset]) => offsets[level] === offset).length;
    const best = streams.sort((a, b) => score(b[1]) - score(a[1]))[0][0];
    field('stream').value = streams.some(([name]) => name === previous) ? previous : levelsByOffset.length ? best : '';
  }

  function step(review) {
    byId('setup-source').hidden = review;
    form.hidden = !review;
    for (const item of dialog.querySelectorAll('[data-step]')) {
      if (item.dataset.step === (review ? '2' : '1')) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    }
    error.textContent = '';
  }

  function renderTerms() {
    if (!range) return;
    const rows = [];
    const terms = createTerms(range, { entryYear, levels: sequence, records, excludedTerms, profile: academicProfile(), curriculum: curriculum.value, stream: field('stream').value });
    const firstTerm = records[0]?.id ?? academicProfile().startTerm;
    const visibleTerms = terms.filter(({ id }) => termOrder(id) >= termOrder(firstTerm));
    const recordedPlan = Object.fromEntries(records.map(({ id, courses }) => [id, courses.map(({ code }) => code)]));
    const previous = current.value;
    current.replaceChildren(...visibleTerms.map(({ id, level }) => new Option(describeTerm(id, level), id)));
    const today = currentTermId();
    const inferredCurrent = visibleTerms.some((term) => term.id === today) ? today : records.at(-1)?.id;
    current.value = visibleTerms.some((term) => term.id === previous) ? previous
      : inferredCurrent ?? visibleTerms.find((term) => term.level)?.id ?? visibleTerms[0]?.id ?? '';
    const example = !records.length && field('sample').checked && curriculumFor(curriculum.value).sample;
    const previewStart = records.length ? futureCoreStart(records, current.value) : -Infinity;
    const preview = example ? Object.fromEntries(terms.map((t) => [t.id, example[t.level] ?? []]))
      : curriculum.value !== 'none' ? preloadCore(recordedPlan, terms, previewStart, curriculumFor(curriculum.value).equivalents)
        : recordedPlan;
    for (const term of visibleTerms) {
      const row = element('tr');
      const title = element('th', '', term.label);
      title.scope = 'row';
      const record = records.find(({ id }) => id === term.id);
      if (record) {
        const detail = element('details');
        detail.append(element('summary', '', `${record.courses.length} recorded`));
        for (const { code, outcome } of record.courses) {
          const course = element('div', '', `${code} `);
          course.append(courseOutcomeBadge(outcome));
          detail.append(course);
        }
        title.append(detail);
      }
      const expected = (preview[term.id] ?? []).filter((code) => !recordedPlan[term.id]?.includes(code));
      if (expected.length) {
        const detail = element('details');
        detail.append(element('summary', '', `${expected.length} ${example ? 'example courses' : 'expected'}`), element('div', '', expected.join(', ')));
        title.append(detail);
      }
      const level = element('select');
      level.setAttribute('aria-label', `Suggested course set for ${term.label}`);
      level.append(new Option('None', ''), ...Object.keys(curriculumFor(curriculum.value).coreByLevel).map((value) => new Option(value, value)));
      level.value = term.level ?? '';
      level.onchange = () => {
        sequence[term.id] = level.value;
        const defaults = sequenceTargets(createTerms(range, { entryYear, levels: sequence, records, excludedTerms, profile: academicProfile(), curriculum: curriculum.value, stream: field('stream').value }), records);
        targets[term.id] = defaults[term.id];
        renderTerms();
      };
      const target = element('input');
      target.type = 'number'; target.min = 0; target.max = maxTermTarget; target.required = true;
      target.setAttribute('aria-label', `Course target for ${term.label}`);
      target.value = targets[term.id];
      target.oninput = () => { targets[term.id] = target.valueAsNumber; };
      for (const input of [level, target]) {
        const cell = element('td');
        cell.append(input);
        row.append(cell);
      }
      row.prepend(title);
      rows.push(row);
    }
    byId('setup-terms').replaceChildren(...rows);
  }

  function updateRange(draft) {
    const profile = academicProfile();
    const first = profile.startTerm;
    const year = entryCalendarYear(first);
    const degree = planInfo(curriculum.value);
    field('calendar-note').textContent = !first ? '' : degree && degree.year !== year
      ? `Entry calendar ${year}–${year + 1}. This plan models ${degree.year}–${degree.year + 1} requirements. Confirm that they apply to you.`
      : `Entry calendar ${year}–${year + 1}.`;
    if (!curriculum.value || !first || !field('entry').validity.valid) {
      range = undefined; sequence = {}; targets = {};
      current.replaceChildren(); byId('setup-terms').replaceChildren(); return;
    }
    entryYear = records.length ? inferRange(records).start : Number(first.slice(0, 4));
    const stream = field('stream').value;
    const hasWork = Boolean(curriculumFor(curriculum.value).streams?.[stream]?.work?.length);
    const inferredEnd = records.length ? inferRange(records).end : entryYear;
    const end = Math.max(inferredEnd, entryYear + (degree?.years ?? 1) + Number(hasWork));
    range = { start: Math.min(entryYear, Number(first.slice(0, 4))), end: Math.min(end, lastPlanYear) };
    const inferred = curriculum.value !== 'none' ? inferSequence(range, entryYear, records, excludedTerms, curriculum.value, stream, profile)
      : Object.fromEntries(records.filter((term) => term.level && !term.work).map((term) => [term.id, term.level]));
    sequence = draft?.sequence ?? inferred;
    const defaults = sequenceTargets(createTerms(range, { entryYear, levels: sequence, records, excludedTerms, profile, curriculum: curriculum.value, stream }), records);
    targets = Object.fromEntries(Object.entries(defaults).map(([id, value]) => [id, draft?.targets?.[id] ?? value]));
    error.textContent = '';
    renderTerms();
  }

  function review({ records: transcriptTerms = [], program = '', ...draft } = {}) {
    records = transcriptTerms;
    excludedTerms = draft.excludedTerms ?? [];
    const first = draft.startTerm || transcriptTerms[0]?.id;
    field('entry').value = draft.entry ?? first?.slice(0, 4) ?? '';
    field('season').value = draft.season ?? (first ? first[5].toUpperCase() + first.slice(6) : '');
    field('program').value = program;
    field('faculty').value = draft.faculty ?? '';
    field('major').value = draft.major ?? '';
    curriculumOptions(draft.curriculum);
    refreshPlanControls(draft.minor, draft.engineeringOption);
    field('sample').checked = draft.sample ?? false;
    streamOptions(draft.stream);
    byId('setup-name').value = draft.name ?? (records.length ? 'Transcript calendar' : '');
    const summary = [];
    if (records.length) summary.push(`${records.length} transcript terms through ${describeTerm(records.at(-1).id, records.at(-1).level)}.`);
    if (excludedTerms.length) summary.push(`Excluded for failed standing: ${excludedTerms.map((id) => describeTerm(id)).join(', ')}.`);
    if (records.length) summary.push('Co-op and PD courses pass with a CR grade. Other completed courses pass when attempted and earned units match.');
    byId('setup-record').textContent = summary.join(' ');
    current.replaceChildren();
    step(true);
    updateRange(draft);
    if (range && draft.current) {
      current.value = draft.current;
      renderTerms();
      const details = byId('setup-terms').querySelectorAll('details');
      for (const i of draft.expanded ?? []) if (details[i]) details[i].open = true;
    }
    (form.querySelector('input:invalid, select:invalid') ?? field('name')).focus();
    rememberView();
  }
  function refreshPlanControls(minor = field('minor').value, option = field('engineering-option').value) {
    const minors = availableMinors(curriculum.value);
    const picker = field('minor');
    picker.replaceChildren(new Option('', ''), ...minors.map((m) => new Option(m.name, m.id)));
    picker.value = minors.some((m) => m.id === minor) ? minor : '';
    picker.disabled = !minors.length;
    syncMinor();
    const options = availableOptions(curriculum.value);
    const optionPicker = field('engineering-option');
    optionPicker.replaceChildren(new Option('No option', ''), ...options.map(({ name, id }) => new Option(name, id)));
    optionPicker.value = options.some(({ id }) => id === option) ? option : '';
    optionPicker.parentElement.hidden = !options.length;
    field('sample').parentElement.hidden = !curriculumFor(curriculum.value).sample || Boolean(records.length);
  }
  field('entry').oninput = () => updateRange();
  field('season').onchange = () => updateRange();
  curriculum.onchange = () => {
    const plan = planInfo(curriculum.value);
    for (const key of ['faculty', 'program', 'major']) {
      if (plan || !records.length) field(key).value = plan?.[key] ?? '';
    }
    streamOptions(); refreshPlanControls(); updateRange();
  };
  field('stream').onchange = () => updateRange();
  current.onchange = renderTerms;
  field('sample').onchange = renderTerms;
  file.onchange = async () => {
    const picked = file.files[0];
    if (!picked) return;
    const token = ++generation;
    error.textContent = 'Reading transcript on this device…';
    try {
      const transcript = await readTranscript(picked);
      if (token === generation) review(transcript);
    } catch (reason) {
      if (token === generation) error.textContent = reason.name === 'Error' ? reason.message : 'Could not read this PDF. Choose a text-based, unlocked transcript.';
    } finally { file.value = ''; }
  };
  byId('setup-blank').onclick = () => { generation++; review(); };
  byId('setup-back').onclick = () => { step(false); file.focus(); };
  byId('setup-close').onclick = () => dialog.close();
  dialog.onclose = () => { generation++; file.value = ''; records = []; };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!range) return;
    const academic = Object.entries(sequence).filter(([id, level]) => level && Object.hasOwn(targets, id)
      && Number(id.slice(0, 4)) >= range.start && Number(id.slice(0, 4)) <= range.end).sort(([a], [b]) => termOrder(a) - termOrder(b));
    const data = startCalendar({ range, entryYear, sequence: Object.fromEntries(academic), targets, records,
      profile: academicProfile(), excludedTerms, curriculum: curriculum.value, stream: field('stream').value,
      currentTerm: current.value, sample: !records.length && field('sample').checked, prefillExpected: prefillExpected() });
    createCalendar(byId('setup-name').value.trim() || academicProfile().program || 'Degree calendar', data);
  };
  return {
    open(draft) {
      step(false);
      dialog.showModal();
      if (draft?.review || draft?.range) review(draft);
    },
    draft() {
      if (!dialog.open) return null;
      if (form.hidden) return {};
      return {
        review: true, entry: field('entry').value, season: field('season').value, sample: field('sample').checked, records, ...academicProfile(), excludedTerms, curriculum: curriculum.value, stream: field('stream').value, name: byId('setup-name').value,
        range, sequence, targets, current: current.value,
        expanded: [...byId('setup-terms').querySelectorAll('details')].flatMap((node, i) => node.open ? [i] : []),
      };
    },
  };
}
