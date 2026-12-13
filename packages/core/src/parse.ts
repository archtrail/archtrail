import { posix } from 'node:path';
import { drawioPages } from './drawio.js';
import { splitFrontmatter } from './metadata.js';
import { isStructurizrWorkspace, structurizrViews } from './structurizr.js';
import type { DiagramFormat, DiagramSource } from './types.js';

type SourceKind = DiagramFormat | 'markdown';

const EXTENSION_KINDS: Readonly<Record<string, SourceKind>> = {
  '.mmd': 'mermaid',
  '.mermaid': 'mermaid',
  '.puml': 'plantuml',
  '.plantuml': 'plantuml',
  '.pu': 'plantuml',
  '.md': 'markdown',
  '.drawio': 'drawio',
  '.drawio.svg': 'drawio',
  '.dsl': 'structurizr',
  '.d2': 'd2',
};

const FENCE_LANGUAGES: Readonly<Record<string, DiagramFormat>> = {
  mermaid: 'mermaid',
  plantuml: 'plantuml',
  puml: 'plantuml',
  d2: 'd2',
};

/** Mermaid diagram types that accept a `title <text>` statement. */
const MERMAID_TYPES_WITH_TITLE = new Set([
  'gantt',
  'pie',
  'journey',
  'timeline',
  'quadrantchart',
  'xychart-beta',
  'xychart',
  'radar-beta',
]);

export const DEFAULT_CATEGORY = 'general';

/** Whether the file extension is one archtrail scans for diagrams. */
export function isDiagramFile(path: string): boolean {
  return kindOf(extensionOf(path)) !== undefined;
}

/**
 * Extracts every diagram from a single file.
 *
 * @param path - Path relative to the scanned root. Backslashes are accepted.
 * @param content - Raw file content.
 * @returns The diagrams in the file, in source order. Empty for unsupported files
 *   and for Markdown files without diagram blocks.
 */
export function parseDiagramFile(path: string, content: string): DiagramSource[] {
  const relPath = path.replaceAll('\\', '/');
  const ext = extensionOf(relPath);
  const kind = kindOf(ext);
  if (!kind) return [];

  const text = content.replace(/\r\n?/g, '\n');
  // The extension is part of the id, so `api.mmd` and `api.puml` never claim the same page.
  const baseId = toId(relPath);
  const fileTitle = posix.basename(relPath).slice(0, -ext.length);
  const category = categoryOf(relPath);

  if (kind === 'drawio') {
    return drawioDiagrams(text, ext, { id: baseId, title: fileTitle, path: relPath, category });
  }

  if (kind === 'structurizr') {
    return structurizrDiagrams(text, { id: baseId, title: fileTitle, path: relPath, category });
  }

  if (kind !== 'markdown') {
    const code = text.trim();
    return [
      {
        id: baseId,
        title: titleFromCode(kind, code) ?? fileTitle,
        format: kind,
        path: relPath,
        category,
        code,
        line: firstContentLine(text.split('\n'), 1),
      },
    ];
  }

  // Front matter is metadata, not content: a `# comment` in it must not become a heading.
  const blocks = extractMarkdownBlocks(splitFrontmatter(text).body);
  return blocks.map((block, index) => ({
    id: index === 0 ? baseId : `${baseId}-${index + 1}`,
    title:
      block.heading ??
      titleFromCode(block.format, block.code) ??
      (blocks.length > 1 ? `${fileTitle} (${index + 1})` : fileTitle),
    format: block.format,
    path: relPath,
    category,
    code: block.code,
    line: block.line,
  }));
}

/**
 * A `.drawio.svg` is one diagram: the picture shows one page. A `.drawio` file gives one
 * diagram per page, titled with the page name unless it is draw.io's default (`Page-1`),
 * then with the file name. A file that cannot
 * be read is kept whole, so validation can say what is wrong with it.
 */
function drawioDiagrams(
  text: string,
  ext: string,
  file: { id: string; title: string; path: string; category: string },
): DiagramSource[] {
  const base = { path: file.path, category: file.category, format: 'drawio' as const };
  const whole = [{ ...base, id: file.id, title: file.title, code: text.trim(), line: 1 }];
  if (ext !== '.drawio') return whole;
  let pages: ReturnType<typeof drawioPages>;
  try {
    pages = drawioPages(text);
  } catch {
    return whole;
  }
  return pages.map((page, index) => ({
    ...base,
    id: index === 0 ? file.id : `${file.id}-${index + 1}`,
    title:
      page.name !== undefined && !/^Page-\d+$/.test(page.name)
        ? page.name
        : pages.length === 1
          ? file.title
          : `${file.title} (${index + 1})`,
    code: page.xml,
    line: page.line ?? 1,
  }));
}

/**
 * A Structurizr workspace gives one diagram per view (system landscape, system context,
 * container, component, dynamic), titled with the view's title. Each diagram's code is
 * the whole workspace with the other views' lines left blank, so it draws one view and
 * its lines are the file's. The first view keeps the file's id; the others add their
 * key, or their position when they have none. A workspace without views is one diagram
 * of the whole model; one that cannot be read is kept whole for validation to report.
 * A fragment, which a workspace pulls in with `!include`, is no diagram of its own, nor is
 * an empty file (a placeholder to include).
 */
function structurizrDiagrams(
  text: string,
  file: { id: string; title: string; path: string; category: string },
): DiagramSource[] {
  if (!isStructurizrWorkspace(text)) return [];
  const base = { path: file.path, category: file.category, format: 'structurizr' as const };
  const lines = text.split('\n');
  const whole = [
    {
      ...base,
      id: file.id,
      title: file.title,
      code: text.trim(),
      line: firstContentLine(lines, 1),
    },
  ];
  let views: ReturnType<typeof structurizrViews>;
  try {
    views = structurizrViews(text);
  } catch {
    return whole;
  }
  if (views.length === 0) return whole;
  const used = new Set<string>();
  return views.map((view, index) => {
    const code = lines.map((line, i) =>
      views.some((other) => other !== view && i + 1 >= other.start && i + 1 <= other.end)
        ? ''
        : line,
    );
    let id = index === 0 ? file.id : `${file.id}-${view.key ? toId(view.key) : index + 1}`;
    if (used.has(id)) id = `${file.id}-${index + 1}`;
    used.add(id);
    return {
      ...base,
      id,
      title: view.title,
      code: code.join('\n').trim(),
      line: firstContentLine(code, 1),
    };
  });
}

/** Line number of the first non-blank line in `lines`, where `lines[0]` is line `start`. */
function firstContentLine(lines: readonly string[], start: number): number {
  const index = lines.findIndex((line) => line.trim() !== '');
  return start + Math.max(0, index);
}

/** Turns arbitrary text into a lowercase, dash-separated, URL-safe id. */
export function toId(value: string): string {
  const id = value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return id || 'diagram';
}

interface MarkdownBlock {
  format: DiagramFormat;
  code: string;
  heading: string | undefined;
  /** Line where the code starts. */
  line: number;
}

interface OpenFence {
  marker: string;
  format: DiagramFormat | undefined;
  lines: string[];
  /** Line right after the opening fence. */
  start: number;
}

const HEADING = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

function extractMarkdownBlocks(text: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const headingUses = new Map<string, number>();
  let heading: string | undefined;
  let fence: OpenFence | undefined;

  for (const [index, line] of text.split('\n').entries()) {
    if (fence) {
      if (closesFence(line, fence.marker)) {
        if (fence.format) {
          blocks.push({
            format: fence.format,
            code: fence.lines.join('\n').trim(),
            heading: uniqueHeading(heading, headingUses),
            line: firstContentLine(fence.lines, fence.start),
          });
        }
        fence = undefined;
      } else {
        fence.lines.push(line);
      }
      continue;
    }

    const open = FENCE_OPEN.exec(line);
    if (open) {
      const language = (open[2] ?? '').toLowerCase();
      fence = {
        marker: open[1] ?? '```',
        format: Object.hasOwn(FENCE_LANGUAGES, language) ? FENCE_LANGUAGES[language] : undefined,
        lines: [],
        start: index + 2,
      };
      continue;
    }

    const headingText = HEADING.exec(line)?.[1];
    if (headingText) heading = headingText.trim();
  }

  return blocks;
}

function closesFence(line: string, marker: string): boolean {
  const close = FENCE_CLOSE.exec(line)?.[1];
  return close !== undefined && close[0] === marker[0] && close.length >= marker.length;
}

/** Returns the heading, suffixed with ` (n)` when several blocks share it. */
function uniqueHeading(heading: string | undefined, uses: Map<string, number>): string | undefined {
  if (heading === undefined) return undefined;
  const count = (uses.get(heading) ?? 0) + 1;
  uses.set(heading, count);
  return count === 1 ? heading : `${heading} (${count})`;
}

function titleFromCode(format: DiagramFormat, code: string): string | undefined {
  if (format === 'drawio' || format === 'structurizr' || format === 'd2') return undefined;
  return format === 'mermaid' ? mermaidTitle(code) : plantumlTitle(code);
}

function mermaidTitle(code: string): string | undefined {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(code);
  const frontmatterTitle = frontmatter?.[1]
    ? /^title:[ \t]*(.+)$/m.exec(frontmatter[1])?.[1]
    : undefined;
  if (frontmatterTitle) return clean(frontmatterTitle);

  const commentTitle = /^[ \t]*%%[ \t]*title:[ \t]*(.+)$/im.exec(code)?.[1];
  if (commentTitle) return clean(commentTitle);

  const body = frontmatter ? code.slice(frontmatter[0].length) : code;
  const diagramType = body
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '' && !line.startsWith('%%'))
    ?.split(/\s+/)[0]
    ?.toLowerCase();
  if (diagramType && MERMAID_TYPES_WITH_TITLE.has(diagramType)) {
    const statement = /^[ \t]*title[ \t]+(.+)$/m.exec(body)?.[1];
    if (statement) return clean(statement);
  }
  return undefined;
}

function plantumlTitle(code: string): string | undefined {
  const statement = /^[ \t]*title[ \t]+(.+)$/im.exec(code)?.[1];
  if (statement) return clean(statement);

  const name = /^[ \t]*@startuml[ \t]+([^(\s].*)$/im.exec(code)?.[1];
  return name ? clean(name) : undefined;
}

function clean(value: string): string | undefined {
  const trimmed = value
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .trim();
  return trimmed || undefined;
}

function kindOf(ext: string): SourceKind | undefined {
  return Object.hasOwn(EXTENSION_KINDS, ext) ? EXTENSION_KINDS[ext] : undefined;
}

export function extensionOf(path: string): string {
  const lower = path.replaceAll('\\', '/').toLowerCase();
  return lower.endsWith('.drawio.svg') ? '.drawio.svg' : posix.extname(lower);
}

function categoryOf(relPath: string): string {
  const slash = relPath.indexOf('/');
  return slash > 0 ? relPath.slice(0, slash) : DEFAULT_CATEGORY;
}
