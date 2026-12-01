import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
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
}

export interface DiscoveredProject {
  /** Every diagram, sorted by path, with metadata applied. */
  diagrams: DiagramSource[];
  /** Problems in `architecture.yml` files and Markdown front matter. */
  issues: ValidationIssue[];
  /** Synonyms and distinct names from the `elements:` sections of `architecture.yml` files. */
  identity: ElementIdentity;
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
  const ignored = new Set<string>(options.ignoreDirs ?? DEFAULT_IGNORED_DIRS);
  const isIgnored = compileIgnore(options.ignore ?? []);
  const { diagramFiles, metadataFiles } = await listFiles(rootDir, ignored, isIgnored);

  const issues: ValidationIssue[] = [];
  const reporter = (path: string) => (message: string) =>
    issues.push({ severity: 'error', rule: 'metadata', path, message });

  const diagrams: DiagramSource[] = [];
  const frontmatter = new Map<string, DiagramMetadata>();
  for (const file of diagramFiles) {
    const content = await readFile(join(rootDir, file), 'utf8');
    diagrams.push(...parseDiagramFile(file, content));
    if (file.toLowerCase().endsWith('.md')) {
      const yaml = splitFrontmatter(content.replace(/\r\n?/g, '\n')).frontmatter;
      if (yaml !== undefined) frontmatter.set(file, frontmatterMetadata(yaml, reporter(file)));
    }
  }

  const metadata: MetadataFile[] = [];
  for (const file of metadataFiles) {
    const content = await readFile(join(rootDir, file), 'utf8');
    metadata.push(parseMetadataFile(file, content, reporter(file)));
  }

  const identity = createIdentity(
    metadata.flatMap(({ path, elements }) => (elements ? [{ path, elements }] : [])),
    (path, message) => issues.push({ severity: 'error', rule: 'elements', path, message }),
  );
  const applied = applyMetadata(withUniqueIds(diagrams), metadata, frontmatter);
  return { diagrams: applied.diagrams, issues: [...issues, ...applied.issues], identity };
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
  ignored: ReadonlySet<string>,
  isIgnored: (relPath: string) => boolean,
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
      if (isIgnored(relPath)) continue;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !ignored.has(entry.name)) await walk(relPath);
      } else if (entry.isFile() && isDiagramFile(entry.name)) {
        diagramFiles.push(relPath);
      } else if (entry.isFile() && (METADATA_FILES as readonly string[]).includes(entry.name)) {
        metadataFiles.push(relPath);
      }
    }
  };

  await walk('');
  // Plain code-unit comparison, not localeCompare: the order must not depend on the OS locale.
  const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return { diagramFiles: diagramFiles.sort(byPath), metadataFiles: metadataFiles.sort(byPath) };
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
