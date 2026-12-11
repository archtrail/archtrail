import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { splitFrontmatter } from './metadata.js';
import { toId } from './parse.js';
import type { ProjectElement } from './project-model.js';
import type { DiagramSource } from './types.js';
import type { ValidationIssue } from './validate.js';

/**
 * An Architecture Decision Record, in the MADR or adr-tools format: why the architecture
 * looks the way it does.
 */
export interface Decision {
  /** Stable, URL-safe id: `adr-0001` for numbered records, otherwise from the file name. */
  id: string;
  /** From the file name (`0001-…`, `adr-0001-…`) or an adr-tools title (`# 1. …`). */
  number?: number;
  title: string;
  /** Without Markdown links, a known status in lower case: `accepted`, `superseded by 3. Use Kafka`. */
  status?: string;
  /** As written, usually `YYYY-MM-DD`. */
  date?: string;
  /** MADR `deciders` or `decision-makers`. */
  deciders?: string[];
  /** File, relative to the decisions directory, with forward slashes. */
  path: string;
  /** Absolute path of the file, to resolve its relative links. */
  file: string;
  /** The Markdown after the title, front matter left out. */
  body: string;
  /**
   * Ids of the diagrams it links to: Markdown links to diagram files, and the paths
   * listed under `diagrams:` in its front matter (relative to the diagrams directory).
   */
  diagrams: string[];
  /**
   * Relative link targets as written (anchor left out) that point to a diagram or another
   * decision, mapped to that page on the site, relative to this decision's page.
   */
  links: Record<string, string>;
}

/** Files in a decisions directory that are not decisions. */
const NOT_DECISIONS = /^(readme|index|template|adr-template|.*-template)\.md$/i;

/** Directories searched for decisions when none is configured, relative to the working directory. */
export const DEFAULT_DECISION_DIRS = [
  'docs/adr',
  'docs/adrs',
  'docs/decisions',
  'docs/architecture/decisions',
  'docs/architecture/adr',
  'doc/adr',
  'doc/architecture/decisions',
  'adr',
  'decisions',
] as const;

export interface ReadDecisionsOptions {
  /** The diagrams directory, to resolve links and `diagrams:` entries to diagrams. */
  sourceDir: string;
  diagrams: readonly DiagramSource[];
}

/**
 * Reads every decision record (`.md` file) in `dir` and below, sorted by number, then path.
 * README, index and template files are skipped, and so are files without a `#` title.
 *
 * Issue paths are relative to `options.sourceDir`, like those of `validateDiagrams`.
 */
export async function readDecisions(
  dir: string,
  options: ReadDecisionsOptions,
): Promise<{ decisions: Decision[]; issues: ValidationIssue[] }> {
  const files = (await listMarkdown(dir)).sort();
  const decisions: Decision[] = [];
  const issues: ValidationIssue[] = [];

  for (const file of files) {
    const issuePath = toPosix(relative(options.sourceDir, file));
    const content = (await readFile(file, 'utf8')).replace(/\r\n?/g, '\n');
    const parsed = parseDecision(toPosix(relative(dir, file)), content, (message) =>
      issues.push({ severity: 'warning', rule: 'decision', path: issuePath, message }),
    );
    if (!parsed) continue;

    const ids = new Set<string>();
    const links: Record<string, string> = {};
    for (const { target, anchor } of markdownLinks(parsed.body)) {
      const path = toPosix(relative(options.sourceDir, resolve(dirname(file), target)));
      const inFile = options.diagrams.filter((diagram) => diagram.path === path);
      // In a Markdown file with several diagrams, an anchor naming one's heading picks it.
      const picked = anchor ? inFile.filter((d) => toId(d.title) === toId(anchor)) : [];
      const linked = picked.length > 0 ? picked : inFile;
      for (const diagram of linked) ids.add(diagram.id);
      if (linked[0]) {
        links[picked.length > 0 ? `${target}#${anchor}` : target] = `../d/${linked[0].id}.html`;
      }
    }
    for (const path of parsed.diagramPaths) {
      const found = options.diagrams.filter((d) => d.path === path);
      if (found.length === 0) {
        issues.push({
          severity: 'warning',
          rule: 'decision',
          path: issuePath,
          message: `"diagrams" names ${path}, which is not a diagram file. Paths are relative to the diagrams directory.`,
        });
      }
      for (const diagram of found) ids.add(diagram.id);
    }

    const { diagramPaths: _, ...decision } = parsed;
    decisions.push({ ...decision, file, diagrams: [...ids], links });
  }

  decisions.sort(
    (a, b) =>
      (a.number ?? Number.POSITIVE_INFINITY) - (b.number ?? Number.POSITIVE_INFINITY) ||
      a.path.localeCompare(b.path),
  );
  // Ids must be unique: two records can share a number, e.g. after a merge.
  const seen = new Map<string, number>();
  for (const decision of decisions) {
    const count = (seen.get(decision.id) ?? 0) + 1;
    seen.set(decision.id, count);
    if (count > 1) decision.id = `${decision.id}-${count}`;
  }
  const byFile = new Map(decisions.map((decision) => [decision.file, decision.id]));
  for (const decision of decisions) {
    for (const { target } of markdownLinks(decision.body)) {
      const id = byFile.get(resolve(dirname(decision.file), target));
      if (id !== undefined) decision.links[target] = `${id}.html`;
    }
  }
  return { decisions, issues };
}

type ParsedDecision = Omit<Decision, 'file' | 'diagrams' | 'links'> & { diagramPaths: string[] };

const KNOWN_STATUSES = ['proposed', 'accepted', 'rejected', 'deprecated', 'superseded'];

/**
 * A known status word is written in lower case (`Accepted` → `accepted`, `Superseded by
 * ADR-0005` → `superseded by ADR-0005`), so records written in either style read the
 * same. Any other status stays as written.
 */
function normalStatus(status: string): string {
  const word = /^[a-z]+/i.exec(status)?.[0] ?? '';
  return KNOWN_STATUSES.includes(word.toLowerCase())
    ? word.toLowerCase() + status.slice(word.length)
    : status;
}

/**
 * Parses one decision record. Understands MADR (front matter, or `* Status:` lines in
 * older versions) and adr-tools (`# 1. Title`, `Date:` and a `## Status` section).
 *
 * @returns `undefined` for a file without a `#` title.
 */
export function parseDecision(
  path: string,
  content: string,
  report: (message: string) => void = () => {},
): ParsedDecision | undefined {
  const { frontmatter, body: text } = splitFrontmatter(content);
  const data = frontmatter === undefined ? {} : readFrontmatter(frontmatter, report);

  const heading = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(text);
  if (!heading) return undefined;
  let title = (heading[1] as string).trim();
  const body = text.slice((heading.index ?? 0) + heading[0].length).replace(/^\n+/, '');

  const fileName = posix.basename(path, '.md');
  let number = /^(?:adr[-_]?)?(\d+)(?=[-_.]|$)/i.exec(fileName)?.[1];
  const numbered = /^(\d+)\.\s+(.+)$/.exec(title);
  if (numbered) {
    number ??= numbered[1];
    title = numbered[2] as string;
  }

  const field = (name: string) => {
    // MADR 2: `* Status: accepted`; adr-tools: `Date: 2026-01-02`.
    const line = new RegExp(`^(?:[*-][ \\t]+)?${name}:[ \\t]*(.+)$`, 'im').exec(body);
    return line?.[1]?.trim();
  };
  const section = /^##[ \t]+Status[ \t]*\n+([^\n#][^\n]*)/im.exec(body)?.[1]?.trim();

  const status = text_(data.status) ?? field('status') ?? section;
  const date = text_(data.date) ?? field('date');
  const deciders =
    list(data.deciders) ??
    list(data['decision-makers']) ??
    field('deciders')
      ?.split(',')
      .map((name) => name.trim())
      .filter(Boolean);

  const n = number === undefined ? undefined : Number.parseInt(number, 10);
  return {
    id: n === undefined ? toId(fileName) : `adr-${String(n).padStart(4, '0')}`,
    ...(n !== undefined && { number: n }),
    title: stripLinks(title),
    ...(status && { status: normalStatus(stripLinks(status)) }),
    ...(date && { date }),
    ...(deciders && deciders.length > 0 && { deciders }),
    path,
    body,
    diagramPaths: list(data.diagrams) ?? [],
  };
}

/**
 * Keys of the elements a decision names in its title or text, by their label or any other
 * name, as whole words, ignoring case. Names shorter than three characters are ignored.
 */
export function mentionedElements(
  decision: Pick<Decision, 'title' | 'body'>,
  elements: readonly ProjectElement[],
): string[] {
  const text = ` ${decision.title}\n${decision.body} `.toLowerCase();
  return elements
    .filter((element) =>
      [element.label, ...element.names].some((name) => {
        const needle = name.toLowerCase().trim();
        if (needle.length < 3) return false;
        const pattern = new RegExp(
          `(?<![\\p{L}\\p{N}])${escapeRegExp(needle)}(?![\\p{L}\\p{N}])`,
          'u',
        );
        return pattern.test(text);
      }),
    )
    .map((element) => element.key);
}

export function readFrontmatter(
  frontmatter: string,
  report: (message: string) => void,
): Record<string, unknown> {
  try {
    const data: unknown = parseYaml(frontmatter);
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  } catch (error) {
    report(`Invalid front matter: ${(error as Error).message.split('\n')[0]}`);
    return {};
  }
}

/** The relative Markdown links in `text`: the target file, and the anchor if any. */
export function markdownLinks(text: string): { target: string; anchor?: string }[] {
  return [...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)]
    .map((match) => {
      const [target = '', anchor] = (match[1] as string).split('#', 2);
      return { target: decode(target), ...(anchor && { anchor: decode(anchor) }) };
    })
    .filter(({ target }) => target !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(target));
}

function decode(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

async function listMarkdown(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listMarkdown(path)));
    else if (entry.isFile() && /\.md$/i.test(entry.name) && !NOT_DECISIONS.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

const text_ = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : undefined;

const list = (value: unknown): string[] | undefined => {
  if (typeof value === 'string')
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  return undefined;
};

/** `[3. Use Kafka](0003-use-kafka.md)` → `3. Use Kafka`. */
const stripLinks = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();

const toPosix = (path: string) => path.split(sep).join('/');

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
