import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import {
  CODEOWNERS_FILES,
  type CodeOwnersRule,
  findRepositoryRoot,
  ownersOf,
  parseCodeOwners,
  readCodeOwners,
  repoRelative,
} from './codeowners.js';
import { Git, resolveCommit } from './git.js';
import { compileIgnore } from './glob.js';
import { createIdentity, type ElementIdentity } from './identity.js';
import {
  expandIncludes,
  type IncludeFiles,
  type IncludeSyntax,
  type LineOrigin,
  segmentsOf,
} from './includes.js';
import {
  applyMetadata,
  frontmatterMetadata,
  METADATA_FILES,
  type MetadataFile,
  parseMetadataFile,
  splitFrontmatter,
} from './metadata.js';
import { extensionOf, isDiagramFile, parseDiagramFile } from './parse.js';
import { structurizrViews } from './structurizr.js';
import {
  BACKSTAGE_FILES,
  backstageDefaults,
  mergeSystem,
  parseBackstageCatalog,
  readBackstageCatalog,
  type SystemFields,
  type SystemInfo,
} from './system.js';
import type { DiagramMetadata, DiagramSource } from './types.js';
import type { ValidationIssue } from './validate.js';

export interface DiscoverOptions {
  /**
   * Directory names skipped anywhere in the tree. Hidden directories (names starting
   * with `.`) are always skipped.
   * @defaultValue `['node_modules', 'dist', 'build', 'coverage']`
   */
  ignoreDirs?: readonly string[];
  /**
   * Glob patterns for files and directories to skip, relative to `rootDir`:
   * `drafts`, `*.wip.puml`, `legacy/**`. See {@link compileIgnore} for the syntax.
   */
  ignore?: readonly string[];
  /**
   * Take the owner of diagrams that have none in `architecture.yml` or front matter from
   * the repository's CODEOWNERS file. @defaultValue `true`
   */
  codeOwners?: boolean;
  /**
   * Read the Backstage `catalog-info.yaml` at the repository root: its name, owner and
   * domain describe the system, and owner and domain are defaults for every diagram.
   * @defaultValue `true`
   */
  backstage?: boolean;
}

export interface DiscoveredProject {
  /** Every diagram, sorted by path, with metadata applied. */
  diagrams: DiagramSource[];
  /** Problems in `architecture.yml` files and Markdown front matter. */
  issues: ValidationIssue[];
  /** Synonyms and distinct names from the `elements:` sections of `architecture.yml` files. */
  identity: ElementIdentity;
  /**
   * The system the diagrams describe: `system:` in the root `architecture.yml` over the
   * Backstage catalog file. Absent when neither names it.
   */
  system?: SystemInfo;
}

const DEFAULT_IGNORED_DIRS = ['node_modules', 'dist', 'build', 'coverage'] as const;

/**
 * Recursively finds and parses every diagram under `rootDir`, with its metadata
 * from `architecture.yml` files and Markdown front matter.
 *
 * Results are sorted by path, so output is the same on every machine. Ids are made
 * unique: when two files map to the same id, later ones get a numeric suffix.
 * Invalid metadata never stops discovery: it is skipped and reported in `issues`.
 *
 * @throws When `rootDir` does not exist or is not a directory.
 */
export async function discoverProject(
  rootDir: string,
  options: DiscoverOptions = {},
): Promise<DiscoveredProject> {
  const filter = fileFilter(options);
  const { diagramFiles, metadataFiles } = await listFiles(rootDir, filter);
  const backstageIssues: ValidationIssue[] = [];
  let backstage: SystemFields | undefined;
  if (options.backstage !== false) {
    const root = await findRepositoryRoot(rootDir);
    const found =
      root === undefined
        ? undefined
        : await readBackstageCatalog(root, (file, message) =>
            backstageIssues.push({
              severity: 'warning',
              rule: 'backstage',
              path: posixJoin(repoRelative(rootDir, root), file),
              message,
            }),
          );
    backstage = found?.fields;
  }
  const project = await assembleProject(
    diagramFiles,
    metadataFiles,
    (file) => readFile(join(rootDir, file), 'utf8'),
    {
      read: (file) => readFile(join(rootDir, file), 'utf8').catch(() => undefined),
      list: (dir) => filesUnder(rootDir, dir),
    },
    backstage,
  );
  project.issues.push(...backstageIssues);
  if (options.codeOwners !== false) {
    const found = await readCodeOwners(rootDir);
    if (found) {
      const prefix = repoRelative(found.root, rootDir);
      applyCodeOwners(project.diagrams, found.codeOwners.rules, prefix === '' ? '' : `${prefix}/`);
    }
  }
  return project;
}

/** Diagrams without an owner get the owners CODEOWNERS gives their file, space-separated. */
function applyCodeOwners(
  diagrams: DiagramSource[],
  rules: readonly CodeOwnersRule[],
  prefix: string,
): void {
  for (const diagram of diagrams) {
    if (diagram.metadata?.owner !== undefined) continue;
    const owners = ownersOf(rules, prefix + diagram.path);
    if (owners.length > 0) diagram.metadata = { ...diagram.metadata, owner: owners.join(' ') };
  }
}

export interface RevisionOptions extends DiscoverOptions {
  /** @defaultValue `'git'` */
  gitBinary?: string;
}

/**
 * Like {@link discoverProject}, reading the files as they were at a git revision
 * instead of from the working tree: `main`, `HEAD~3`, a tag or a commit hash.
 * `rootDir` is a directory of the working tree; its contents at `revision` are read.
 * When it did not exist at that revision, the project is empty.
 *
 * @throws When `rootDir` is not inside a git repository or `revision` is not a commit.
 */
export async function discoverProjectAtRevision(
  rootDir: string,
  revision: string,
  options: RevisionOptions = {},
): Promise<DiscoveredProject> {
  const git = new Git(options.gitBinary ?? 'git', rootDir);
  const commit = await resolveCommit(git, revision);
  const prefix = (await git.text(['rev-parse', '--show-prefix'])).trim();

  // <mode> SP <type> SP <object> TAB <path> NUL, paths from the repository root.
  const listing = await git.text(['ls-tree', '-r', '-z', '--full-name', commit, '--', '.']);
  const objects = new Map<string, string>();
  for (const entry of listing.split('\0')) {
    const match = /^\d+ blob (\S+)\t(.+)$/s.exec(entry);
    if (match?.[1] && match[2]?.startsWith(prefix)) {
      objects.set(match[2].slice(prefix.length), match[1]);
    }
  }

  const filter = fileFilter(options);
  const diagramFiles: string[] = [];
  const metadataFiles: string[] = [];
  for (const path of objects.keys()) {
    const kind = filter(path);
    if (kind === 'diagram') diagramFiles.push(path);
    else if (kind === 'metadata') metadataFiles.push(path);
  }

  const wanted = [...diagramFiles, ...metadataFiles];
  const contents = await git.blobs(wanted.map((path) => objects.get(path) ?? ''));
  const byPath = new Map(wanted.map((path, i) => [path, contents[i] ?? '']));
  let backstage: SystemFields | undefined;
  if (options.backstage !== false) {
    const files = await git.blobs(BACKSTAGE_FILES.map((file) => `${commit}:${file}`));
    const content = files.find((file) => file !== undefined);
    if (content !== undefined) backstage = parseBackstageCatalog(content, () => {});
  }
  const project = await assembleProject(
    diagramFiles.sort(byCodeUnit),
    metadataFiles.sort(byCodeUnit),
    async (file) => byPath.get(file) ?? '',
    {
      read: async (file) => {
        if (byPath.has(file)) return byPath.get(file);
        const object = objects.get(file);
        return object === undefined ? undefined : (await git.blobs([object]))[0];
      },
      list: async (dir) => [...objects.keys()].filter((path) => path.startsWith(`${dir}/`)),
    },
    backstage,
  );
  if (options.codeOwners !== false) {
    const files = await git.blobs(CODEOWNERS_FILES.map((file) => `${commit}:${file}`));
    const content = files.find((file) => file !== undefined);
    if (content !== undefined) applyCodeOwners(project.diagrams, parseCodeOwners(content), prefix);
  }
  return project;
}

async function assembleProject(
  diagramFiles: readonly string[],
  metadataFiles: readonly string[],
  read: (file: string) => Promise<string>,
  files: IncludeFiles,
  backstage?: SystemFields,
): Promise<DiscoveredProject> {
  const issues: ValidationIssue[] = [];
  const reporter = (path: string) => (message: string) =>
    issues.push({ severity: 'error', rule: 'metadata', path, message });

  let diagrams: DiagramSource[] = [];
  const frontmatter = new Map<string, DiagramMetadata>();
  const fragments = new Set<string>();
  for (const file of diagramFiles) {
    const content = await read(file);
    const parsed = await parseWithIncludes(file, content, files);
    diagrams.push(...parsed.diagrams);
    for (const path of parsed.plantumlIncludes) fragments.add(path);
    for (const problem of parsed.problems) {
      issues.push({ severity: 'warning', rule: 'include', ...problem });
    }
    if (file.toLowerCase().endsWith('.md')) {
      const yaml = splitFrontmatter(content.replace(/\r\n?/g, '\n')).frontmatter;
      if (yaml !== undefined) frontmatter.set(file, frontmatterMetadata(yaml, reporter(file)));
    }
  }

  // A PlantUML file without `@startuml` that another diagram includes is a part of that
  // diagram (styles, macros, shared elements), not a diagram of its own.
  diagrams = diagrams.filter(
    (diagram) =>
      !(
        fragments.has(diagram.path) &&
        diagram.format === 'plantuml' &&
        !diagram.path.toLowerCase().endsWith('.md') &&
        !/^\s*@start\w+/im.test(diagram.code)
      ),
  );

  const metadata: MetadataFile[] = [];
  for (const file of metadataFiles) {
    metadata.push(parseMetadataFile(file, await read(file), reporter(file)));
  }

  const identity = createIdentity(
    metadata.flatMap(({ path, elements }) => (elements ? [{ path, elements }] : [])),
    (path, message) => issues.push({ severity: 'error', rule: 'elements', path, message }),
  );
  const base = backstageDefaults(backstage);
  const applied = applyMetadata(withUniqueIds(diagrams), metadata, frontmatter, base);
  const rootFile = metadata.find((file) => file.dir === '');
  const system = mergeSystem([backstage, rootFile?.system], {
    ...base,
    ...rootFile?.defaults,
  });
  return {
    diagrams: applied.diagrams,
    issues: [...issues, ...applied.issues],
    identity,
    ...(system && { system }),
  };
}

type FileKind = 'diagram' | 'metadata' | 'directory' | undefined;

/**
 * What discovery does with a path relative to the root: `undefined` skips it (and, for a
 * directory, everything below it). Directories are recognised by a trailing slash.
 */
function fileFilter(options: DiscoverOptions): (relPath: string) => FileKind {
  const ignoredDirs = new Set<string>(options.ignoreDirs ?? DEFAULT_IGNORED_DIRS);
  const isIgnored = compileIgnore(options.ignore ?? []);
  const keepDir = (relDir: string) => {
    const name = relDir.slice(relDir.lastIndexOf('/') + 1);
    return !isIgnored(relDir) && !name.startsWith('.') && !ignoredDirs.has(name);
  };

  return (relPath) => {
    const segments = relPath.replace(/\/$/, '').split('/');
    for (let i = 1; i < segments.length; i++) {
      if (!keepDir(segments.slice(0, i).join('/'))) return undefined;
    }
    if (relPath.endsWith('/')) return keepDir(segments.join('/')) ? 'directory' : undefined;
    if (isIgnored(relPath)) return undefined;
    const name = segments.at(-1) ?? '';
    if (isDiagramFile(name)) return 'diagram';
    if ((METADATA_FILES as readonly string[]).includes(name)) return 'metadata';
    return undefined;
  };
}

/**
 * Like {@link discoverProject}, returning only the diagrams.
 *
 * @throws When `rootDir` does not exist or is not a directory.
 */
export async function discoverDiagrams(
  rootDir: string,
  options: DiscoverOptions = {},
): Promise<DiagramSource[]> {
  return (await discoverProject(rootDir, options)).diagrams;
}

async function listFiles(
  rootDir: string,
  filter: (relPath: string) => FileKind,
): Promise<{ diagramFiles: string[]; metadataFiles: string[] }> {
  const diagramFiles: string[] = [];
  const metadataFiles: string[] = [];

  const walk = async (relDir: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(relDir ? join(rootDir, relDir) : rootDir, { withFileTypes: true });
    } catch (error) {
      if (relDir !== '') throw error;
      throw new Error(`Diagrams directory not found or not readable: ${rootDir}`, {
        cause: error,
      });
    }

    for (const entry of entries) {
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        // The parent was checked already: only this directory's own name matters.
        if (filter(`${relPath}/`) === 'directory') await walk(relPath);
      } else if (entry.isFile()) {
        const kind = filter(relPath);
        if (kind === 'diagram') diagramFiles.push(relPath);
        else if (kind === 'metadata') metadataFiles.push(relPath);
      }
    }
  };

  await walk('');
  return {
    diagramFiles: diagramFiles.sort(byCodeUnit),
    metadataFiles: metadataFiles.sort(byCodeUnit),
  };
}

/** Plain code-unit comparison, not localeCompare: the order must not depend on the OS locale. */
function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function withUniqueIds(diagrams: DiagramSource[]): DiagramSource[] {
  const used = new Set<string>();
  return diagrams.map((diagram) => {
    let id = diagram.id;
    for (let n = 2; used.has(id); n++) id = `${diagram.id}-${n}`;
    used.add(id);
    return id === diagram.id ? diagram : { ...diagram, id };
  });
}

/** Joins a repository-relative directory (`''`, `..`, `../..`) and a file name. */
function posixJoin(dir: string, file: string): string {
  return dir === '' ? file : posix.join(dir, file);
}

const INCLUDE_SYNTAX: Readonly<Record<string, IncludeSyntax>> = {
  '.puml': 'plantuml',
  '.plantuml': 'plantuml',
  '.pu': 'plantuml',
  '.dsl': 'structurizr',
  '.d2': 'd2',
};
const HAS_INCLUDE = /^\s*(?:!include|workspace\s+extends)\b|\.\.\.@|:\s*@/im;

/**
 * Parses a diagram file with its `!include`s written out (see {@link expandIncludes}):
 * a whole PlantUML, Structurizr or D2 file, or each PlantUML block of a Markdown file.
 */
async function parseWithIncludes(
  file: string,
  content: string,
  files: IncludeFiles,
): Promise<{
  diagrams: DiagramSource[];
  plantumlIncludes: Set<string>;
  problems: { path: string; line: number; message: string }[];
}> {
  const plantumlIncludes = new Set<string>();
  const problems: { path: string; line: number; message: string }[] = [];
  const syntax = INCLUDE_SYNTAX[extensionOf(file)];
  if (!HAS_INCLUDE.test(content)) {
    return { diagrams: parseDiagramFile(file, content), plantumlIncludes, problems };
  }

  if (syntax) {
    const expanded = await expandIncludes(file, content, syntax, files);
    problems.push(...expanded.problems);
    if (syntax === 'plantuml') for (const path of expanded.included) plantumlIncludes.add(path);
    let diagrams = parseDiagramFile(file, expanded.text);
    if (syntax === 'structurizr') diagrams = ownViews(diagrams, expanded.text, expanded.origins);
    diagrams = diagrams.map((diagram) => placed(diagram, expanded.origins, diagram.line ?? 1));
    return { diagrams, plantumlIncludes, problems };
  }

  // Markdown: each PlantUML block on its own, relative to the Markdown file.
  const diagrams: DiagramSource[] = [];
  for (const diagram of parseDiagramFile(file, content)) {
    if (diagram.format !== 'plantuml' || !HAS_INCLUDE.test(diagram.code)) {
      diagrams.push(diagram);
      continue;
    }
    const start = diagram.line ?? 1;
    const expanded = await expandIncludes(file, diagram.code, 'plantuml', files);
    problems.push(
      ...expanded.problems.map((problem) =>
        problem.path === file ? { ...problem, line: start + problem.line - 1 } : problem,
      ),
    );
    for (const path of expanded.included) plantumlIncludes.add(path);
    const origins = expanded.origins.map((origin) =>
      origin.path === undefined
        ? { line: start + origin.line - 1 }
        : { ...origin, via: start + (origin.via ?? origin.line) - 1 },
    );
    diagrams.push(placed({ ...diagram, code: expanded.text, line: 1 }, origins, 1));
  }
  return { diagrams, plantumlIncludes, problems };
}

/**
 * The views of a workspace that extends another, without those of the base: they are
 * the base file's diagrams already. All of them when the workspace adds no view.
 */
function ownViews(
  diagrams: DiagramSource[],
  text: string,
  origins: readonly LineOrigin[],
): DiagramSource[] {
  let views: ReturnType<typeof structurizrViews>;
  try {
    views = structurizrViews(text);
  } catch {
    return diagrams;
  }
  if (views.length !== diagrams.length) return diagrams;
  const own = diagrams.filter((_, i) => !origins[(views[i]?.start ?? 1) - 1]?.base);
  return own.length > 0 ? own : diagrams;
}

/**
 * A diagram parsed from an expanded text, put back in its file: `line` is its own file's
 * line, and `sources` says where the rest of its code comes from.
 */
function placed(
  diagram: DiagramSource,
  origins: readonly LineOrigin[],
  start: number,
): DiagramSource {
  const count = diagram.code.split('\n').length;
  const sources = segmentsOf(origins, start, count);
  const first = origins[start - 1];
  const line = first === undefined ? start : (first.via ?? first.line);
  return { ...diagram, line, ...(sources && { sources }) };
}

/** Every file under `dir` (relative to `rootDir`), at any depth, as paths relative to `rootDir`. */
async function filesUnder(rootDir: string, dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(join(rootDir, dir), { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await filesUnder(rootDir, path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}
