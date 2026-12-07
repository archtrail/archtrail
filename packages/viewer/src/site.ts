import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { copyFile, cp, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildProjectModel,
  createManifest,
  type Decision,
  type DiagramModelSummary,
  type DiagramSource,
  type DiagramVersion,
  type ElementIdentity,
  mentionedElements,
  type ProjectElement,
  type RepositoryInfo,
  type SystemInfo,
} from '@archtrail/core';
import type { PlantUmlRenderer } from './plantuml.js';
import {
  type DiagramRender,
  decisionPage,
  decisionsPage,
  diagramPage,
  elementPage,
  elementsPage,
  type HistoryEntry,
  indexPage,
  sheetNumbers,
} from './templates.js';

export interface BuildSiteOptions {
  diagrams: readonly DiagramSource[];
  /** Created if missing. Existing files with the same names are overwritten. */
  outDir: string;
  /** @defaultValue `'Architecture Diagrams'` */
  title?: string;
  /**
   * Accent colour as a hex value: marks the current version, the selection and links.
   * @defaultValue `'#d23a26'` (redline)
   */
  themeColor?: string;
  /**
   * Renders PlantUML diagrams at build time. Without one, PlantUML pages show the
   * source and an error explaining that rendering is not configured.
   */
  plantuml?: PlantUmlRenderer;
  /** Maximum PlantUML renders running at the same time. @defaultValue `4` */
  concurrency?: number;
  /**
   * Committed versions per diagram id, newest first, usually `readDiagramHistory().versions`
   * from `@archtrail/core`. When given, each diagram page gets a history panel, and every
   * version is written as a separate file that the page loads on demand.
   */
  history?: ReadonlyMap<string, readonly DiagramVersion[]>;
  /** Written to `architecture.json`: where the diagrams come from, as from `readRepositoryInfo`. */
  repository?: RepositoryInfo;
  /** Written to `architecture.json`: the system the diagrams describe, from `discoverProject`. */
  system?: SystemInfo;
  /**
   * Synonyms and distinct names, from `discoverProject`: elements declared synonyms are
   * merged in the model written to `architecture.json`.
   */
  identity?: ElementIdentity;
  /**
   * Architecture Decision Records, as from `readDecisions` in `@archtrail/core`. Each gets
   * a page, linked from the diagrams it links to and the elements it names.
   */
  decisions?: readonly Decision[];
  /** Tool version recorded in `architecture.json`. @defaultValue this package's version */
  generatorVersion?: string;
}

export interface RenderError {
  id: string;
  path: string;
  message: string;
}

export interface BuildSiteResult {
  /** Number of diagram pages written. */
  pages: number;
  /**
   * Diagrams whose current version could not be rendered. Their pages are still written,
   * showing the error. Failures of older versions are shown in the history panel only.
   */
  errors: RenderError[];
  /** Distinct diagram versions written for the history panels. Identical code is stored once. */
  versions: number;
  /** Element pages written: one per element of the model. */
  elements: number;
  /** Decision pages written. */
  decisions: number;
}

const VIEWER_VERSION: string = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;
export const ASSETS_DIR = fileURLToPath(new URL('../assets/', import.meta.url));
export const ASSET_FILES = [
  'theme.js',
  'viewer.css',
  'viewer.js',
  'fonts/archivo-latin.woff2',
  'fonts/archivo-latin-ext.woff2',
  'fonts/plex-mono-400-latin.woff2',
  'fonts/plex-mono-400-latin-ext.woff2',
  'fonts/plex-mono-500-latin.woff2',
  'fonts/plex-mono-500-latin-ext.woff2',
  'fonts/OFL-Archivo.txt',
  'fonts/OFL-IBM-Plex-Mono.txt',
] as const;
/** The Mermaid package the viewer ships with. Its ESM build is copied into each site. */
const MERMAID_DIR = dirname(createRequire(import.meta.url).resolve('mermaid/package.json'));
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** Version files, relative to the diagram pages directory. */
const VERSIONS_DIR = 'v';

type RenderOutcome = { svg: string } | { error: string };

/** Writes a static, self-contained diagram website to `outDir`. */
export async function buildSite(options: BuildSiteOptions): Promise<BuildSiteResult> {
  const {
    diagrams,
    outDir,
    title = 'Architecture Diagrams',
    themeColor = '#d23a26',
    plantuml,
    concurrency = 4,
    history,
  } = options;

  if (!HEX_COLOR.test(themeColor)) {
    throw new Error(`themeColor must be a hex color such as #d23a26, got: ${themeColor}`);
  }

  const pagesDir = join(outDir, 'd');
  await mkdir(pagesDir, { recursive: true });
  const model = buildProjectModel(diagrams, options.identity);
  const elementsByKey = new Map(model.elements.map((element) => [element.key, element]));
  const decisions = options.decisions ?? [];
  const mentions = new Map(
    decisions.map((decision) => [decision.id, mentionedElements(decision, model.elements)]),
  );
  const decisionsLinking = (diagramId: string) =>
    decisions.filter((decision) => decision.diagrams.includes(diagramId));
  const decisionsNaming = (keys: readonly string[]) =>
    decisions.filter((decision) => mentions.get(decision.id)?.some((key) => keys.includes(key)));
  await mkdir(join(outDir, 'assets', 'fonts'), { recursive: true });
  await Promise.all(
    ASSET_FILES.map((file) => copyFile(join(ASSETS_DIR, file), join(outDir, 'assets', file))),
  );
  if (diagrams.some((diagram) => diagram.format === 'mermaid')) {
    await copyMermaid(join(outDir, 'assets', 'mermaid'));
  }

  // Every distinct PlantUML source (current and historical) is rendered once.
  const plantumlCodes = new Map<string, string>();
  for (const diagram of diagrams) {
    if (diagram.format !== 'plantuml') continue;
    plantumlCodes.set(hashCode(diagram.code), diagram.code);
    for (const version of history?.get(diagram.id) ?? []) {
      plantumlCodes.set(hashCode(version.code), version.code);
    }
  }
  const rendered = new Map<string, RenderOutcome>();
  if (plantuml) {
    await forEachLimited([...plantumlCodes], concurrency, async ([hash, code]) => {
      rendered.set(hash, await renderPlantUml(plantuml, code));
    });
  }

  const errors: RenderError[] = [];
  const versionFiles = new Map<string, string>();

  for (const diagram of diagrams) {
    const render = await currentRender(diagram, plantuml, rendered, pagesDir);
    if (render.kind === 'error') {
      errors.push({ id: diagram.id, path: diagram.path, message: render.message });
    }

    const versions = history?.get(diagram.id);
    const entries = versions
      ? historyEntries(diagram, versions, plantuml, rendered, versionFiles)
      : undefined;

    const elements = elementsOf(model.diagrams.get(diagram.id), elementsByKey);
    const linked = decisionsLinking(diagram.id);
    const page = diagramPage({
      siteTitle: title,
      accent: themeColor,
      diagram,
      render,
      ...(entries && { history: entries }),
      elements,
      decisions: linked,
      mentions: decisionsNaming(elements.map((element) => element.key)).filter(
        (decision) => !linked.includes(decision),
      ),
    });
    await writeFile(join(pagesDir, `${diagram.id}.html`), page);
  }

  if (versionFiles.size > 0) {
    await mkdir(join(pagesDir, VERSIONS_DIR), { recursive: true });
    await Promise.all(
      [...versionFiles].map(([file, content]) =>
        writeFile(join(pagesDir, VERSIONS_DIR, file), content),
      ),
    );
  }

  const counts = {
    diagrams: diagrams.length,
    elements: model.elements.length,
    decisions: decisions.length,
  };
  await writeFile(
    join(outDir, 'index.html'),
    indexPage({ title, accent: themeColor, diagrams, model, decisions }),
  );
  await writeFile(
    join(outDir, 'elements.html'),
    elementsPage({ title, accent: themeColor, model, counts }),
  );
  if (model.elements.length > 0) {
    const elementsDir = join(outDir, 'e');
    await mkdir(elementsDir, { recursive: true });
    await Promise.all(
      model.elements.map((element) =>
        writeFile(
          join(elementsDir, `${element.key}.html`),
          elementPage({
            siteTitle: title,
            accent: themeColor,
            element,
            model,
            diagrams,
            decisions: decisionsNaming([element.key]),
            counts,
          }),
        ),
      ),
    );
  }
  if (decisions.length > 0) {
    await writeFile(
      join(outDir, 'decisions.html'),
      decisionsPage({ title, accent: themeColor, decisions, counts }),
    );
    const decisionsDir = join(outDir, 'adr');
    await mkdir(decisionsDir, { recursive: true });
    const sheets = sheetNumbers(diagrams);
    await Promise.all(
      decisions.map((decision) =>
        writeFile(
          join(decisionsDir, `${decision.id}.html`),
          decisionPage({
            siteTitle: title,
            accent: themeColor,
            decision,
            diagrams: diagrams.filter((d) => decision.diagrams.includes(d.id)),
            elements: (mentions.get(decision.id) ?? []).flatMap((key) => {
              const element = elementsByKey.get(key);
              return element ? [element] : [];
            }),
            sheets,
            counts,
          }),
        ),
      ),
    );
  }
  const manifest = createManifest({
    diagrams,
    title,
    generatorVersion: options.generatorVersion ?? VIEWER_VERSION,
    ...(options.repository && { repository: options.repository }),
    ...(options.system && { system: options.system }),
    ...(history && { history }),
    model,
    ...(options.decisions && { decisions: options.decisions }),
  });
  await writeFile(
    join(outDir, 'architecture.json'),
    `${JSON.stringify(manifest, null, 2)}
`,
  );

  return {
    pages: diagrams.length,
    elements: model.elements.length,
    decisions: decisions.length,
    errors,
    versions: [...versionFiles.keys()].filter((file) => file.endsWith('.txt')).length,
  };
}

/** The diagram's elements, in the order they appear in it. */
function elementsOf(
  summary: DiagramModelSummary | undefined,
  byKey: ReadonlyMap<string, ProjectElement>,
): ProjectElement[] {
  if (!summary?.supported) return [];
  return summary.elements.flatMap((key) => {
    const element = byKey.get(key);
    return element ? [element] : [];
  });
}

async function currentRender(
  diagram: DiagramSource,
  plantuml: PlantUmlRenderer | undefined,
  rendered: ReadonlyMap<string, RenderOutcome>,
  pagesDir: string,
): Promise<DiagramRender> {
  if (diagram.format === 'mermaid') return { kind: 'mermaid' };
  if (!plantuml) {
    return { kind: 'error', message: 'PlantUML rendering is not configured for this build.' };
  }

  const outcome = rendered.get(hashCode(diagram.code));
  if (!outcome || 'error' in outcome) {
    return { kind: 'error', message: outcome?.error ?? 'PlantUML rendering failed.' };
  }
  await writeFile(join(pagesDir, `${diagram.id}.svg`), outcome.svg);
  return { kind: 'image', src: `${diagram.id}.svg` };
}

/**
 * Builds the history panel entries, newest first, and registers the files they need.
 * The first entry is always the version the page shows: the working copy when it differs
 * from the latest commit, otherwise the latest commit itself.
 */
function historyEntries(
  diagram: DiagramSource,
  versions: readonly DiagramVersion[],
  plantuml: PlantUmlRenderer | undefined,
  rendered: ReadonlyMap<string, RenderOutcome>,
  files: Map<string, string>,
): HistoryEntry[] {
  const entry = (code: string): Pick<HistoryEntry, 'code' | 'image' | 'error'> => {
    const hash = hashCode(code);
    files.set(`${hash}.txt`, code);
    if (diagram.format === 'mermaid') return { code: `${VERSIONS_DIR}/${hash}.txt` };

    const outcome = plantuml ? rendered.get(hash) : undefined;
    if (outcome && 'svg' in outcome) {
      files.set(`${hash}.svg`, outcome.svg);
      return { code: `${VERSIONS_DIR}/${hash}.txt`, image: `${VERSIONS_DIR}/${hash}.svg` };
    }
    return {
      code: `${VERSIONS_DIR}/${hash}.txt`,
      error: outcome?.error ?? 'PlantUML rendering is not configured for this build.',
    };
  };

  const entries: HistoryEntry[] = versions.map((version) => ({
    commit: version.commit,
    date: version.date,
    author: version.author,
    subject: version.subject,
    ...entry(version.code),
  }));

  if (versions[0]?.code !== diagram.code) {
    entries.unshift({ subject: 'Uncommitted changes', ...entry(diagram.code) });
  }
  return entries;
}

/**
 * Copies Mermaid's minified ESM build: the entry module plus the chunks it loads on demand,
 * one per diagram type, so a page downloads only what its diagram needs. Source maps are
 * left out; they would triple the size of every site.
 */
async function copyMermaid(dest: string): Promise<void> {
  const dist = join(MERMAID_DIR, 'dist');
  await mkdir(dest, { recursive: true });
  await Promise.all([
    copyFile(join(dist, 'mermaid.esm.min.mjs'), join(dest, 'mermaid.esm.min.mjs')),
    copyFile(join(MERMAID_DIR, 'LICENSE'), join(dest, 'LICENSE.txt')),
    cp(join(dist, 'chunks', 'mermaid.esm.min'), join(dest, 'chunks', 'mermaid.esm.min'), {
      recursive: true,
      filter: (source) => !source.endsWith('.map'),
    }),
  ]);
}

async function renderPlantUml(renderer: PlantUmlRenderer, code: string): Promise<RenderOutcome> {
  try {
    return { svg: await renderer.render(code) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Content address for a diagram version: identical code maps to the same files. */
function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex').slice(0, 16);
}

async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next++] as T;
      await task(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}
