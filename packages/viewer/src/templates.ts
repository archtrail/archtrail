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

export interface DiagramPageOptions {
  siteTitle: string;
  accent: string;
  diagram: DiagramSource;
  render: DiagramRender;
}

export function diagramPage({ siteTitle, accent, diagram, render }: DiagramPageOptions): string {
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
    ${themeButton}
  </div>
</header>
<main class="viewer">
  <div id="canvas" class="canvas" tabindex="0" aria-label="Diagram canvas. Drag to pan, scroll to zoom.">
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

function groupByCategory(diagrams: readonly DiagramSource[]): [string, DiagramSource[]][] {
  const groups = new Map<string, DiagramSource[]>();
  for (const diagram of diagrams) {
    const group = groups.get(diagram.category);
    if (group) group.push(diagram);
    else groups.set(diagram.category, [diagram]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
