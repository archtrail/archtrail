// archtrail viewer: theme toggle, index search and filters, and diagram pan/zoom.
// Plain browser JavaScript, no build step.

const THEME_KEY = 'archtrail-theme';
const MERMAID_MODULE = new URL('mermaid/mermaid.esm.min.mjs', import.meta.url).href;
const root = document.documentElement;

const themeButtons = [...document.querySelectorAll('[data-action="theme"]')];

/** The theme button is a toggle: pressed means dark. */
function syncThemeButtons() {
  for (const button of themeButtons) {
    button.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  }
}

function setTheme(theme) {
  root.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies to this page.
  }
  syncThemeButtons();
  document.dispatchEvent(new CustomEvent('archtrail:theme', { detail: theme }));
}

for (const button of themeButtons) {
  button.addEventListener('click', () =>
    setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'),
  );
}
syncThemeButtons();

// "/" focuses the page's search box, wherever it is.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('input, textarea, select')) return;
  const box = document.querySelector('#search, #list-search, #jump');
  if (!box) return;
  event.preventDefault();
  box.focus();
});

// Detail pages: the header search opens the list it belongs to, filtered.
const jump = document.getElementById('jump');
jump?.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  const query = jump.value.trim();
  location.href = query ? `${jump.dataset.jump}?q=${encodeURIComponent(query)}` : jump.dataset.jump;
});

// Index page: filter cards as the user types or picks a filter.
// The search and filters live in the URL (?q=&owner=&domain=&tag=), so results can be linked.

const search = document.getElementById('search');
if (search) initIndexSearch(search);

const listSearch = document.getElementById('list-search');
if (listSearch) initListSearch(listSearch);

function initIndexSearch(search) {
  const cards = [...document.querySelectorAll('.card')];
  const sections = [...document.querySelectorAll('[data-category]')];
  const selects = [...document.querySelectorAll('[data-filter]')];
  const elementJump = document.getElementById('element-jump');
  const elementJumpTerm = document.getElementById('element-jump-term');
  const counter = document.getElementById('search-count');
  const noResults = document.getElementById('no-results');

  const params = new URLSearchParams(location.search);
  search.value = params.get('q') ?? '';
  for (const select of selects) {
    const value = params.get(select.dataset.filter);
    if (value && [...select.options].some((option) => option.value === value)) {
      select.value = value;
    }
  }

  /** Whether a card passes the owner, domain and tag filters. */
  const passesFilters = (card, active) =>
    active.every(([name, value]) =>
      name === 'tag'
        ? JSON.parse(card.dataset.tags ?? '[]').includes(value)
        : card.dataset[name] === value,
    );

  const update = () => {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const active = selects.filter((s) => s.value).map((s) => [s.dataset.filter, s.value]);

    let visible = 0;
    for (const card of cards) {
      const match =
        passesFilters(card, active) && terms.every((term) => card.dataset.search.includes(term));
      card.hidden = !match;
      if (match) visible++;
    }
    for (const section of sections) {
      section.hidden = !section.querySelector('.card:not([hidden])');
    }

    // The same words, searched on the elements page.
    if (elementJump) {
      const query = search.value.trim();
      elementJump.hidden = !query;
      elementJump.href = `elements.html?q=${encodeURIComponent(query)}`;
      elementJumpTerm.textContent = query;
    }

    counter.textContent = terms.length || active.length ? `${visible} of ${cards.length}` : '';
    noResults.hidden = visible > 0;

    const next = new URLSearchParams();
    if (search.value.trim()) next.set('q', search.value.trim());
    for (const [name, value] of active) next.set(name, value);
    const query = next.toString();
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  };

  search.addEventListener('input', update);
  for (const select of selects) select.addEventListener('change', update);
  if (search.value || selects.some((select) => select.value)) update();
}

// Elements and decisions pages: filter the list as the user types or picks a kind.
// Both live in the URL (?q=&kind=).

function initListSearch(search) {
  const items = [...document.querySelectorAll('main [data-search]')];
  const sections = [...document.querySelectorAll('[data-category]')];
  const chips = [...document.querySelectorAll('[data-kind-filter]')];
  const counter = document.getElementById('search-count');
  const noResults = document.getElementById('no-results');

  const params = new URLSearchParams(location.search);
  search.value = params.get('q') ?? '';
  let kind = chips.some((chip) => chip.dataset.kindFilter === params.get('kind'))
    ? params.get('kind')
    : '';

  const update = () => {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const item of items) {
      const match =
        (!kind || item.dataset.kind === kind) &&
        terms.every((term) => item.dataset.search.includes(term));
      item.hidden = !match;
      if (match) visible++;
    }
    for (const section of sections) {
      section.hidden = !section.querySelector('[data-search]:not([hidden])');
    }
    for (const chip of chips) {
      chip.setAttribute('aria-pressed', String(chip.dataset.kindFilter === kind));
    }
    counter.textContent = terms.length || kind ? `${visible} of ${items.length}` : '';
    if (noResults) noResults.hidden = visible > 0;

    const next = new URLSearchParams();
    if (search.value.trim()) next.set('q', search.value.trim());
    if (kind) next.set('kind', kind);
    const query = next.toString();
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  };

  search.addEventListener('input', update);
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      kind = chip.dataset.kindFilter;
      update();
    });
  }
  if (search.value || kind) update();
}

// Diagram page.

const canvas = document.getElementById('canvas');
const stage = document.getElementById('stage');
if (canvas && stage) initDiagramPage(canvas, stage);

function initDiagramPage(canvas, stage) {
  const view = createPanZoom(canvas, stage);
  const display = createDisplay(stage, view);
  const history = createHistory(display, view);
  const elements = createPanel('elements', view);
  const decisions = createPanel('decisions', view);

  const actions = {
    'zoom-in': () => view.zoomBy(1.25),
    'zoom-out': () => view.zoomBy(0.8),
    fit: () => view.fit(),
    fullscreen: () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else canvas.requestFullscreen?.();
    },
    source: (button) => {
      const source = document.getElementById('source');
      source.hidden = !source.hidden;
      button.setAttribute('aria-pressed', String(!source.hidden));
      requestAnimationFrame(() => view.fit());
    },
    history: () => history?.toggle(),
    elements: () => elements?.toggle(),
    decisions: () => decisions?.toggle(),
    latest: () => history?.select(0),
  };
  for (const button of document.querySelectorAll('[data-action]')) {
    const action = actions[button.dataset.action];
    if (action) button.addEventListener('click', () => action(button));
  }
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => view.fit()));

  // Escape closes the side panel the focus is in, or else every open one.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const panels = [history, elements, decisions].filter((panel) => panel?.isOpen());
    const focused = panels.find((panel) => panel.contains(document.activeElement));
    for (const panel of focused ? [focused] : panels) panel.toggle({ returnFocus: true });
  });

  display.showInitial();
}

/** A side panel opened by its toolbar button, or by the first letter of its id. */
function createPanel(id, view) {
  const panel = document.getElementById(id);
  if (!panel) return undefined;
  const button = document.querySelector(`[data-action="${id}"]`);
  const toggle = ({ returnFocus = false } = {}) => {
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = !panel.hidden;
    button?.setAttribute('aria-pressed', String(!panel.hidden));
    if (panel.hidden && (returnFocus || hadFocus)) button?.focus();
    requestAnimationFrame(() => view.fit());
  };
  const isOpen = () => !panel.hidden;
  const contains = (node) => panel.contains(node);
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input, textarea, select')) return;
    if (event.key === id[0]) {
      event.preventDefault();
      toggle();
    }
  });
  return { toggle, isOpen, contains };
}

/**
 * Shows one version of the diagram on the stage: Mermaid code rendered in the browser,
 * or a pre-rendered image, or an error. Later calls win over slower earlier ones.
 */
function createDisplay(stage, view) {
  const codeElement = document.getElementById('diagram-code');
  const mermaidTarget = document.getElementById('mermaid-target');
  const altText = document.querySelector('.topbar-title h1')?.textContent ?? 'Diagram';
  let mermaidModule = null;
  let mermaidCode = null;
  let renderCount = 0;
  let token = 0;

  const loadMermaid = () => {
    // Bundled with the site (assets/mermaid/), so pages work offline and under a strict CSP.
    mermaidModule ??= import(MERMAID_MODULE).then((m) => m.default);
    mermaidModule.catch(() => {
      mermaidModule = null; // allow a retry on the next render
    });
    return mermaidModule;
  };

  const drawMermaid = async (code, mine) => {
    mermaidCode = code;
    let mermaid;
    try {
      mermaid = await loadMermaid();
    } catch {
      if (mine === token)
        showError('Mermaid could not be loaded: assets/mermaid/ is missing from the site.');
      return;
    }
    if (mine !== token) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      ...mermaidTheme(),
    });
    try {
      const { svg } = await mermaid.render(`archtrail-mermaid-${++renderCount}`, code);
      if (mine !== token) return;
      mermaidTarget.innerHTML = svg;
      const drawing = mermaidTarget.querySelector('svg');
      fixSvgSize(drawing);
      // One image to a screen reader, named like the PlantUML <img>; the source panel has the text.
      drawing?.setAttribute('role', 'img');
      drawing?.setAttribute('aria-label', altText);
      hideError();
      view.fit();
    } catch (error) {
      if (mine !== token) return;
      mermaidTarget.innerHTML = '';
      showError(error?.message ?? String(error));
    }
  };

  const showImage = (src) => {
    let image = stage.querySelector('img');
    if (!image) {
      image = document.createElement('img');
      image.className = 'diagram-img';
      image.alt = altText;
      stage.replaceChildren(image);
    }
    hideError();
    if (image.getAttribute('src') !== src) image.src = src;
    if (image.complete) view.fit();
    else image.addEventListener('load', () => view.fit(), { once: true });
  };

  /** @param {{ code: string, image?: string, error?: string }} version */
  const show = (version) => {
    const mine = ++token;
    codeElement.textContent = version.code;
    if (mermaidTarget) {
      if (version.error) showError(version.error);
      else drawMermaid(version.code, mine);
    } else if (version.image) {
      showImage(version.image);
    } else {
      stage.replaceChildren();
      showError(version.error ?? 'This version could not be rendered.');
    }
  };

  const showInitial = () => {
    if (mermaidTarget) {
      drawMermaid(codeElement.textContent, ++token);
      document.addEventListener('archtrail:theme', () => {
        if (mermaidCode !== null) drawMermaid(mermaidCode, ++token);
      });
      return;
    }
    const image = stage.querySelector('img');
    if (image) showImage(image.getAttribute('src'));
  };

  return { show, showInitial };
}

/**
 * The version history panel. Versions load on demand; the ones next to the selected
 * version are fetched in the background so stepping through history feels instant.
 */
function createHistory(display, view) {
  const panel = document.getElementById('history');
  if (!panel) return undefined;

  const PREFETCH_RADIUS = 2;
  const list = panel.querySelector('.history-list');
  const items = [...list.querySelectorAll('[role="option"]')];
  const button = document.querySelector('[data-action="history"]');
  const banner = document.getElementById('version-banner');
  const bannerText = document.getElementById('version-banner-text');
  const texts = new Map();
  const images = new Map();
  let selected = 0;
  let token = 0;

  const fetchText = (url) => {
    if (!texts.has(url)) {
      const request = fetch(url).then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      });
      request.catch(() => texts.delete(url)); // retry next time
      texts.set(url, request);
    }
    return texts.get(url);
  };

  const preloadImage = (url) => {
    if (!url || images.has(url)) return;
    const image = new Image();
    image.src = url;
    images.set(url, image);
  };

  const prefetchAround = (index) => {
    for (let i = index - PREFETCH_RADIUS; i <= index + PREFETCH_RADIUS; i++) {
      const item = items[i];
      if (!item) continue;
      fetchText(item.dataset.code).catch(() => {});
      preloadImage(item.dataset.image);
    }
  };

  const select = async (index) => {
    const item = items[index];
    if (!item) return;
    items[selected]?.setAttribute('aria-selected', 'false');
    item.setAttribute('aria-selected', 'true');
    selected = index;
    list.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
    banner.hidden = index === 0;
    bannerText.textContent = `Viewing ${item.dataset.label}`;
    prefetchAround(index);

    const mine = ++token;
    let code;
    try {
      code = await fetchText(item.dataset.code);
    } catch (error) {
      if (mine === token)
        display.show({ code: '', error: `Could not load this version: ${error.message}` });
      return;
    }
    if (mine !== token) return;
    display.show({ code, image: item.dataset.image, error: item.dataset.error });
  };

  const toggle = ({ returnFocus = false } = {}) => {
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = !panel.hidden;
    button?.setAttribute('aria-pressed', String(!panel.hidden));
    if (!panel.hidden) {
      prefetchAround(selected);
      list.focus();
    } else if (returnFocus || hadFocus) {
      button?.focus();
    }
    requestAnimationFrame(() => view.fit());
  };

  items.forEach((item, index) => {
    item.addEventListener('click', () => select(index));
  });

  list.addEventListener('keydown', (event) => {
    const moves = {
      ArrowDown: selected + 1,
      ArrowUp: selected - 1,
      Home: 0,
      End: items.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    select(moves[event.key]);
  });

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input, textarea, select')) return;
    const handlers = {
      h: toggle,
      '[': () => select(selected + 1), // older
      ']': () => select(selected - 1), // newer
    };
    const handler = handlers[event.key];
    if (handler) {
      event.preventDefault();
      handler();
    }
  });

  // The newest versions are the likeliest to be opened: fetch them while the page is idle.
  (window.requestIdleCallback ?? ((callback) => setTimeout(callback, 1000)))(() =>
    prefetchAround(0),
  );

  return {
    select,
    toggle,
    isOpen: () => !panel.hidden,
    contains: (node) => panel.contains(node),
  };
}

/** Mermaid sizes SVGs relative to their container; give them their natural size instead. */
function fixSvgSize(svg) {
  if (!svg) return;
  const box = svg.viewBox?.baseVal;
  if (box?.width && box.height) {
    svg.setAttribute('width', String(box.width));
    svg.setAttribute('height', String(box.height));
  }
  svg.style.maxWidth = 'none';
}

function showError(message) {
  document.getElementById('render-error-message').textContent = message;
  document.getElementById('render-error').hidden = false;
  const source = document.getElementById('source');
  source.hidden = false;
  document.querySelector('[data-action="source"]')?.setAttribute('aria-pressed', 'true');
}

function hideError() {
  document.getElementById('render-error').hidden = true;
}

function createPanZoom(canvas, stage) {
  const MIN_SCALE = 0.05;
  const MAX_SCALE = 10;
  const PADDING = 24;
  // On a narrow screen, fitting a wide diagram makes its text unreadable: keep at least
  // this scale while the height still fits, and start at its left edge.
  const NARROW = 700;
  const READABLE = 0.45;
  let scale = 1;
  let x = 0;
  let y = 0;

  const apply = () => {
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };

  const zoomAt = (factor, cx, cy) => {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
    const ratio = next / scale;
    x = cx - (cx - x) * ratio;
    y = cy - (cy - y) * ratio;
    scale = next;
    apply();
  };

  const zoomBy = (factor) => zoomAt(factor, canvas.clientWidth / 2, canvas.clientHeight / 2);

  const fit = () => {
    const width = stage.offsetWidth;
    const height = stage.offsetHeight;
    if (!width || !height) return;
    const available = {
      width: Math.max(1, canvas.clientWidth - PADDING * 2),
      height: Math.max(1, canvas.clientHeight - PADDING * 2),
    };
    scale = Math.min(available.width / width, available.height / height, 2);
    if (canvas.clientWidth < NARROW && scale < READABLE) {
      scale = Math.max(scale, Math.min(READABLE, available.height / height));
    }
    x = width * scale <= available.width ? (canvas.clientWidth - width * scale) / 2 : PADDING;
    y = height * scale <= available.height ? (canvas.clientHeight - height * scale) / 2 : PADDING;
    apply();
  };

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
    },
    { passive: false },
  );

  let drag = null;
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('.render-error, .version-banner')) return;
    drag = { pointerX: event.clientX, pointerY: event.clientY, x, y };
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    x = drag.x + event.clientX - drag.pointerX;
    y = drag.y + event.clientY - drag.pointerY;
    apply();
  });
  const endDrag = () => {
    drag = null;
    canvas.classList.remove('dragging');
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', fit);

  canvas.addEventListener('keydown', (event) => {
    const step = 40;
    const handlers = {
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(0.8),
      0: fit,
      ArrowLeft: () => {
        x += step;
        apply();
      },
      ArrowRight: () => {
        x -= step;
        apply();
      },
      ArrowUp: () => {
        y += step;
        apply();
      },
      ArrowDown: () => {
        y -= step;
        apply();
      },
    };
    const handler = handlers[event.key];
    if (handler) {
      event.preventDefault();
      handler();
    }
  });

  let resizeFrame = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(fit);
  }).observe(canvas);

  return { fit, zoomBy };
}

/**
 * Mermaid's `base` theme drawn like the rest of the sheet: graphite linework on paper,
 * condensed labels. The accent is left out of the drawing; it is reserved for "now".
 * Colours come from the page tokens; Mermaid needs hex values to derive the rest.
 */
function mermaidTheme() {
  const dark = root.dataset.theme === 'dark';
  const style = getComputedStyle(root);
  const token = (name) => parseHex(style.getPropertyValue(name));
  const [ink, muted, surface, canvas, border] = [
    token('--text'),
    token('--muted'),
    token('--surface'),
    token('--canvas'),
    token('--border-strong'),
  ];
  if (!ink || !muted || !surface || !canvas || !border) return { theme: dark ? 'dark' : 'default' };
  const hex = toHex;
  return {
    theme: 'base',
    themeVariables: {
      darkMode: dark,
      background: hex(canvas),
      fontFamily: style.getPropertyValue('--sans').trim() || 'sans-serif',
      fontSize: '14px',
      primaryColor: hex(surface),
      primaryBorderColor: hex(ink),
      primaryTextColor: hex(ink),
      secondaryColor: hex(mix(ink, surface, 0.06)),
      secondaryBorderColor: hex(ink),
      tertiaryColor: hex(mix(ink, canvas, 0.03)),
      tertiaryBorderColor: hex(border),
      clusterBkg: hex(mix(ink, canvas, 0.025)),
      clusterBorder: hex(border),
      lineColor: hex(muted),
      textColor: hex(ink),
      titleColor: hex(ink),
      edgeLabelBackground: hex(canvas),
      actorBkg: hex(surface),
      actorBorder: hex(ink),
      actorTextColor: hex(ink),
      actorLineColor: hex(border),
      signalColor: hex(ink),
      signalTextColor: hex(ink),
      labelBoxBkgColor: hex(surface),
      labelBoxBorderColor: hex(ink),
      noteBkgColor: hex(surface),
      noteBorderColor: hex(muted),
      noteTextColor: hex(ink),
      sequenceNumberColor: hex(surface),
    },
    // Labels set like drawing annotations: Archivo, slightly condensed.
    themeCSS:
      '.nodeLabel, .edgeLabel, .label, .cluster-label, .actor, .messageText, .noteText, .loopText, text' +
      '{ font-stretch: 88%; } .cluster-label .nodeLabel { font-weight: 650; letter-spacing: .06em; text-transform: uppercase; font-size: 11px; }',
  };
}

function parseHex(value) {
  const hex = value.trim().replace('#', '');
  const full = hex.length <= 4 ? [...hex.slice(0, 3)].map((c) => c + c).join('') : hex.slice(0, 6);
  return /^[0-9a-f]{6}$/i.test(full)
    ? [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16))
    : null;
}

/** `amount` of `color` over `base`. */
function mix(color, base, amount) {
  return color.map((channel, i) => Math.round(channel * amount + base[i] * (1 - amount)));
}

function toHex(rgb) {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
