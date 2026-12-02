import { searchable } from './picker.mjs';
import { curriculumFor, planCatalog, planLabel } from './curricula.mjs';
import { element } from './graph.mjs';

export function attachComparison(active) {
  const dialog = document.getElementById('compare-dialog');
  const picks = ['first', 'second'].map((key) => document.getElementById('compare-' + key));
  function render() {
    document.getElementById('compare-results').replaceChildren(...picks.filter((s) => s.value).map(({ value }) => {
      const p = curriculumFor(value);
      const article = element('article');
      article.append(element('h3', '', p.program), element('p', '', p.calendar));
      for (const r of p.rules.filter((r) => r.id !== 'demo-course')) {
        const section = element('details');
        const options = r.codes ?? p.lists[r.list]?.flat() ?? p.coreByLevel[r.level];
        section.append(element('summary', '', r.title + (r.count ? ' · ' + r.count : '')), element('p', '', r.description));
        if (options?.length) section.append(element('p', 'compare-options', options.join(', ')));
        article.append(section);
      }
      for (const r of p.manualReview) article.append(element('p', '', r.description));
      const link = element('a', '', 'Academic calendar'); link.href = p.sources.program; link.target = '_blank'; link.rel = 'noopener';
      article.append(link);
      return article;
    }));
  }
  const sync = picks.map((s) => {
    s.replaceChildren(new Option('', ''), ...planCatalog.map((p) => new Option(planLabel(p), p.id)));
    s.onchange = render;
    return searchable(s, 'Search degree plans', true);
  });
  for (const button of document.querySelectorAll('[data-compare]')) button.onclick = () => {
    const chosen = document.getElementById('onboarding').open ? document.getElementById('setup-curriculum').value : active;
    picks[0].value = planCatalog.some((p) => p.id === chosen) ? chosen : '';
    picks[1].value = '';
    sync.forEach((refresh) => refresh());
    render(); dialog.showModal();
  };
  document.getElementById('compare-close').onclick = () => dialog.close();
}
