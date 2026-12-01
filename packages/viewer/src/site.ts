import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DiagramSource } from '@archtrail/core';
import type { PlantUmlRenderer } from './plantuml.js';
import { type DiagramRender, diagramPage, indexPage } from './templates.js';

export interface BuildSiteOptions {
  diagrams: readonly DiagramSource[];
  /** Created if missing. Existing files with the same names are overwritten. */
  outDir: string;
  /** @defaultValue `'Architecture Diagrams'` */
  title?: string;
  /** Accent color as a hex value. @defaultValue `'#4f46e5'` */
  themeColor?: string;
  /**
   * Renders PlantUML diagrams at build time. Without one, PlantUML pages show the
   * source and an error explaining that rendering is not configured.
   */
  plantuml?: PlantUmlRenderer;
  /** Maximum PlantUML renders running at the same time. @defaultValue `4` */
  concurrency?: number;
}

export interface RenderError {
  id: string;
  path: string;
  message: string;
}

export interface BuildSiteResult {
  /** Number of diagram pages written. */
  pages: number;
  /** Diagrams that could not be rendered. Their pages are still written, showing the error. */
  errors: RenderError[];
}

const ASSETS_DIR = fileURLToPath(new URL('../assets/', import.meta.url));
const ASSET_FILES = ['viewer.css', 'viewer.js'] as const;
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Writes a static, self-contained diagram website to `outDir`. */
export async function buildSite(options: BuildSiteOptions): Promise<BuildSiteResult> {
  const {
    diagrams,
    outDir,
    title = 'Architecture Diagrams',
    themeColor = '#4f46e5',
    plantuml,
    concurrency = 4,
  } = options;

  if (!HEX_COLOR.test(themeColor)) {
    throw new Error(`themeColor must be a hex color such as #4f46e5, got: ${themeColor}`);
  }

  const pagesDir = join(outDir, 'd');
  await mkdir(pagesDir, { recursive: true });
  await mkdir(join(outDir, 'assets'), { recursive: true });
  await Promise.all(
    ASSET_FILES.map((file) => copyFile(join(ASSETS_DIR, file), join(outDir, 'assets', file))),
  );

  const errors: RenderError[] = [];

  await forEachLimited(diagrams, concurrency, async (diagram) => {
    const render = await renderDiagram(diagram, plantuml, pagesDir);
    if (render.kind === 'error') {
      errors.push({ id: diagram.id, path: diagram.path, message: render.message });
    }
    const page = diagramPage({ siteTitle: title, accent: themeColor, diagram, render });
    await writeFile(join(pagesDir, `${diagram.id}.html`), page);
  });

  await writeFile(join(outDir, 'index.html'), indexPage({ title, accent: themeColor, diagrams }));
  await writeFile(
    join(outDir, 'diagrams.json'),
    `${JSON.stringify(
      diagrams.map(({ id, title, format, path, category }) => ({
        id,
        title,
        format,
        path,
        category,
      })),
      null,
      2,
    )}\n`,
  );

  // Keep error order stable regardless of which render finished first.
  const order = new Map(diagrams.map((d, index) => [d.id, index]));
  errors.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  return { pages: diagrams.length, errors };
}

async function renderDiagram(
  diagram: DiagramSource,
  plantuml: PlantUmlRenderer | undefined,
  pagesDir: string,
): Promise<DiagramRender> {
  if (diagram.format === 'mermaid') return { kind: 'mermaid' };

  if (!plantuml) {
    return {
      kind: 'error',
      message: 'PlantUML rendering is not configured for this build.',
    };
  }

  try {
    const svg = await plantuml.render(diagram.code);
    await writeFile(join(pagesDir, `${diagram.id}.svg`), svg);
    return { kind: 'image', src: `${diagram.id}.svg` };
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : String(error) };
  }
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
