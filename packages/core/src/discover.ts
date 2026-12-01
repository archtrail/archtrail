import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compileIgnore } from './glob.js';
import { isDiagramFile, parseDiagramFile } from './parse.js';
import type { DiagramSource } from './types.js';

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

const DEFAULT_IGNORED_DIRS = ['node_modules', 'dist', 'build', 'coverage'] as const;

/**
 * Recursively finds and parses every diagram under `rootDir`.
 *
 * Results are sorted by path, so output is the same on every machine. Ids are made
 * unique: when two files map to the same id, later ones get a numeric suffix.
 *
 * @throws When `rootDir` does not exist or is not a directory.
 */
export async function discoverDiagrams(
  rootDir: string,
  options: DiscoverOptions = {},
): Promise<DiagramSource[]> {
  const ignored = new Set<string>(options.ignoreDirs ?? DEFAULT_IGNORED_DIRS);
  const isIgnored = compileIgnore(options.ignore ?? []);
  const files = await listDiagramFiles(rootDir, ignored, isIgnored);

  const diagrams: DiagramSource[] = [];
  for (const file of files) {
    const content = await readFile(join(rootDir, file), 'utf8');
    diagrams.push(...parseDiagramFile(file, content));
  }
  return withUniqueIds(diagrams);
}

async function listDiagramFiles(
  rootDir: string,
  ignored: ReadonlySet<string>,
  isIgnored: (relPath: string) => boolean,
): Promise<string[]> {
  const found: string[] = [];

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
        found.push(relPath);
      }
    }
  };

  await walk('');
  // Plain code-unit comparison, not localeCompare: the order must not depend on the OS locale.
  return found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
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
