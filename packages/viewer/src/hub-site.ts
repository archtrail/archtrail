import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ManifestDecision, ManifestDiagram } from '@archtrail/core';
import {
  type CatalogGroup,
  catalog,
  diagramLink,
  type EdgeEvidence,
  type HubEdge,
  type HubIndex,
  type HubSystem,
  neighbours,
  type SearchRecord,
  searchRecords,
} from '@archtrail/hub';
import { html, type Raw, raw } from './html.js';
import { calloutSvg } from './hub-callout.js';
import { domainOf, NO_DOMAIN, planSvg } from './hub-plan.js';
import { ASSET_FILES, ASSETS_DIR } from './site.js';
import { gridLetter, layout, MARK, plural, themeButton, titleBlock } from './templates.js';

export interface BuildHubSiteOptions {
  index: HubIndex;
  /** Created if missing. Existing files with the same names are overwritten. */
  outDir: string;
  /** Accent colour as a hex value. @defaultValue `'#d23a26'` (redline) */
  themeColor?: string;
  /** Tool version recorded in `hub.json`. */
  generatorVersion?: string;
  /** Override for reproducible output in tests. @defaultValue now */
  generatedAt?: Date;
}

export interface BuildHubSiteResult {
  systems: number;
  edges: number;
}

/** Version of the `hub.json` format, raised only for changes that break readers. */
export const HUB_SCHEMA_VERSION = 1;

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Writes the static hub site: the plan of the organization with its systems by domain,
 * a page per system, the owners and a search over everything. Next to them, `hub.json`
 * (the index) and `m/<system>.json` (each repository's manifest), for tools and agents.
 */
export async function buildHubSite(options: BuildHubSiteOptions): Promise<BuildHubSiteResult> {
  const { index, outDir } = options;
  const accent = options.themeColor ?? '#d23a26';
  if (!HEX_COLOR.test(accent)) throw new Error(`Invalid theme colour: ${accent}`);

  await mkdir(join(outDir, 'assets', 'fonts'), { recursive: true });
  await mkdir(join(outDir, 's'), { recursive: true });
  await mkdir(join(outDir, 'm'), { recursive: true });
  await Promise.all(
    [...ASSET_FILES, 'hub.js'].map((file) =>
      copyFile(join(ASSETS_DIR, file), join(outDir, 'assets', file)),
    ),
  );

  const records = searchRecords(index);
  await Promise.all([
    writeFile(join(outDir, 'index.html'), hubIndexPage(index, accent)),
    writeFile(join(outDir, 'owners.html'), ownersPage(index, accent)),
    writeFile(join(outDir, 'search.html'), searchPage(index, accent, records)),
    ...index.systems.map((system) =>
      writeFile(join(outDir, 's', `${system.key}.html`), systemPage(index, system, accent)),
    ),
    ...index.systems.map((system) =>
      writeFile(
        join(outDir, 'm', `${system.key}.json`),
        `${JSON.stringify(system.manifest, null, 2)}\n`,
      ),
    ),
    writeFile(join(outDir, 'hub.json'), `${JSON.stringify(hubJson(index, options), null, 2)}\n`),
  ]);
  return { systems: index.systems.length, edges: index.edges.length };
}

/** `hub.json`: the index without the manifests, which are in `m/<key>.json`. */
function hubJson(index: HubIndex, options: BuildHubSiteOptions) {
  return {
    schemaVersion: HUB_SCHEMA_VERSION,
    generator: {
      name: 'archtrail',
      ...(options.generatorVersion && { version: options.generatorVersion }),
    },
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    title: index.title,
    systems: index.systems.map(({ manifest: _, ...system }) => ({
      ...system,
      manifest: `m/${system.key}.json`,
      page: `s/${system.key}.html`,
    })),
    edges: index.edges,
    elements: index.elements,
    issues: index.issues,
  };
}

type Tab = 'systems' | 'owners' | 'search';

function hubHeader(
  index: HubIndex,
  tab: Tab,
  base: string,
  heading: string,
  subtitle: Raw | string,
  back?: { href: string; label: string },
): Raw {
  const owners = catalog(index, 'owner').length;
  const tabs: [Tab, string, string, number | undefined][] = [
    ['systems', 'Systems', 'index.html', index.systems.length],
    ['owners', 'Owners', 'owners.html', owners],
    ['search', 'Search', 'search.html', undefined],
  ];
  return html`<header class="site-header">
  <div class="site-brand">
    <a class="home" href="${base}index.html" title="${index.title}" aria-label="${index.title}, all systems">${MARK}</a>
    <div>
      ${back ? html`<a class="back-link" href="${back.href}"><span aria-hidden="true">←</span> ${back.label}</a>` : ''}
      <h1>${heading}</h1>
      ${subtitle ? html`<p class="muted">${subtitle}</p>` : ''}
    </div>
  </div>
  <div class="header-tools">${themeButton}</div>
</header>
<nav class="site-tabs" aria-label="Sections">
  <div class="site-tabs-inner">
    ${tabs.map(
      ([id, label, href, count]) =>
        html`<a class="tab${id === tab ? ' is-active' : ''}" href="${base}${href}"${id === tab ? raw(` aria-current="${back ? 'true' : 'page'}"`) : ''}>${label}${count === undefined ? '' : html` <span class="count">${count}</span>`}</a>`,
    )}
  </div>
</nav>`;
}

function hubLayout(
  accent: string,
  pageTitle: string,
  base: string,
  body: Raw,
  bodyClass: string,
): string {
  return layout({
    pageTitle,
    accent,
    assets: `${base}assets/`,
    bodyClass: `page-index page-hub ${bodyClass}`,
    body,
    scripts: ['hub.js'],
  });
}

function issuesPanel(index: HubIndex): Raw | '' {
  if (index.issues.length === 0) return '';
  return html`<section class="hub-issues" aria-label="Collection problems">
  <h2 class="label">${plural(index.issues.length, 'problem')} while collecting</h2>
  <ul>${index.issues.map(
    (issue) =>
      html`<li><span class="hub-severity" data-severity="${issue.severity}">${issue.severity}</span> <code>${issue.source}</code> ${issue.message}</li>`,
  )}</ul>
</section>`;
}

function systemSearchText(system: HubSystem): string {
  const { manifest } = system;
  return [
    system.name,
    system.key,
    system.description,
    system.source,
    ...system.owners,
    ...system.domains,
    ...(system.tags ?? []),
    ...manifest.diagrams.map((d) => d.title),
    ...(manifest.elements ?? []).map((e) => e.label),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function systemCard(index: HubIndex, system: HubSystem, base: string): Raw {
  const { dependsOn, usedBy } = neighbours(index, system.key);
  return html`<li class="card hub-card" data-search="${systemSearchText(system)}">
  <a href="${base}s/${system.key}.html">
    <span class="card-sheet">${system.source}</span>
    <span class="card-title">${system.name}</span>
    <span class="card-path">${system.owner ?? (system.owners.join(' ') || 'no owner')}</span>
    <span class="hub-card-counts">${plural(system.counts.diagrams, 'diagram')} · uses ${dependsOn.length} · used by ${usedBy.length}</span>
  </a>
</li>`;
}

function hubIndexPage(index: HubIndex, accent: string): string {
  const domains = [...new Set(index.systems.map(domainOf))].sort((a, b) =>
    a === NO_DOMAIN ? 1 : b === NO_DOMAIN ? -1 : a.localeCompare(b, 'en', { sensitivity: 'base' }),
  );
  const repositories = new Set(index.systems.map((s) => s.source)).size;
  const body = html`
${hubHeader(index, 'systems', '', index.title, `${plural(index.systems.length, 'system')} · ${index.edges.length} ${index.edges.length === 1 ? 'dependency' : 'dependencies'} · ${plural(domains.length, 'domain')}`)}
<main id="main" class="container">
  ${issuesPanel(index)}
  ${
    index.systems.length === 0
      ? html`<p class="empty">No systems yet. List repositories in <code>archtrail.hub.yml</code>.</p>`
      : html`<section class="hub-plan" aria-label="Plan">
    <div class="plan-scroll" tabindex="0" role="region" aria-label="Plan of the systems, scrolls sideways">${planSvg(index)}</div>
    <p class="plan-legend muted"><span class="legend-solid"></span> drawn in a diagram <span class="legend-dashed"></span> declared with <code>dependsOn</code> · select a system to see its arrows</p>
  </section>
  <div class="search">
    <div class="search-field">
      <input id="list-search" type="search" aria-keyshortcuts="/" placeholder="Filter systems…" aria-label="Filter systems by name, owner, domain, diagram or element" autocomplete="off">
      <kbd class="search-kbd" aria-hidden="true">/</kbd>
    </div>
    <span id="search-count" class="muted" aria-live="polite"></span>
  </div>
  ${domains.map((domain, i) => {
    const systems = index.systems.filter((s) => domainOf(s) === domain);
    return html`<section class="category" data-category>
    <h2><span class="grid-bubble" aria-hidden="true">${gridLetter(i)}</span><span class="category-name">${domain}</span><span class="count">${systems.length}</span></h2>
    <ul class="cards">${systems.map((s) => systemCard(index, s, ''))}</ul>
  </section>`;
  })}
  <p id="no-results" class="empty" hidden>No systems match your search.</p>`
  }
</main>
${titleBlock(index.title, [
  ['Systems', index.systems.length],
  ['Repositories', repositories],
  ['Dependencies', index.edges.length],
])}`;
  return hubLayout(accent, index.title, '', body, 'page-hub-index');
}

function ownersPage(index: HubIndex, accent: string): string {
  const groups = catalog(index, 'owner');
  const byKey = new Map(index.systems.map((s) => [s.key, s]));
  const unowned = index.systems.filter((s) => s.owners.length === 0);
  const all: CatalogGroup[] =
    unowned.length > 0
      ? [...groups, { name: 'No owner', systems: unowned.map((s) => s.key), diagrams: 0 }]
      : groups;
  const body = html`
${hubHeader(index, 'owners', '', index.title, `${plural(groups.length, 'owner')} · from systems and their diagrams`)}
<main id="main" class="container">
  ${
    all.length === 0
      ? html`<p class="empty">No owners yet. Set <code>owner</code> in architecture.yml, CODEOWNERS or catalog-info.yaml.</p>`
      : html`<div class="search">
    <div class="search-field">
      <input id="list-search" type="search" aria-keyshortcuts="/" placeholder="Filter owners and systems…" aria-label="Filter owners and systems" autocomplete="off">
      <kbd class="search-kbd" aria-hidden="true">/</kbd>
    </div>
    <span id="search-count" class="muted" aria-live="polite"></span>
  </div>
  ${all.map(
    (group, i) => html`<section class="category" data-category>
    <h2><span class="grid-bubble" aria-hidden="true">${gridLetter(i)}</span><span class="category-name">${group.name}</span><span class="count">${group.systems.length}</span>${group.diagrams > 0 ? html`<span class="muted hub-group-note">${plural(group.diagrams, 'diagram')}</span>` : ''}</h2>
    <ul class="cards">${group.systems.flatMap((key) => {
      const system = byKey.get(key);
      return system ? [systemCard(index, system, '')] : [];
    })}</ul>
  </section>`,
  )}
  <p id="no-results" class="empty" hidden>No owners or systems match your search.</p>`
  }
</main>
${titleBlock(index.title, [
  ['Owners', groups.length],
  ['Systems', index.systems.length],
])}`;
  return hubLayout(accent, `Owners · ${index.title}`, '', body, 'page-hub-owners');
}

const KIND_LABELS: Readonly<Record<SearchRecord['kind'], string>> = {
  system: 'System',
  element: 'Element',
  diagram: 'Diagram',
  decision: 'Decision',
};

/** Where each search result opens. */
function recordHref(index: HubIndex, record: SearchRecord): string | undefined {
  const system = index.systems.find((s) => s.key === record.system);
  if (!system) return undefined;
  if (record.kind === 'diagram') {
    const diagram = system.manifest.diagrams.find((d) => d.id === record.id);
    return diagram ? diagramLink(system, diagram) : undefined;
  }
  if (record.kind === 'decision') {
    const decision = system.manifest.decisions?.find((d) => d.id === record.id);
    return decision
      ? (decisionLink(system, decision) ?? `s/${system.key}.html#decisions`)
      : undefined;
  }
  if (record.kind === 'element') return `s/${system.key}.html#elements`;
  return `s/${system.key}.html`;
}

function searchPage(index: HubIndex, accent: string, records: readonly SearchRecord[]): string {
  const names = new Map(index.systems.map((s) => [s.key, s.name]));
  const data = records.map((record) => ({
    k: record.kind,
    t: record.title,
    d: record.detail ?? '',
    s: names.get(record.system) ?? record.system,
    x: record.text,
    h: recordHref(index, record) ?? '',
  }));
  // JSON in a data block: never executed, so the page's policy needs no inline script.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  const body = html`
${hubHeader(index, 'search', '', index.title, `Systems, elements, diagrams and decisions of ${plural(index.systems.length, 'system')}`)}
<main id="main" class="container">
  <div class="search">
    <div class="search-field">
      <input id="hub-search" type="search" aria-keyshortcuts="/" placeholder="Search everything…" aria-label="Search systems, elements, diagrams and decisions" autocomplete="off">
      <kbd class="search-kbd" aria-hidden="true">/</kbd>
    </div>
    <span id="hub-search-count" class="muted" aria-live="polite"></span>
  </div>
  <div class="chips" role="group" aria-label="Kind">
    <button type="button" class="chip" data-hub-kind="" aria-pressed="true">All</button>
    ${(Object.keys(KIND_LABELS) as SearchRecord['kind'][]).map(
      (kind) =>
        html`<button type="button" class="chip" data-hub-kind="${kind}" aria-pressed="false">${KIND_LABELS[kind]}s</button>`,
    )}
  </div>
  <ol id="hub-results" class="hub-results"></ol>
  <p id="hub-empty" class="empty">Type to search ${plural(records.length, 'item')}.</p>
  <script type="application/json" id="hub-records">${raw(json)}</script>
</main>
${titleBlock(index.title, [
  ['Systems', index.systems.length],
  ['Items', records.length],
])}`;
  return hubLayout(accent, `Search · ${index.title}`, '', body, 'page-hub-search');
}

function decisionLink(system: HubSystem, decision: ManifestDecision): string | undefined {
  return system.site === undefined ? undefined : system.site + decision.page;
}

function evidenceItem(index: HubIndex, evidence: EdgeEvidence): Raw {
  if (evidence.kind === 'declared') {
    const system = index.systems.find((s) => s.key === evidence.system);
    return html`<li>declared with <code>dependsOn</code> by ${system?.name ?? evidence.system}</li>`;
  }
  const system = index.systems.find((s) => s.key === evidence.system);
  const diagram = system?.manifest.diagrams.find((d) => d.id === evidence.diagram);
  const link = system && diagram ? diagramLink(system, diagram) : undefined;
  const where = `${diagram?.path ?? evidence.diagram}:${evidence.line}`;
  const elements = system?.manifest.elements ?? [];
  const label = (key: string) => elements.find((e) => e.key === key)?.label ?? key;
  // The arrow's own words, quoted, so a label like "charges via" reads as one.
  const details = [evidence.label && `“${evidence.label}”`, evidence.technology]
    .filter(Boolean)
    .join(' · ');
  return html`<li>${label(evidence.from)} → ${label(evidence.to)}${details ? html` <span class="relation-details">${details}</span>` : ''} <span class="muted">drawn in ${system?.name ?? evidence.system},</span> ${link ? html`<a class="where-link" href="${link}">${where}</a>` : html`<code>${where}</code>`}</li>`;
}

function edgeRow(index: HubIndex, edge: HubEdge, direction: 'out' | 'in'): Raw {
  const other = index.systems.find((s) => s.key === (direction === 'out' ? edge.to : edge.from));
  return html`<li class="relation hub-edge">
  <span class="relation-dir" title="${direction === 'out' ? 'Depends on' : 'Used by'}"><span aria-hidden="true">${direction === 'out' ? '→' : '←'}</span><span class="sr-only">${direction === 'out' ? 'Depends on' : 'Used by'}</span></span>
  <a class="relation-target" href="${other?.key ?? ''}.html">${other?.name ?? ''}</a>
  <ul class="hub-evidence">${edge.evidence.map((e) => evidenceItem(index, e))}</ul>
</li>`;
}

/** A newer repository may use a format this hub does not know yet: show it as written. */
function formatLabel(format: string): string {
  const labels: Record<string, string> = {
    plantuml: 'PlantUML',
    mermaid: 'Mermaid',
    drawio: 'draw.io',
    structurizr: 'Structurizr',
    d2: 'D2',
  };
  return Object.hasOwn(labels, format) ? (labels[format] as string) : format;
}

function diagramCard(system: HubSystem, diagram: ManifestDiagram): Raw {
  const link = diagramLink(system, diagram);
  const inner = html`<span class="badge" data-format="${diagram.format}">${formatLabel(diagram.format)}</span>
    <span class="card-title">${diagram.title}</span>
    <span class="card-path">${diagram.path}</span>`;
  return html`<li class="card">${link ? html`<a href="${link}">${inner}</a>` : html`<div class="card-static">${inner}</div>`}</li>`;
}

function systemPage(index: HubIndex, system: HubSystem, accent: string): string {
  const { dependsOn, usedBy } = neighbours(index, system.key);
  const { manifest } = system;
  const decisions = manifest.decisions ?? [];
  const shared = index.elements.filter(
    (e) => e.usedBy.length > 1 && e.usedBy.some((u) => u.system === system.key),
  );
  const names = new Map(index.systems.map((s) => [s.key, s.name]));
  // Manifests come from other repositories: only an http(s) URL becomes a link.
  const repo = httpUrl(system.repository?.url);
  const facts: [string, Raw | string][] = [];
  if (system.owner) facts.push(['Owner', system.owner]);
  else if (system.owners.length > 0) facts.push(['Owners', system.owners.join(', ')]);
  if (system.domain) facts.push(['Domain', system.domain]);
  if (system.tags?.length) facts.push(['Tags', system.tags.join(', ')]);
  facts.push(['Repository', repo ? html`<a href="${repo}">${system.source}</a>` : system.source]);
  if (system.site) facts.push(['Site', html`<a href="${system.site}">${system.site}</a>`]);
  const commit = system.repository?.commit;
  facts.push([
    'Indexed',
    html`<code>${system.generatedAt.slice(0, 10)}</code>${commit ? html` at <code>${commit.slice(0, 7)}</code>` : ''}`,
  ]);
  if (system.unresolved.length > 0) facts.push(['Not in the hub', system.unresolved.join(', ')]);

  let section = 0;
  const heading = (name: string, count: number, id?: string) =>
    html`<h2${id ? raw(` id="${id}"`) : ''}><span class="grid-bubble" aria-hidden="true">${gridLetter(section++)}</span><span class="category-name">${name}</span><span class="count">${count}</span></h2>`;

  const body = html`
${hubHeader(index, 'systems', '../', system.name, system.description ?? `${plural(manifest.diagrams.length, 'diagram')} in ${system.source}`, { href: '../index.html', label: 'All systems' })}
<main id="main" class="container">
  <dl class="facts">${facts.map(([label, value]) => html`<div><dt class="label">${label}</dt><dd>${value}</dd></div>`)}</dl>
  <div class="plan-scroll hub-callout" tabindex="0" role="region" aria-label="${system.name} and its dependencies, scrolls sideways">${calloutSvg(index, system.key, '../')}</div>
  <section class="category">
    ${heading('Dependencies', dependsOn.length + usedBy.length)}
    ${
      dependsOn.length + usedBy.length === 0
        ? html`<p class="empty">No other system in the hub draws or declares a dependency on ${system.name}, and it has none on them. Arrows to an element named like another system's <code>system:</code> name link the two.</p>`
        : html`<ul class="relations">
      ${dependsOn.map((edge) => edgeRow(index, edge, 'out'))}
      ${usedBy.map((edge) => edgeRow(index, edge, 'in'))}
    </ul>`
    }
  </section>
  <section class="category">
    ${heading('Diagrams', manifest.diagrams.length)}
    <ul class="cards">${manifest.diagrams.map((d) => diagramCard(system, d))}</ul>
  </section>
  ${
    decisions.length > 0
      ? html`<section class="category">
    ${heading('Decisions', decisions.length, 'decisions')}
    <ul class="relations">${decisions.map((d) => {
      const link = decisionLink(system, d);
      return html`<li class="relation"><span class="relation-dir">${d.number === undefined ? '·' : String(d.number).padStart(4, '0')}</span>${link ? html`<a class="relation-target" href="${link}">${d.title}</a>` : html`<span class="relation-target">${d.title}</span>`}<span class="relation-details">${d.status ?? ''}</span></li>`;
    })}</ul>
  </section>`
      : ''
  }
  ${
    shared.length > 0
      ? html`<section class="category">
    ${heading('Shared elements', shared.length, 'elements')}
    <ul class="relations">${shared.map(
      (element) =>
        html`<li class="relation"><span class="relation-dir">≡</span><span class="relation-target">${element.label}</span><span class="relation-where muted">also in ${element.usedBy
          .filter((u) => u.system !== system.key)
          .map(
            (u, i) =>
              html`${i > 0 ? ', ' : ''}<a class="where-link" href="${u.system}.html">${names.get(u.system) ?? u.system}</a>`,
          )}</span></li>`,
    )}</ul>
  </section>`
      : ''
  }
</main>
${titleBlock(index.title, [
  ['Diagrams', manifest.diagrams.length],
  ['Depends on', dependsOn.length],
  ['Used by', usedBy.length],
])}`;
  return hubLayout(accent, `${system.name} · ${index.title}`, '../', body, 'page-hub-system');
}

/** `url` when it is an absolute http(s) URL, else `undefined`. */
function httpUrl(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? url : undefined;
  } catch {
    return undefined;
  }
}
