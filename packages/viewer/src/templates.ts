import type {
  Decision,
  DiagramFormat,
  DiagramSource,
  ElementKind,
  Page,
  ProjectElement,
  ProjectModel,
} from '@archtrail/core';
import { html, type Raw, raw } from './html.js';
import { renderMarkdown } from './markdown.js';

const FORMAT_LABELS: Readonly<Record<DiagramFormat, string>> = {
  mermaid: 'Mermaid',
  plantuml: 'PlantUML',
  drawio: 'draw.io',
  structurizr: 'Structurizr',
  d2: 'D2',
};

/**
 * Every page loads only its own files: no CDN, no inline scripts. Inline styles stay
 * allowed because Mermaid writes a `<style>` element into each SVG it renders, and the
 * page sets its accent colour in a `style` attribute.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** The arch every archtrail mark is drawn on (see brand/). */
const ARCH_PATH = 'M9 56V33a23 23 0 0 1 46 0v23';

/** Commits along the arch, oldest first: [cx, cy, r, opacity]. Generated with brand/logo-mark.svg. */
const COMMITS: readonly (readonly [number, number, number, number])[] = [
  [9, 56, 2.7, 0.5],
  [9, 42.84, 2.91, 0.56],
  [9.24, 29.7, 3.13, 0.63],
  [14.65, 17.9, 3.34, 0.69],
  [25.59, 10.91, 3.55, 0.75],
  [38.56, 10.96, 3.76, 0.81],
  [49.45, 18.02, 3.98, 0.88],
  [54.78, 29.85, 4.19, 0.94],
  [55, 43, 4.4, 1],
];

/** The archtrail mark: commits growing along an arch toward the current version. */
export const MARK = raw(
  `<svg class="mark" viewBox="0 0 64 64" fill="none" aria-hidden="true"><path class="mark-track" d="${ARCH_PATH}" stroke-width="2.5"/>` +
    `<g class="mark-commits">${COMMITS.map(([x, y, r, o]) => `<circle cx="${x}" cy="${y}" r="${r}" opacity="${o}"/>`).join('')}</g>` +
    '<circle class="mark-node" cx="55" cy="56" r="7.5"/></svg>',
);

/** Simplified mark for 24 px and below, where single commits are no longer visible. */
export const MARK_SMALL = raw(
  '<svg class="mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
    '<path class="mark-arch" d="M9 56V33a23 23 0 0 1 46 0v14" stroke-width="8" stroke-linecap="round"/>' +
    '<circle class="mark-node" cx="55" cy="56" r="7.5"/></svg>',
);

/** Graphite app icon with the node in the site's accent, as a data URI so the site needs no extra file. */
function favicon(accent: string): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#1d2124"/>' +
    '<defs><linearGradient id="f" x1="9" x2="55" y1="0" y2="0" gradientUnits="userSpaceOnUse">' +
    '<stop stop-color="#f3f4f1" stop-opacity=".4"/><stop offset="1" stop-color="#f3f4f1"/></linearGradient></defs>' +
    '<g transform="translate(11 9) scale(.66)"><path d="M9 56V33a23 23 0 0 1 46 0v14" fill="none" stroke="url(#f)" stroke-width="8" stroke-linecap="round"/>' +
    `<circle cx="55" cy="56" r="7.5" fill="${accent}"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const KIND_LABELS: Readonly<Record<ElementKind, string>> = {
  person: 'Person',
  system: 'System',
  container: 'Container',
  component: 'Component',
  database: 'Database',
  queue: 'Queue',
  node: 'Node',
  boundary: 'Boundary',
  element: 'Element',
};

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Grid-line letters for sections, as on a drawing set: A, B, …, Z, AA, AB, … */
export function gridLetter(index: number): string {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** Revision triangle, the drafting symbol for "changed in revision n". */
function revisionMark(label: string): Raw {
  return html`<svg class="rev" viewBox="0 0 20 18" aria-hidden="true"><path d="M10 1.6 18.6 16.4H1.4Z"/><text x="10" y="14.2">${label}</text></svg>`;
}

export interface LayoutOptions {
  pageTitle: string;
  accent: string;
  assets: string;
  bodyClass: string;
  body: Raw;
  /** More module scripts, relative to `assets`. */
  scripts?: readonly string[];
}

export function layout({
  pageTitle,
  accent,
  assets,
  bodyClass,
  body,
  scripts = [],
}: LayoutOptions): string {
  return html`<!doctype html>
<html lang="en" style="--accent: ${accent}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="archtrail">
<meta name="theme-color" content="#f3f4f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#14171a" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${favicon(accent)}">
<title>${pageTitle}</title>
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<script src="${assets}theme.js"></script>
<link rel="stylesheet" href="${assets}viewer.css">
<script type="module" src="${assets}viewer.js"></script>
${scripts.map(
  (script) => html`<script type="module" src="${assets}${script}"></script>
`,
)}</head>
<body class="${bodyClass}">
<a class="skip-link" href="#main">Skip to content</a>
${body}
</body>
</html>
`.value;
}

export const themeButton = html`<button type="button" class="icon-btn" data-action="theme" title="Toggle dark mode" aria-label="Dark mode" aria-pressed="false">◐</button>`;

/** How many of each the site has: the tab counts. */
export interface SiteCounts {
  diagrams: number;
  elements: number;
  decisions: number;
  /** Docs pages. */
  pages: number;
}

type Section = keyof SiteCounts;

/** Where the site starts, and so where the diagrams list and the Docs home live. */
export interface SiteNav {
  /** `docs`: the Docs home page is `index.html`, the diagrams list `diagrams.html`. */
  home: 'diagrams' | 'docs';
  /** Id of the Docs home page, the first page; absent without pages. */
  docsHome?: string;
}

const DEFAULT_NAV: SiteNav = { home: 'diagrams' };

/** The diagrams list, from the site root. */
export const diagramsHref = (nav: SiteNav) =>
  nav.home === 'docs' ? 'diagrams.html' : 'index.html';

/** A Docs page, from the site root: the home page is the site's index when it is home. */
export const docHref = (nav: SiteNav, id: string) =>
  nav.home === 'docs' && id === nav.docsHome ? 'index.html' : `p/${id}.html`;

function sections(nav: SiteNav): (readonly [Section, string, string])[] {
  const diagrams = ['diagrams', 'Diagrams', diagramsHref(nav)] as const;
  const docs = ['pages', 'Docs', nav.docsHome ? docHref(nav, nav.docsHome) : 'index.html'] as const;
  const rest = [
    ['elements', 'Elements', 'elements.html'],
    ['decisions', 'Decisions', 'decisions.html'],
  ] as const;
  return nav.home === 'docs' ? [docs, diagrams, ...rest] : [diagrams, ...rest, docs];
}

/** Divider tabs, as in a drawing binder: one per part of the site that has something in it. */
function siteTabs(
  section: Section,
  base: string,
  counts: SiteCounts,
  current: boolean,
  nav: SiteNav,
): Raw | '' {
  const tabs = sections(nav).filter(
    ([id]) => (id === 'diagrams' && nav.home === 'diagrams') || counts[id] > 0,
  );
  if (tabs.length < 2) return '';
  return html`<nav class="site-tabs" aria-label="Sections">
  <div class="site-tabs-inner">
    ${tabs.map(([id, label, href]) =>
      id === section
        ? html`<a class="tab is-active" href="${base}${href}" aria-current="${current ? 'page' : 'true'}">${label} <span class="count">${counts[id]}</span></a>`
        : html`<a class="tab" href="${base}${href}">${label} <span class="count">${counts[id]}</span></a>`,
    )}
  </div>
</nav>`;
}

interface PageHeaderOptions {
  siteTitle: string;
  /** Path from the page to the site root: `''` or `'../'`. */
  base: string;
  section: Section;
  counts: SiteCounts;
  heading: string;
  subtitle?: Raw | string;
  /** Detail pages: the list they belong to. */
  back?: { href: string; label: string };
  /** Detail pages: a search box that opens the list, filtered. */
  jump?: { href: string; placeholder: string };
  nav?: SiteNav;
}

/** The header of every page but a diagram's: mark, title, tools, then the tabs. */
function pageHeader({
  siteTitle,
  base,
  section,
  counts,
  heading,
  subtitle,
  back,
  jump,
  nav = DEFAULT_NAV,
}: PageHeaderOptions): Raw {
  return html`<header class="site-header">
  <div class="site-brand">
    <a class="home" href="${base}index.html" title="${siteTitle}" aria-label="${siteTitle}, ${nav.home === 'docs' ? 'home' : 'all diagrams'}">${MARK}</a>
    <div>
      ${back ? html`<a class="back-link" href="${back.href}"><span aria-hidden="true">←</span> ${back.label}</a>` : ''}
      <h1>${heading}</h1>
      ${subtitle ? html`<p class="muted">${subtitle}</p>` : ''}
    </div>
  </div>
  <div class="header-tools">
    ${
      jump
        ? html`<div class="search search-jump"><div class="search-field">
      <input id="jump" type="search" aria-keyshortcuts="/" data-jump="${jump.href}" placeholder="${jump.placeholder}" aria-label="${jump.placeholder}" autocomplete="off">
      <kbd class="search-kbd" aria-hidden="true">/</kbd>
    </div></div>`
        : ''
    }
    ${themeButton}
  </div>
</header>
${siteTabs(section, base, counts, !back, nav)}`;
}

/** A search box over the list below it, with the number of matches. */
function listSearch(placeholder: string): Raw {
  return html`<div class="search">
  <div class="search-field">
    <input id="list-search" type="search" aria-keyshortcuts="/" placeholder="${placeholder}" aria-label="${placeholder}" autocomplete="off">
    <kbd class="search-kbd" aria-hidden="true">/</kbd>
  </div>
  <span id="search-count" class="muted" aria-live="polite"></span>
</div>`;
}

export interface IndexPageOptions {
  title: string;
  accent: string;
  diagrams: readonly DiagramSource[];
  /** Elements to search, and to add to each diagram's search text. */
  model?: ProjectModel;
  decisions?: readonly Decision[];
  /** Counts the page does not know, such as the Docs pages. */
  counts?: Partial<SiteCounts>;
  nav?: SiteNav;
}

/** Counts for the tabs, from whatever a page knows. */
function siteCounts(
  counts: Partial<SiteCounts> | undefined,
  known: Partial<SiteCounts>,
): SiteCounts {
  return { diagrams: 0, elements: 0, decisions: 0, pages: 0, ...known, ...counts };
}

export function indexPage({
  title,
  accent,
  diagrams,
  model,
  decisions = [],
  counts: known,
  nav,
}: IndexPageOptions): string {
  const categories = groupByCategory(diagrams);
  const sheets = sheetNumbers(diagrams);
  const elements = model?.elements ?? [];
  const elementsOf = elementsByDiagram(elements);
  const counts = siteCounts(known, {
    diagrams: diagrams.length,
    elements: elements.length,
    decisions: decisions.length,
  });

  const content =
    diagrams.length === 0
      ? html`<p class="empty">No diagrams found. Add <code>.puml</code>, <code>.mmd</code> or Markdown files with <code>mermaid</code> or <code>plantuml</code> blocks.</p>`
      : html`
<div class="search">
  <div class="search-field">
    <input id="search" type="search" aria-keyshortcuts="/" placeholder="Search diagrams…" aria-label="Search diagrams, by title, path, owner or the elements they draw" autocomplete="off">
    <kbd class="search-kbd" aria-hidden="true">/</kbd>
  </div>
  <span id="search-count" class="muted" aria-live="polite"></span>
</div>
${filters(diagrams)}
${
  elements.length > 0
    ? html`<p class="search-hint"><a id="element-jump" class="count-link" href="elements.html" hidden>Search elements for “<span id="element-jump-term"></span>” →</a></p>`
    : ''
}
${categories.map(([category, items], section) => {
  const letter = gridLetter(section);
  return html`
<section class="category" data-category>
  <h2><span class="grid-bubble" aria-hidden="true">${letter}</span><span class="category-name">${category}</span><span class="count">${items.length}</span></h2>
  <ul class="cards">
    ${items.map((d) => {
      const sheet = sheets.get(d.id) ?? '';
      return html`<li class="card" data-search="${searchText(sheet, d, elementsOf.get(d.id))}" data-id="${d.id}"${filterData(d)}>
      <a href="d/${d.id}.html">
        <span class="card-sheet">${sheet}</span>
        <span class="badge" data-format="${d.format}">${FORMAT_LABELS[d.format]}</span>
        <span class="card-title">${d.title}</span>
        <span class="card-path">${d.path}</span>
      </a>
    </li>`;
    })}
  </ul>
</section>`;
})}
<p id="no-results" class="empty" hidden>No diagrams match your search.</p>`;

  return layout({
    pageTitle: title,
    accent,
    assets: 'assets/',
    bodyClass: 'page-index',
    body: html`
${pageHeader({
  siteTitle: title,
  base: '',
  section: 'diagrams',
  counts,
  heading: title,
  subtitle: `${plural(diagrams.length, 'diagram')} · ${plural(categories.length, 'section')}`,
  ...(nav && { nav }),
})}
<main id="main" class="container">${content}</main>
${titleBlock(title, [
  ['Sheets', diagrams.length],
  ['Sections', categories.length],
])}`,
  });
}

/** Title block: the box in the corner of every drawing sheet. */
export function titleBlock(project: string, cells: readonly [string, number][]): Raw {
  return html`<footer class="site-footer">
  <dl class="title-block">
    <div class="tb-project"><dt>Project</dt><dd>${project}</dd></div>
    ${cells.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}
    <div class="tb-drawn"><dt>Drawn with</dt><dd><a class="built-with" href="https://github.com/archtrail/archtrail">${MARK_SMALL}<span>archtrail</span></a></dd></div>
  </dl>
</footer>`;
}

/** Owner, domain and tag filters, for the values the diagrams use. Absent when none do. */
function filters(diagrams: readonly DiagramSource[]): Raw | '' {
  const values = (pick: (d: DiagramSource) => readonly string[]) =>
    [...new Set(diagrams.flatMap(pick))].sort((a, b) => a.localeCompare(b));
  const groups = [
    ['owner', 'Owner', values((d) => (d.metadata?.owner ? [d.metadata.owner] : []))],
    ['domain', 'Domain', values((d) => (d.metadata?.domain ? [d.metadata.domain] : []))],
    ['tag', 'Tag', values((d) => d.metadata?.tags ?? [])],
  ] as const;
  if (groups.every(([, , options]) => options.length === 0)) return '';
  return html`<div class="filters" role="group" aria-label="Filters">
  ${groups.map(([name, label, options]) =>
    options.length === 0
      ? ''
      : html`<label class="filter"><span class="label">${label}</span><select data-filter="${name}">
      <option value="">All</option>
      ${options.map((option) => html`<option value="${option}">${option}</option>`)}
    </select></label>`,
  )}
</div>`;
}

function filterData(d: DiagramSource): Raw {
  const { owner, domain, tags } = d.metadata ?? {};
  return html`${owner ? html` data-owner="${owner}"` : ''}${domain ? html` data-domain="${domain}"` : ''}${
    tags?.length ? html` data-tags="${JSON.stringify(tags)}"` : ''
  }`;
}

/** A link to an element's page, in a panel or a short list. */
function elementRow(element: ProjectElement, base: string): Raw {
  const diagrams = element.occurrences.map((occurrence) => occurrence.diagram);
  return html`<li class="element-row">
      <a class="element-link" href="${base}${element.key}.html">
        <span class="element-name">${element.label}</span>
        <span class="badge" data-kind="${element.kind}">${KIND_LABELS[element.kind]}</span>
        <span class="element-meta">${plural(new Set(diagrams).size, 'diagram')}</span>
      </a>
    </li>`;
}

/** An element as a card on the elements page, the same shape as a diagram card. */
function elementCard(element: ProjectElement, relations: number): Raw {
  const diagrams = new Set(element.occurrences.map((occurrence) => occurrence.diagram)).size;
  return html`<li class="card element-card" data-search="${elementSearchText(element)}" data-kind="${element.kind}">
      <a href="e/${element.key}.html">
        <span class="card-title">${element.label}</span>
        ${element.technology ? html`<span class="card-tech">${element.technology}</span>` : ''}
        <span class="card-path">${plural(diagrams, 'diagram')} · ${plural(relations, 'relation')}</span>
      </a>
    </li>`;
}

function elementSearchText(element: ProjectElement): string {
  return [
    element.label,
    ...element.names,
    element.key,
    KIND_LABELS[element.kind],
    element.technology ?? '',
  ]
    .join(' ')
    .toLowerCase();
}

/** Diagram id → labels and other names of its elements. */
function elementsByDiagram(elements: readonly ProjectElement[]): Map<string, string[]> {
  const byDiagram = new Map<string, string[]>();
  for (const element of elements) {
    for (const { diagram } of element.occurrences) {
      const names = byDiagram.get(diagram) ?? [];
      names.push(element.label, ...element.names);
      byDiagram.set(diagram, names);
    }
  }
  return byDiagram;
}

/** Sheet numbers, as on the index: the section letter and 101, 102, … within it. */
export function sheetNumbers(diagrams: readonly DiagramSource[]): Map<string, string> {
  const sheets = new Map<string, string>();
  groupByCategory(diagrams).forEach(([, items], section) => {
    items.forEach((d, i) => {
      sheets.set(d.id, `${gridLetter(section)}-${101 + i}`);
    });
  });
  return sheets;
}

export type DiagramRender =
  | { kind: 'image'; src: string }
  | { kind: 'mermaid' }
  | { kind: 'error'; message: string };

/** One row of the history panel. Paths are relative to the diagram page. */
export interface HistoryEntry {
  /** Missing for uncommitted changes. */
  commit?: string;
  date?: string;
  author?: string;
  subject: string;
  /** Diagram source of this version. */
  code: string;
  /** Rendered SVG, for PlantUML versions that rendered. */
  image?: string;
  /** Why a PlantUML version could not be rendered. */
  error?: string;
}

export interface DiagramPageOptions {
  siteTitle: string;
  accent: string;
  diagram: DiagramSource;
  render: DiagramRender;
  /** Newest first; the first entry is the version the page shows. */
  history?: readonly HistoryEntry[];
  /** The diagram's elements, each linking to its page. */
  elements?: readonly ProjectElement[];
  /** Decisions that link to the diagram. */
  decisions?: readonly Decision[];
  /** Other decisions that name one of its elements. */
  mentions?: readonly Decision[];
  nav?: SiteNav;
}

export function diagramPage({
  siteTitle,
  accent,
  diagram,
  render,
  history,
  elements = [],
  decisions = [],
  mentions = [],
  nav = DEFAULT_NAV,
}: DiagramPageOptions): string {
  const decisionCount = decisions.length + mentions.length;
  const showSource = render.kind === 'error';

  let stage: Raw;
  if (render.kind === 'image') {
    stage = html`<img class="diagram-img" src="${render.src}" alt="${diagram.title}">`;
  } else if (render.kind === 'mermaid') {
    stage = html`<div id="mermaid-target"></div>`;
  } else {
    stage = html``;
  }

  return layout({
    pageTitle: `${diagram.title} · ${siteTitle}`,
    accent,
    assets: '../assets/',
    bodyClass: 'page-diagram',
    body: html`
<header class="topbar">
  <a class="back" href="../${diagramsHref(nav)}" title="All diagrams"><span aria-hidden="true">←</span> <span>${siteTitle}</span></a>
  <div class="topbar-title">
    <h1>${diagram.title}</h1>
    <span class="badge" data-format="${diagram.format}">${FORMAT_LABELS[diagram.format]}</span>
    <span class="muted topbar-path">${diagram.path}</span>
  </div>
  <div class="tools" role="toolbar" aria-label="Diagram tools">
    <button type="button" class="icon-btn" data-action="zoom-out" title="Zoom out (-)" aria-label="Zoom out">−</button>
    <button type="button" class="icon-btn" data-action="zoom-in" title="Zoom in (+)" aria-label="Zoom in">+</button>
    <button type="button" class="icon-btn" data-action="fit" title="Fit to screen (0)" aria-label="Fit to screen">⤢</button>
    <button type="button" class="icon-btn" data-action="fullscreen" title="Fullscreen" aria-label="Fullscreen">⛶</button>
    <button type="button" class="icon-btn" data-action="source" title="Show source" aria-label="Show source" aria-pressed="${showSource ? 'true' : 'false'}">&lt;/&gt;</button>
    ${
      history
        ? html`<button type="button" class="icon-btn icon-btn-wide" data-action="history" title="Version history (h)" aria-label="Rev ${history.length}: version history" aria-pressed="false" aria-controls="history">Rev <span class="count">${history.length}</span></button>`
        : ''
    }
    ${
      elements.length > 0
        ? html`<button type="button" class="icon-btn icon-btn-wide" data-action="elements" title="Elements in this diagram (e)" aria-label="Elements ${elements.length}: in this diagram" aria-pressed="false" aria-controls="elements">Elements <span class="count">${elements.length}</span></button>`
        : ''
    }
    ${
      decisionCount > 0
        ? html`<button type="button" class="icon-btn icon-btn-wide" data-action="decisions" title="Decisions (d)" aria-label="Decisions ${decisionCount}: why it looks like this" aria-pressed="false" aria-controls="decisions">Decisions <span class="count">${decisionCount}</span></button>`
        : ''
    }
    ${themeButton}
  </div>
</header>
<main id="main" class="viewer">
  ${history ? historyPanel(history) : ''}
  ${
    elements.length > 0
      ? html`<aside id="elements" class="panel" hidden aria-label="Elements in this diagram">
    <h2>Elements <span class="count">${elements.length}</span></h2>
    <p class="muted panel-hint">Where else each one appears</p>
    <ul class="element-list panel-list">
      ${elements.map((element) => elementRow(element, '../e/'))}
    </ul>
  </aside>`
      : ''
  }
  ${
    decisionCount > 0
      ? html`<aside id="decisions" class="panel" hidden aria-label="Decisions">
    <h2>Decisions <span class="count">${decisionCount}</span></h2>
    <p class="muted panel-hint">Why it looks like this</p>
    <div class="panel-list">
      ${
        decisions.length > 0
          ? html`<ul class="decision-list">${decisions.map((d) => decisionRow(d, '../adr/'))}</ul>`
          : ''
      }
      ${
        mentions.length > 0
          ? html`<h3 class="panel-subhead label">Naming its elements</h3>
      <ul class="decision-list">${mentions.map((d) => decisionRow(d, '../adr/'))}</ul>`
          : ''
      }
    </div>
  </aside>`
      : ''
  }
  <p id="canvas-help" class="sr-only">Arrow keys pan, plus and minus zoom, 0 fits the diagram to the screen. With a mouse: drag to pan, scroll to zoom.</p>
  <div id="canvas" class="canvas" tabindex="0" role="group" aria-label="Diagram" aria-describedby="canvas-help">
    <div id="version-banner" class="version-banner" hidden>
      <span id="version-banner-text"></span>
      <button type="button" class="link-btn" data-action="latest">Back to latest</button>
    </div>
    <div id="stage" class="stage">${stage}</div>
    <div id="render-error" class="render-error"${render.kind === 'error' ? '' : ' hidden'}>
      <strong>This diagram could not be rendered.</strong>
      <pre id="render-error-message">${render.kind === 'error' ? render.message : ''}</pre>
    </div>
  </div>
  <aside id="source" class="source"${showSource ? '' : ' hidden'}>
    <pre tabindex="0" aria-label="Diagram source"><code id="diagram-code">${diagram.code}</code></pre>
  </aside>
</main>`,
  });
}

function historyPanel(entries: readonly HistoryEntry[]): Raw {
  return html`<aside id="history" class="history" hidden aria-label="Version history">
    <h2>Revisions <span class="count">${entries.length}</span></h2>
    <p class="muted history-hint">↑ ↓ to move, or <kbd>[</kbd> <kbd>]</kbd> anywhere</p>
    <ol class="history-list" role="listbox" aria-label="Versions" tabindex="0" aria-activedescendant="version-0">
      ${entries.map(
        (
          entry,
          index,
        ) => html`<li role="option" id="version-${index}" class="history-item${index === 0 ? ' is-current' : ''}${entry.error ? ' has-error' : ''}" aria-selected="${index === 0 ? 'true' : 'false'}"
          data-code="${entry.code}"${entry.image ? html` data-image="${entry.image}"` : ''}${entry.error ? html` data-error="${entry.error}"` : ''}
          data-label="${entry.commit ? `${entry.commit.slice(0, 7)} · ${shortDate(entry.date)}` : entry.subject}">
        ${revisionMark(String(entries.length - index))}
        <span class="history-subject">${entry.subject}</span>
        <span class="history-meta muted">${
          entry.commit
            ? html`<code>${entry.commit.slice(0, 7)}</code> · ${entry.author} · <time datetime="${entry.date ?? ''}">${shortDate(entry.date)}</time>`
            : 'Working copy, not committed yet'
        }</span>
      </li>`,
      )}
    </ol>
  </aside>`;
}

/** `2026-01-02T10:00:00+02:00` → `2026-01-02`: the author's local calendar date. */
function shortDate(date: string | undefined): string {
  return date?.slice(0, 10) ?? '';
}

function groupByCategory(diagrams: readonly DiagramSource[]): [string, DiagramSource[]][] {
  const groups = new Map<string, DiagramSource[]>();
  for (const diagram of diagrams) {
    const group = groups.get(diagram.category);
    if (group) group.push(diagram);
    else groups.set(diagram.category, [diagram]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Everything a search term can match on a card, lower-cased: metadata, and the names of
 * the diagram's elements.
 */
function searchText(sheet: string, d: DiagramSource, elements: readonly string[] = []): string {
  const { owner = '', domain = '', tags = [] } = d.metadata ?? {};
  return [sheet, d.title, d.category, d.path, d.format, owner, domain, ...tags, ...elements]
    .join(' ')
    .toLowerCase();
}

export interface ElementPageOptions {
  siteTitle: string;
  accent: string;
  element: ProjectElement;
  model: ProjectModel;
  diagrams: readonly DiagramSource[];
  /** Decisions that name the element. */
  decisions?: readonly Decision[];
  /** Tab counts; the decision count is unknown to this page otherwise. */
  counts?: Partial<SiteCounts>;
  nav?: SiteNav;
}

/** An element's page: where it appears, what it is called there, and what it talks to. */
export function elementPage({
  siteTitle,
  accent,
  element,
  model,
  diagrams,
  decisions = [],
  counts,
  nav,
}: ElementPageOptions): string {
  const byId = new Map(diagrams.map((d) => [d.id, d]));
  const sheets = sheetNumbers(diagrams);
  const labels = new Map(model.elements.map((e) => [e.key, e]));
  const appearances = element.occurrences.flatMap((occurrence) => {
    const diagram = byId.get(occurrence.diagram);
    return diagram ? [{ occurrence, diagram }] : [];
  });
  const metadata = (pick: (d: DiagramSource) => readonly string[]) => [
    ...new Set(appearances.flatMap(({ diagram }) => pick(diagram))),
  ];
  const facts: [string, readonly string[]][] = [
    ['Also written as', element.names],
    ['Technology', element.technology ? [element.technology] : []],
    ['Owners', metadata((d) => (d.metadata?.owner ? [d.metadata.owner] : []))],
    ['Domains', metadata((d) => (d.metadata?.domain ? [d.metadata.domain] : []))],
    ['Tags', metadata((d) => d.metadata?.tags ?? [])],
  ];

  const outgoing = model.relations.filter((r) => r.from === element.key);
  const incoming = model.relations.filter((r) => r.to === element.key && r.from !== element.key);
  const relationRow = (direction: 'out' | 'in', other: string, relation: (typeof outgoing)[0]) => {
    const target = labels.get(other);
    const details = [
      ...new Set(
        relation.occurrences.flatMap((o) =>
          [o.label, o.technology].filter((x): x is string => x !== undefined),
        ),
      ),
    ];
    const where = [...new Set(relation.occurrences.map((o) => o.diagram))].flatMap((id) => {
      const d = byId.get(id);
      return d ? [d] : [];
    });
    return html`<li class="relation">
      <span class="relation-dir" title="${direction === 'out' ? 'Uses' : 'Used by'}"><span aria-hidden="true">${direction === 'out' ? '→' : '←'}</span><span class="sr-only">${direction === 'out' ? 'Uses' : 'Used by'}</span></span>
      <a class="relation-target" href="${other}.html">${target?.label ?? other}</a>
      <span class="relation-details">${details.join(' · ')}</span>
      <span class="relation-where muted">in ${where.map(
        (d, i) =>
          html`${i > 0 ? ', ' : ''}<a class="where-link" href="../d/${d.id}.html">${d.title}</a>`,
      )}</span>
    </li>`;
  };
  const relationCount = outgoing.length + incoming.length;
  const subtitle = [
    KIND_LABELS[element.kind],
    plural(appearances.length, 'diagram'),
    plural(relationCount, 'relation'),
  ].join(' · ');

  return layout({
    pageTitle: `${element.label} · ${siteTitle}`,
    accent,
    assets: '../assets/',
    bodyClass: 'page-index page-element',
    body: html`
${pageHeader({
  siteTitle,
  base: '../',
  section: 'elements',
  counts: siteCounts(counts, {
    diagrams: diagrams.length,
    elements: model.elements.length,
    decisions: decisions.length,
  }),
  heading: element.label,
  subtitle,
  back: { href: '../elements.html', label: 'Elements' },
  jump: { href: '../elements.html', placeholder: 'Search elements…' },
  ...(nav && { nav }),
})}
<main id="main" class="container">
  ${element.description ? html`<p class="element-description">${element.description}</p>` : ''}
  ${
    facts.some(([, values]) => values.length > 0)
      ? html`<dl class="facts">${facts.map(([label, values]) =>
          values.length === 0
            ? ''
            : html`<div><dt class="label">${label}</dt><dd>${values.join(', ')}</dd></div>`,
        )}</dl>`
      : ''
  }
  <section class="category">
    <h2><span class="grid-bubble" aria-hidden="true">A</span><span class="category-name">Appears in</span><span class="count">${appearances.length}</span></h2>
    <ul class="cards">
      ${appearances.map(
        ({ occurrence, diagram }) => html`<li class="card">
        <a href="../d/${diagram.id}.html">
          <span class="card-sheet">${sheets.get(diagram.id) ?? ''}</span>
          <span class="badge" data-format="${diagram.format}">${FORMAT_LABELS[diagram.format]}</span>
          <span class="card-title">${diagram.title}</span>
          <span class="card-path">${diagram.path}:${occurrence.line}${
            occurrence.label === element.label ? '' : html` · as “${occurrence.label}”`
          }</span>
        </a>
      </li>`,
      )}
    </ul>
  </section>
  <section class="category">
    <h2><span class="grid-bubble" aria-hidden="true">B</span><span class="category-name">Relations</span><span class="count">${relationCount}</span></h2>
    ${
      relationCount === 0
        ? html`<p class="empty">No diagram draws an arrow to or from ${element.label}.</p>`
        : html`<ul class="relations">
      ${outgoing.map((r) => relationRow('out', r.to, r))}
      ${incoming.map((r) => relationRow('in', r.from, r))}
    </ul>`
    }
  </section>
  ${
    decisions.length > 0
      ? html`<section class="category">
    <h2><span class="grid-bubble" aria-hidden="true">C</span><span class="category-name">Decisions</span><span class="count">${decisions.length}</span></h2>
    <ul class="decision-list">${decisions.map((d) => decisionRow(d, '../adr/'))}</ul>
  </section>`
      : ''
  }
</main>
${titleBlock(siteTitle, [
  ['Sheets', appearances.length],
  ['Relations', relationCount],
])}`,
  });
}

export interface ElementsPageOptions {
  title: string;
  accent: string;
  model: ProjectModel;
  counts?: Partial<SiteCounts>;
  nav?: SiteNav;
}

/** Every element of the site, grouped by kind, with a search and a kind filter. */
export function elementsPage({ title, accent, model, counts, nav }: ElementsPageOptions): string {
  const groups = new Map<ElementKind, ProjectElement[]>();
  for (const kind of Object.keys(KIND_LABELS) as ElementKind[]) groups.set(kind, []);
  for (const element of model.elements) groups.get(element.kind)?.push(element);
  const sections = [...groups].filter(([, items]) => items.length > 0);
  const relations = new Map<string, number>();
  for (const { from, to } of model.relations) {
    relations.set(from, (relations.get(from) ?? 0) + 1);
    if (to !== from) relations.set(to, (relations.get(to) ?? 0) + 1);
  }

  return layout({
    pageTitle: `Elements · ${title}`,
    accent,
    assets: 'assets/',
    bodyClass: 'page-index page-elements',
    body: html`
${pageHeader({
  siteTitle: title,
  base: '',
  section: 'elements',
  counts: siteCounts(counts, { elements: model.elements.length }),
  heading: title,
  subtitle: `${plural(model.elements.length, 'element')} · ${plural(model.relations.length, 'relation')}`,
  ...(nav && { nav }),
})}
<main id="main" class="container">
  ${
    sections.length === 0
      ? html`<p class="empty">No elements yet. They come from flowcharts, sequence, component, deployment and C4 diagrams.</p>`
      : html`${listSearch('Search elements…')}
  ${
    sections.length > 1
      ? html`<div class="chips" role="group" aria-label="Kind">
    <button type="button" class="chip" data-kind-filter="" aria-pressed="true">All <span class="count">${model.elements.length}</span></button>
    ${sections.map(
      ([kind, items]) =>
        html`<button type="button" class="chip" data-kind-filter="${kind}" aria-pressed="false">${KIND_LABELS[kind]} <span class="count">${items.length}</span></button>`,
    )}
  </div>`
      : ''
  }
  ${sections.map(
    ([kind, items], section) => html`
  <section class="category" data-category>
    <h2><span class="grid-bubble" aria-hidden="true">${gridLetter(section)}</span><span class="category-name">${KIND_LABELS[kind]}</span><span class="count">${items.length}</span></h2>
    <ul class="cards">
      ${items.map((element) => elementCard(element, relations.get(element.key) ?? 0))}
    </ul>
  </section>`,
  )}
  <p id="no-results" class="empty" hidden>No elements match your search.</p>`
  }
</main>
${titleBlock(title, [
  ['Elements', model.elements.length],
  ['Relations', model.relations.length],
])}`,
  });
}

/** How a status reads at a glance: the first word of the status, when it is a known one. */
function statusKind(status: string | undefined): string {
  const word = /^[a-z]+/i.exec(status ?? '')?.[0]?.toLowerCase() ?? '';
  return ['accepted', 'proposed', 'superseded', 'deprecated', 'rejected'].includes(word)
    ? word
    : 'other';
}

function decisionNumber(decision: Decision): string {
  return decision.number === undefined ? 'ADR' : `ADR-${String(decision.number).padStart(4, '0')}`;
}

/**
 * The status as a label. In lists only its first word shows (`Superseded`), with the
 * whole status as a tooltip; the decision's own page shows it all.
 */
function statusBadge(status: string | undefined, short = true): Raw | '' {
  if (!status) return '';
  const kind = statusKind(status);
  const label = short && kind !== 'other' ? (/^\S+/.exec(status)?.[0] ?? status) : status;
  return html`<span class="status" data-status="${kind}"${label === status ? '' : html` title="${status}"`}>${label}</span>`;
}

/**
 * The record's text without what the page header already shows: the adr-tools `Date:`
 * line, MADR 2 `* Status:`, `* Deciders:` and `* Date:` lines, and the status line of a
 * `## Status` section (a section left empty goes too).
 */
function recordBody(decision: Decision): string {
  let body = decision.body
    .replace(/^Date:[ \t]*.*\n+/i, '')
    .replace(/^(?:[*-][ \t]+(?:Status|Deciders|Date):.*\n)+\n*/im, '');
  const status = /^(##[ \t]+Status[ \t]*\n+)([^\n]*)\n+/im.exec(body);
  const written = status?.[2]?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  // The status is known in lower case (`accepted`); the record may write it `Accepted`.
  if (status && written?.toLowerCase() === decision.status?.toLowerCase()) {
    const rest = body.slice((status.index ?? 0) + status[0].length);
    const head = body.slice(0, status.index);
    body = /^#/.test(rest) || rest === '' ? head + rest : `${head}${status[1]}${rest}`;
  }
  return body;
}

function decisionRow(decision: Decision, base: string, search = false): Raw {
  const text = [
    decisionNumber(decision),
    decision.title,
    decision.status ?? '',
    decision.date ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return html`<li class="decision-row"${search ? html` data-search="${text}"` : ''}>
      <a class="decision-link" href="${base}${decision.id}.html">
        <span class="decision-number">${decisionNumber(decision)}</span>
        <span class="decision-title">${decision.title}</span>
        ${statusBadge(decision.status)}
        ${decision.date ? html`<span class="decision-date">${decision.date}</span>` : ''}
      </a>
    </li>`;
}

export interface DecisionPageOptions {
  siteTitle: string;
  accent: string;
  decision: Decision;
  /** Diagrams it links to. */
  diagrams: readonly DiagramSource[];
  /** Elements it names. */
  elements: readonly ProjectElement[];
  /** Sheet number of every diagram, as on the index. */
  sheets: ReadonlyMap<string, string>;
  counts?: Partial<SiteCounts>;
  nav?: SiteNav;
}

/** A decision record: its text, and the diagrams and elements it is about. */
export function decisionPage({
  siteTitle,
  accent,
  decision,
  diagrams,
  elements,
  sheets,
  counts,
  nav,
}: DecisionPageOptions): string {
  const meta = [decision.date, decision.deciders?.join(', ')].filter(Boolean).join(' · ');
  let section = 0;
  const heading = (name: string, count: number) =>
    html`<h2><span class="grid-bubble" aria-hidden="true">${gridLetter(section++)}</span><span class="category-name">${name}</span><span class="count">${count}</span></h2>`;

  return layout({
    pageTitle: `${decision.title} · ${siteTitle}`,
    accent,
    assets: '../assets/',
    bodyClass: 'page-index page-decision',
    body: html`
${pageHeader({
  siteTitle,
  base: '../',
  section: 'decisions',
  counts: siteCounts(counts, { diagrams: sheets.size, decisions: 1 }),
  heading: decision.title,
  subtitle: html`<span class="decision-heading-meta"><span class="decision-number">${decisionNumber(decision)}</span>${statusBadge(decision.status, false)}${meta ? html`<span class="muted">${meta}</span>` : ''}</span>`,
  back: { href: '../decisions.html', label: 'Decisions' },
  jump: { href: '../decisions.html', placeholder: 'Search decisions…' },
  ...(nav && { nav }),
})}
<main id="main" class="container">
  <article class="record">${raw(renderMarkdown(recordBody(decision), decision.links))}</article>
  ${
    diagrams.length > 0
      ? html`<section class="category">
    ${heading('Diagrams', diagrams.length)}
    <ul class="cards">
      ${diagrams.map(
        (d) => html`<li class="card">
        <a href="../d/${d.id}.html">
          <span class="card-sheet">${sheets.get(d.id) ?? ''}</span>
          <span class="badge" data-format="${d.format}">${FORMAT_LABELS[d.format]}</span>
          <span class="card-title">${d.title}</span>
          <span class="card-path">${d.path}</span>
        </a>
      </li>`,
      )}
    </ul>
  </section>`
      : ''
  }
  ${
    elements.length > 0
      ? html`<section class="category">
    ${heading('Elements', elements.length)}
    <ul class="element-list">${elements.map((element) => elementRow(element, '../e/'))}</ul>
  </section>`
      : ''
  }
  <p class="record-source muted">Source: <code>${decision.path}</code></p>
</main>
${titleBlock(siteTitle, [
  ['Sheets', diagrams.length],
  ['Elements', elements.length],
])}`,
  });
}

export interface DecisionsPageOptions {
  title: string;
  accent: string;
  decisions: readonly Decision[];
  counts?: Partial<SiteCounts>;
  nav?: SiteNav;
}

/** Every decision record, in order. */
export function decisionsPage({
  title,
  accent,
  decisions,
  counts,
  nav,
}: DecisionsPageOptions): string {
  return layout({
    pageTitle: `Decisions · ${title}`,
    accent,
    assets: 'assets/',
    bodyClass: 'page-index page-decisions',
    body: html`
${pageHeader({
  siteTitle: title,
  base: '',
  section: 'decisions',
  counts: siteCounts(counts, { decisions: decisions.length }),
  heading: title,
  subtitle: plural(decisions.length, 'decision'),
  ...(nav && { nav }),
})}
<main id="main" class="container">
  ${
    decisions.length === 0
      ? html`<p class="empty">No decision records found. archtrail reads MADR and adr-tools records from docs/adr, docs/decisions or the directory set with <code>decisions</code> in the config file.</p>`
      : html`${listSearch('Search decisions…')}
  <ul class="decision-list decision-index">${decisions.map((d) => decisionRow(d, 'adr/', true))}</ul>
  <p id="no-results" class="empty" hidden>No decisions match your search.</p>`
  }
</main>
${titleBlock(title, [['Decisions', decisions.length]])}`,
  });
}

export interface DocPageOptions {
  siteTitle: string;
  accent: string;
  page: Page;
  /** Every page, in order, for the side navigation. */
  pages: readonly Page[];
  /** The page's Markdown, rendered for where the page is written. */
  body: string;
  /** Diagrams it links to. */
  diagrams: readonly DiagramSource[];
  /** Sheet number of every diagram, as on the index. */
  sheets: ReadonlyMap<string, string>;
  counts?: Partial<SiteCounts>;
  nav?: SiteNav;
}

/** Path from a Docs page to the site root: the home page may be the site's index. */
export const docBase = (nav: SiteNav, id: string) => (docHref(nav, id).includes('/') ? '../' : '');

/** A Docs page: its text, the other pages beside it, and the diagrams it links to. */
export function docPage({
  siteTitle,
  accent,
  page,
  pages,
  body,
  diagrams,
  sheets,
  counts,
  nav = { home: 'diagrams', docsHome: pages[0]?.id ?? page.id },
}: DocPageOptions): string {
  const base = docBase(nav, page.id);
  return layout({
    pageTitle: page.id === nav.docsHome ? siteTitle : `${page.title} · ${siteTitle}`,
    accent,
    assets: `${base}assets/`,
    bodyClass: 'page-index page-doc',
    body: html`
${pageHeader({
  siteTitle,
  base,
  section: 'pages',
  counts: siteCounts(counts, { pages: pages.length }),
  heading: page.title,
  ...(page.description && { subtitle: page.description }),
  nav,
})}
<main id="main" class="container docs">
  <nav class="docs-nav" aria-label="Docs">
    ${docGroups(pages).map(
      ([group, items]) => html`${group ? html`<p class="label docs-nav-group">${group}</p>` : ''}
    <ul>
      ${items.map((item) =>
        item.id === page.id
          ? html`<li><a class="docs-link" href="${base}${docHref(nav, item.id)}" aria-current="page">${item.title}</a></li>`
          : html`<li><a class="docs-link" href="${base}${docHref(nav, item.id)}">${item.title}</a></li>`,
      )}
    </ul>`,
    )}
  </nav>
  <div class="docs-body">
    <article class="record doc">${raw(body)}</article>
    ${
      diagrams.length > 0
        ? html`<section class="category">
      <h2><span class="grid-bubble" aria-hidden="true">A</span><span class="category-name">Diagrams</span><span class="count">${diagrams.length}</span></h2>
      <ul class="cards">
        ${diagrams.map(
          (d) => html`<li class="card">
          <a href="${base}d/${d.id}.html">
            <span class="card-sheet">${sheets.get(d.id) ?? ''}</span>
            <span class="badge" data-format="${d.format}">${FORMAT_LABELS[d.format]}</span>
            <span class="card-title">${d.title}</span>
            <span class="card-path">${d.path}</span>
          </a>
        </li>`,
        )}
      </ul>
    </section>`
        : ''
    }
  </div>
</main>
${titleBlock(siteTitle, [['Pages', pages.length]])}`,
  });
}

/** Pages by top directory, pages at the top first and unnamed: `guides/ci.md` is under Guides. */
function docGroups(pages: readonly Page[]): [string, Page[]][] {
  const groups = new Map<string, Page[]>();
  for (const page of pages) {
    const dir = page.path.includes('/') ? (page.path.split('/')[0] as string) : '';
    const name = dir.replace(/^\d+[-_.]\s*/, '').replace(/[-_]+/g, ' ');
    const label = name ? name.charAt(0).toUpperCase() + name.slice(1) : '';
    groups.set(label, [...(groups.get(label) ?? []), page]);
  }
  return [...groups].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : 0));
}
