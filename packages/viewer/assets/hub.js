// archtrail hub: highlights a system's arrows on the plan, and searches everything.
// Plain browser JavaScript, no build step.

// Plan: pointing at or focusing a system marks its arrows in redline, the selection colour.
for (const plan of document.querySelectorAll('svg.plan')) {
  const edges = [...plan.querySelectorAll('.plan-edge')];
  const select = (key) => {
    plan.classList.toggle('has-selection', key !== undefined);
    for (const system of plan.querySelectorAll('.plan-system')) {
      system.classList.toggle('is-now', system.dataset.system === key);
    }
    for (const edge of edges) {
      const on = key !== undefined && (edge.dataset.from === key || edge.dataset.to === key);
      edge.classList.toggle('is-now', on);
      edge.setAttribute('marker-end', on ? 'url(#plan-arrow-now)' : 'url(#plan-arrow)');
      // Drawn last, so selected arrows run over the others.
      if (on) edge.parentNode.appendChild(edge);
    }
  };
  for (const system of plan.querySelectorAll('.plan-system')) {
    system.addEventListener('pointerenter', () => select(system.dataset.system));
    system.addEventListener('focus', () => select(system.dataset.system));
    system.addEventListener('pointerleave', () => select(undefined));
    system.addEventListener('blur', () => select(undefined));
  }
}

// Drawings wider than their frame: fade the edge there is more of, so it reads as scrollable.
for (const frame of document.querySelectorAll('.plan-scroll')) {
  const mark = () => {
    const more = frame.scrollWidth - frame.clientWidth;
    if (more <= 1) delete frame.dataset.overflow;
    else if (frame.scrollLeft >= more - 1) frame.dataset.overflow = 'start';
    else if (frame.scrollLeft <= 1) frame.dataset.overflow = 'end';
    else frame.dataset.overflow = 'both';
  };
  frame.addEventListener('scroll', mark, { passive: true });
  new ResizeObserver(mark).observe(frame);
  mark();
}

// Search page: every system, element, diagram and decision of the hub, embedded in the page.
const box = document.getElementById('hub-search');
if (box) initSearch(box);

function initSearch(box) {
  const records = JSON.parse(document.getElementById('hub-records').textContent);
  const list = document.getElementById('hub-results');
  const empty = document.getElementById('hub-empty');
  const counter = document.getElementById('hub-search-count');
  const chips = [...document.querySelectorAll('[data-hub-kind]')];
  const order = { system: 0, element: 1, diagram: 2, decision: 3 };
  const labels = { system: 'System', element: 'Element', diagram: 'Diagram', decision: 'Decision' };
  const params = new URLSearchParams(location.search);
  let kind = params.get('kind') ?? '';
  box.value = params.get('q') ?? '';

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input, textarea, select')) return;
    event.preventDefault();
    box.focus();
  });

  // Same rules as searchHub in @archtrail/hub: every word must match; title matches first.
  const run = () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const chip of chips)
      chip.setAttribute('aria-pressed', String(chip.dataset.hubKind === kind));
    const url = new URL(location.href);
    url.searchParams.delete('q');
    url.searchParams.delete('kind');
    if (box.value.trim()) url.searchParams.set('q', box.value.trim());
    if (kind) url.searchParams.set('kind', kind);
    history.replaceState(null, '', url);

    list.replaceChildren();
    if (words.length === 0) {
      counter.textContent = '';
      empty.hidden = false;
      empty.textContent = `Type to search ${records.length} items.`;
      return;
    }
    const results = [];
    for (const record of records) {
      if (kind && record.k !== kind) continue;
      const title = record.t.toLowerCase();
      let score = 0;
      let all = true;
      for (const word of words) {
        if (title.startsWith(word)) score += 3;
        else if (title.includes(word)) score += 2;
        else if (record.x.includes(word)) score += 1;
        else {
          all = false;
          break;
        }
      }
      if (all) results.push([score, record]);
    }
    results.sort(
      ([sa, a], [sb, b]) =>
        sb - sa || order[a.k] - order[b.k] || a.t.localeCompare(b.t, 'en', { sensitivity: 'base' }),
    );
    const shown = results.slice(0, 100);
    for (const [, record] of shown) {
      const item = document.createElement('li');
      item.className = 'hub-result';
      const link = document.createElement(record.h ? 'a' : 'span');
      if (record.h) link.href = record.h;
      link.className = 'hub-result-link';
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = labels[record.k];
      const title = document.createElement('span');
      title.className = 'hub-result-title';
      title.textContent = record.t;
      const where = document.createElement('span');
      where.className = 'hub-result-where muted';
      where.textContent = [record.k === 'system' ? '' : record.s, record.d]
        .filter(Boolean)
        .join(' · ');
      link.append(badge, title, where);
      item.append(link);
      list.append(item);
    }
    counter.textContent =
      results.length > shown.length
        ? `${shown.length} of ${results.length}`
        : `${results.length} result${results.length === 1 ? '' : 's'}`;
    empty.hidden = results.length > 0;
    empty.textContent = 'Nothing matches every word.';
  };

  box.addEventListener('input', run);
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      kind = chip.dataset.hubKind;
      run();
    });
  }
  run();
}
