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
  applyMetadata,
  frontmatterMetadata,
  METADATA_FILES,
  type MetadataFile,
  parseMetadataFile,
  splitFrontmatter,
} from './metadata.js';
import { isDiagramFile, parseDiagramFile } from './parse.js';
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
  backstage?: SystemFields,
): Promise<DiscoveredProject> {
  const issues: ValidationIssue[] = [];
  const reporter = (path: string) => (message: string) =>
    issues.push({ severity: 'error', rule: 'metadata', path, message });

  const diagrams: DiagramSource[] = [];
  const frontmatter = new Map<string, DiagramMetadata>();
  for (const file of diagramFiles) {
    const content = await read(file);
    diagrams.push(...parseDiagramFile(file, content));
    if (file.toLowerCase().endsWith('.md')) {
      const yaml = splitFrontmatter(content.replace(/\r\n?/g, '\n')).frontmatter;
      if (yaml !== undefined) frontmatter.set(file, frontmatterMetadata(yaml, reporter(file)));
    }
  }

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
