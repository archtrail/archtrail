// archtrail viewer: theme toggle, index search, and diagram pan/zoom.
// Plain browser JavaScript, no build step.

const THEME_KEY = 'archtrail-theme';
const root = document.documentElement;

function setTheme(theme) {
  root.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies to this page.
  }
  document.dispatchEvent(new CustomEvent('archtrail:theme', { detail: theme }));
}

for (const button of document.querySelectorAll('[data-action="theme"]')) {
  button.addEventListener('click', () =>
    setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'),
  );
}

// Index page: filter cards as the user types.

const search = document.getElementById('search');
if (search) {
  const cards = [...document.querySelectorAll('.card')];
  const sections = [...document.querySelectorAll('[data-category]')];
  const counter = document.getElementById('search-count');
  const noResults = document.getElementById('no-results');

  const filter = () => {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const card of cards) {
      const match = terms.every((term) => card.dataset.search.includes(term));
      card.hidden = !match;
      if (match) visible++;
    }
    for (const section of sections) {
      section.hidden = !section.querySelector('.card:not([hidden])');
    }
    counter.textContent = terms.length ? `${visible} of ${cards.length}` : '';
    noResults.hidden = visible > 0;
  };

  search.addEventListener('input', filter);
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && document.activeElement !== search) {
      event.preventDefault();
      search.focus();
    }
  });
}

// Diagram page.

const canvas = document.getElementById('canvas');
const stage = document.getElementById('stage');
if (canvas && stage) initDiagramPage(canvas, stage);

function initDiagramPage(canvas, stage) {
  const view = createPanZoom(canvas, stage);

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
  };
  for (const button of document.querySelectorAll('[data-action]')) {
    const action = actions[button.dataset.action];
    if (action) button.addEventListener('click', () => action(button));
  }
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => view.fit()));

  const image = stage.querySelector('img');
  if (image) {
    if (image.complete) view.fit();
    else image.addEventListener('load', () => view.fit(), { once: true });
  }

  const mermaidTarget = document.getElementById('mermaid-target');
  if (mermaidTarget) renderMermaid(mermaidTarget, view);
}

async function renderMermaid(target, view) {
  const code = document.getElementById('diagram-code').textContent;
  let mermaid;
  try {
    ({ default: mermaid } = await import(target.dataset.mermaidSrc));
  } catch {
    showError('Mermaid could not be loaded. Check your network connection.');
    return;
  }

  let renderCount = 0;
  const draw = async () => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      ...mermaidTheme(),
    });
    try {
      const { svg } = await mermaid.render(`archtrail-mermaid-${++renderCount}`, code);
      target.innerHTML = svg;
      fixSvgSize(target.querySelector('svg'));
      hideError();
      view.fit();
    } catch (error) {
      target.innerHTML = '';
      showError(error?.message ?? String(error));
    }
  };

  await draw();
  document.addEventListener('archtrail:theme', draw);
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
    x = (canvas.clientWidth - width * scale) / 2;
    y = (canvas.clientHeight - height * scale) / 2;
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
    if (event.button !== 0 || event.target.closest('.render-error')) return;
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
 * Mermaid's `base` theme coloured from the site accent, so diagrams match the page.
 * Mermaid derives its remaining colours from these, and it needs hex values to do so.
 */
function mermaidTheme() {
  const dark = root.dataset.theme === 'dark';
  const accent = parseHex(getComputedStyle(root).getPropertyValue('--accent'));
  if (!accent) return { theme: dark ? 'dark' : 'default' };
  const [bg, text, muted] = dark
    ? [
        [16, 19, 25],
        [236, 236, 241],
        [154, 156, 171],
      ]
    : [
        [255, 255, 255],
        [24, 24, 27],
        [100, 100, 110],
      ];
  const tint = (amount) => toHex(mix(accent, bg, amount));
  return {
    theme: 'base',
    themeVariables: {
      darkMode: dark,
      background: toHex(bg),
      fontFamily: getComputedStyle(document.body).fontFamily,
      primaryColor: tint(dark ? 0.28 : 0.1),
      primaryBorderColor: toHex(mix(accent, bg, dark ? 0.75 : 0.85)),
      primaryTextColor: toHex(text),
      secondaryColor: toHex(mix([245, 158, 11], bg, dark ? 0.25 : 0.12)),
      tertiaryColor: toHex(mix(muted, bg, 0.1)),
      clusterBkg: tint(dark ? 0.08 : 0.04),
      clusterBorder: tint(dark ? 0.4 : 0.3),
      actorLineColor: tint(dark ? 0.5 : 0.4),
      lineColor: toHex(muted),
      textColor: toHex(text),
      noteBkgColor: toHex(mix([245, 158, 11], bg, dark ? 0.2 : 0.14)),
      noteBorderColor: toHex(mix([245, 158, 11], bg, 0.6)),
    },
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
