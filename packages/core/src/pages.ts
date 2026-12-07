import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import type { Decision } from './decisions.js';
import { markdownLinks, readFrontmatter } from './decisions.js';
import { splitFrontmatter } from './metadata.js';
import { toId } from './parse.js';
import type { DiagramSource } from './types.js';
import type { ValidationIssue } from './validate.js';

/**
 * A documentation page: a Markdown file from the pages directory, shown under the site's
 * Docs tab next to the diagrams and decisions it links to.
 */
export interface Page {
  /** Stable, URL-safe id from the path: `guides/ci.md` → `guides-ci`. The home page is `index`. */
  id: string;
  /** Front matter `title`, else the first `#` heading, else the file name. */
  title: string;
  /** Front matter `description`: a line under the title and in the Docs list. */
  description?: string;
  /** Front matter `order`, else a number prefix of the file name (`01-install.md`). */
  order?: number;
  /** File, relative to the pages directory, with forward slashes. */
  path: string;
  /** Absolute path of the file. */
  file: string;
  /** The Markdown after the title, front matter left out. */
  body: string;
  /**
   * Relative link targets as written (with `#anchor` when one was given) that point to
   * another page, a diagram or a decision, mapped to that page's path from the site root:
   * `p/<id>.html`, `d/<id>.html` or `adr/<id>.html`.
   */
  links: Record<string, string>;
  /** Relative image targets as written, mapped to the absolute path of the image file. */
  images: Record<string, string>;
  /** Ids of the diagrams it links to. */
  diagrams: string[];
}

export interface ReadPagesOptions {
  /** The diagrams directory, to resolve links to diagrams. */
  sourceDir: string;
  diagrams: readonly DiagramSource[];
  /** Decisions, to resolve links to their records. */
  decisions?: readonly Decision[];
}

/** File names that make a directory's page: the Docs home at the top of the pages directory. */
const HOME = /^(?:index|readme)\.md$/i;
const IMAGE = /\.(?:png|jpe?g|gif|svg|webp|avif)$/i;

/**
 * Reads every page (`.md` file) in `dir` and below: the home page (`index.md` or
 * `README.md` at the top) first, then by order, then by path.
 *
 * Issue paths are relative to `options.sourceDir`, like those of `validateDiagrams`.
 */
export async function readPages(
  dir: string,
  options: ReadPagesOptions,
): Promise<{ pages: Page[]; issues: ValidationIssue[] }> {
  const root = resolve(dir);
  const files = (await listMarkdown(root)).sort();
  const pages: Page[] = [];
  const issues: ValidationIssue[] = [];
  const warn = (file: string, message: string) =>
    issues.push({
      severity: 'warning',
      rule: 'page',
      path: toPosix(relative(options.sourceDir, file)),
      message,
    });

  for (const file of files) {
    const content = (await readFile(file, 'utf8')).replace(/\r\n?/g, '\n');
    const page = parsePage(toPosix(relative(root, file)), content, (message) =>
      warn(file, message),
    );
    const images: Record<string, string> = {};
    for (const { target } of markdownImages(page.body)) {
      const image = resolve(dirname(file), target);
      if (!IMAGE.test(image)) continue;
      if (!isInside(image, root)) {
        warn(file, `The image ${target} is outside the pages directory; the site shows its text.`);
      } else if (!(await isFile(image))) {
        warn(file, `The image ${target} does not exist.`);
      } else {
        images[target] = image;
      }
    }
    pages.push({ ...page, file, links: {}, images, diagrams: [] });
  }

  pages.sort(
    (a, b) =>
      Number(b.id === 'index') - Number(a.id === 'index') ||
      (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) ||
      a.path.localeCompare(b.path),
  );
  const seen = new Map<string, number>();
  for (const page of pages) {
    const count = (seen.get(page.id) ?? 0) + 1;
    seen.set(page.id, count);
    if (count > 1) page.id = `${page.id}-${count}`;
  }

  const pageByFile = new Map(pages.map((page) => [page.file, page.id]));
  const decisionByFile = new Map((options.decisions ?? []).map((d) => [d.file, d.id]));
  for (const page of pages) {
    const ids = new Set<string>();
    for (const { target, anchor } of markdownLinks(page.body)) {
      const file = resolve(dirname(page.file), target);
      const key = anchor ? `${target}#${anchor}` : target;
      const pageId = pageByFile.get(file);
      const decisionId = decisionByFile.get(file);
      if (pageId !== undefined) {
        page.links[key] = `p/${pageId}.html${anchor ? `#${anchor}` : ''}`;
        continue;
      }
      if (decisionId !== undefined) {
        page.links[key] = `adr/${decisionId}.html${anchor ? `#${anchor}` : ''}`;
        continue;
      }
      const path = toPosix(relative(options.sourceDir, file));
      const inFile = options.diagrams.filter((diagram) => diagram.path === path);
      // In a Markdown file with several diagrams, an anchor naming one's heading picks it.
      const picked = anchor ? inFile.filter((d) => toId(d.title) === toId(anchor)) : [];
      const linked = picked.length > 0 ? picked : inFile;
      for (const diagram of linked) ids.add(diagram.id);
      if (linked[0]) page.links[key] = `d/${linked[0].id}.html`;
    }
    page.diagrams = [...ids];
  }
  return { pages, issues };
}

type ParsedPage = Omit<Page, 'file' | 'links' | 'images' | 'diagrams'>;

/** Parses one page: front matter, then the title from the first `#` heading if there is one. */
export function parsePage(
  path: string,
  content: string,
  report: (message: string) => void = () => {},
): ParsedPage {
  const { frontmatter, body: text } = splitFrontmatter(content);
  const data = frontmatter === undefined ? {} : readFrontmatter(frontmatter, report);
  const fileName = posix.basename(path, posix.extname(path));

  let body = text.replace(/^\n+/, '');
  let title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : undefined;
  const heading = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(body);
  // The first heading is the title when nothing but blank lines comes before it.
  if (heading && body.slice(0, heading.index).trim() === '') {
    title ??= heading[1]?.trim();
    body = body.slice((heading.index ?? 0) + heading[0].length).replace(/^\n+/, '');
  }
  const numbered = /^(\d+)[-_.]\s*(.*)$/.exec(fileName);
  title ??= humanize(numbered?.[2] || fileName);

  const order =
    typeof data.order === 'number' && Number.isFinite(data.order)
      ? data.order
      : numbered
        ? Number.parseInt(numbered[1] as string, 10)
        : undefined;
  const description =
    typeof data.description === 'string' && data.description.trim()
      ? data.description.trim()
      : undefined;

  const isHome = HOME.test(posix.basename(path)) && !path.includes('/');
  const slug = path
    .replace(/\.md$/i, '')
    .split('/')
    .map((part) => part.replace(/^\d+[-_.]\s*(?=.)/, ''))
    .join('/');
  return {
    id: isHome ? 'index' : toId(slug) === 'index' ? 'index-page' : toId(slug),
    title,
    ...(description && { description }),
    ...(order !== undefined && { order }),
    path,
    body,
  };
}

/** The relative image targets in `text`. */
function markdownImages(text: string): { target: string }[] {
  return [...text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)]
    .map((match) => ({ target: decode((match[1] as string).split('#')[0] as string) }))
    .filter(({ target }) => target !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(target));
}

function decode(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/** `getting-started` → `Getting started`. */
function humanize(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Untitled';
}

async function listMarkdown(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listMarkdown(path)));
    else if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(path);
  }
  return files;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function isInside(path: string, dir: string): boolean {
  const rel = relative(dir, path);
  return rel !== '' && !rel.startsWith('..') && !/^[a-z]:/i.test(rel) && !rel.startsWith(sep);
}

const toPosix = (path: string) => path.split(sep).join('/');
