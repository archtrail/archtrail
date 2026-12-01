import type { DiagramFormat, DiagramSource } from '@archtrail/core';
import { html, type Raw, raw } from './html.js';

/** Pinned so a rebuilt site never changes behaviour because of a new Mermaid release. */
export const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs';

const FORMAT_LABELS: Readonly<Record<DiagramFormat, string>> = {
  mermaid: 'Mermaid',
  plantuml: 'PlantUML',
};

/** Runs before first paint so the page never flashes the wrong theme. */
const THEME_BOOTSTRAP =
  "(()=>{let t;try{t=localStorage.getItem('archtrail-theme')}catch{}" +
  "document.documentElement.dataset.theme=t==='dark'||t==='light'?t:" +
  "(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')})()";

interface LayoutOptions {
  pageTitle: string;
  accent: string;
  assets: string;
  bodyClass: string;
  body: Raw;
}

function layout({ pageTitle, accent, assets, bodyClass, body }: LayoutOptions): string {
  return html`<!doctype html>
<html lang="en" style="--accent: ${accent}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="archtrail">
<title>${pageTitle}</title>
<script>${raw(THEME_BOOTSTRAP)}</script>
<link rel="stylesheet" href="${assets}viewer.css">
<script type="module" src="${assets}viewer.js"></script>
</head>
<body class="${bodyClass}">
${body}
</body>
</html>
`.value;
}

const themeButton = html`<button type="button" class="icon-btn" data-action="theme" title="Toggle dark mode" aria-label="Toggle dark mode">◐</button>`;

export interface IndexPageOptions {
  title: string;
  accent: string;
  diagrams: readonly DiagramSource[];
}

export function indexPage({ title, accent, diagrams }: IndexPageOptions): string {
  const categories = groupByCategory(diagrams);
  const count = `${diagrams.length} diagram${diagrams.length === 1 ? '' : 's'}`;

  const content =
    diagrams.length === 0
      ? html`<p class="empty">No diagrams found. Add <code>.puml</code>, <code>.mmd</code> or Markdown files with <code>mermaid</code> or <code>plantuml</code> blocks.</p>`
      : html`
<div class="search">
  <input id="search" type="search" placeholder="Search diagrams…" aria-label="Search diagrams" autocomplete="off">
  <span id="search-count" class="muted" aria-live="polite"></span>
</div>
${categories.map(
  ([category, items]) => html`
<section class="category" data-category>
  <h2>${category} <span class="muted">${items.length}</span></h2>
  <ul class="cards">
    ${items.map(
      (
        d,
      ) => html`<li class="card" data-search="${`${d.title} ${d.category} ${d.path} ${d.format}`.toLowerCase()}">
      <a href="d/${d.id}.html">
        <span class="card-title">${d.title}</span>
        <span class="badge">${FORMAT_LABELS[d.format]}</span>
        <span class="card-path">${d.path}</span>
      </a>
    </li>`,
    )}
  </ul>
</section>`,
)}
<p id="no-results" class="empty" hidden>No diagrams match your search.</p>`;

  return layout({
    pageTitle: title,
    accent,
    assets: 'assets/',
    bodyClass: 'page-index',
    body: html`
<header class="site-header">
  <div>
    <h1>${title}</h1>
    <p class="muted">${count}</p>
  </div>
  ${themeButton}
</header>
<main class="container">${content}</main>
<footer class="site-footer muted">Built with <a href="https://github.com/archtrail/archtrail">archtrail</a></footer>`,
  });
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
}

export function diagramPage({
  siteTitle,
  accent,
  diagram,
  render,
  history,
}: DiagramPageOptions): string {
  const showSource = render.kind === 'error';

  let stage: Raw;
  if (render.kind === 'image') {
    stage = html`<img class="diagram-img" src="${render.src}" alt="${diagram.title}">`;
  } else if (render.kind === 'mermaid') {
    stage = html`<div id="mermaid-target" data-mermaid-src="${MERMAID_URL}"></div>`;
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
  <a class="back" href="../index.html" title="All diagrams">← <span>${siteTitle}</span></a>
  <div class="topbar-title">
    <h1>${diagram.title}</h1>
    <span class="badge">${FORMAT_LABELS[diagram.format]}</span>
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
        ? html`<button type="button" class="icon-btn icon-btn-wide" data-action="history" title="Version history (h)" aria-label="Version history, ${history.length} ${history.length === 1 ? 'version' : 'versions'}" aria-pressed="false" aria-controls="history">🕘 <span class="count">${history.length}</span></button>`
        : ''
    }
    ${themeButton}
  </div>
</header>
<main class="viewer">
  ${history ? historyPanel(history) : ''}
  <div id="canvas" class="canvas" tabindex="0" aria-label="Diagram canvas. Drag to pan, scroll to zoom.">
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
    <pre><code id="diagram-code">${diagram.code}</code></pre>
  </aside>
</main>`,
  });
}

function historyPanel(entries: readonly HistoryEntry[]): Raw {
  return html`<aside id="history" class="history" hidden aria-label="Version history">
    <h2>History <span class="muted">${entries.length}</span></h2>
    <p class="muted history-hint">↑ ↓ to move, or <kbd>[</kbd> <kbd>]</kbd> anywhere</p>
    <ol class="history-list" role="listbox" aria-label="Versions" tabindex="0">
      ${entries.map(
        (
          entry,
          index,
        ) => html`<li role="option" id="version-${index}" class="history-item${entry.error ? ' has-error' : ''}" aria-selected="${index === 0 ? 'true' : 'false'}"
          data-code="${entry.code}"${entry.image ? html` data-image="${entry.image}"` : ''}${entry.error ? html` data-error="${entry.error}"` : ''}
          data-label="${entry.commit ? `${entry.commit.slice(0, 7)} · ${shortDate(entry.date)}` : entry.subject}">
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
