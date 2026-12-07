import { readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

/** Where GitHub looks for a CODEOWNERS file, in its order, from the repository root. */
export const CODEOWNERS_FILES = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'] as const;

/** One line of a CODEOWNERS file. */
export interface CodeOwnersRule {
  pattern: string;
  /** `@user`, `@org/team` or an e-mail address; empty when the line removes owners. */
  owners: string[];
  line: number;
  matches: (repoPath: string) => boolean;
}

/** A CODEOWNERS file, read. */
export interface CodeOwners {
  /** Path of the file, relative to the repository root. */
  file: string;
  rules: CodeOwnersRule[];
}

/**
 * Parses a CODEOWNERS file the way GitHub reads it: one pattern and its owners per line,
 * `#` comments, gitignore-like patterns.
 */
export function parseCodeOwners(content: string): CodeOwnersRule[] {
  const rules: CodeOwnersRule[] = [];
  content.split(/\r?\n/).forEach((raw, index) => {
    const text = raw.replace(/(^|\s)#.*$/, '').trim();
    if (text === '') return;
    const [pattern, ...owners] = text.split(/\s+/);
    if (pattern === undefined) return;
    const matches = compilePattern(pattern);
    if (matches) rules.push({ pattern, owners, line: index + 1, matches });
  });
  return rules;
}

/** The owners of a file: those of the last rule that matches it, as on GitHub. */
export function ownersOf(rules: readonly CodeOwnersRule[], repoPath: string): string[] {
  const path = repoPath.replaceAll('\\', '/').replace(/^\.?\//, '');
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i] as CodeOwnersRule;
    if (rule.matches(path)) return rule.owners;
  }
  return [];
}

/**
 * Finds the repository `dir` belongs to (the nearest directory with a `.git` entry) and
 * reads its CODEOWNERS file.
 *
 * @returns The repository root and the file, or `undefined` when there is none.
 */
export async function readCodeOwners(
  dir: string,
): Promise<{ root: string; codeOwners: CodeOwners } | undefined> {
  const root = await findRepositoryRoot(dir);
  if (root === undefined) return undefined;
  for (const file of CODEOWNERS_FILES) {
    try {
      const content = await readFile(join(root, file), 'utf8');
      return { root, codeOwners: { file, rules: parseCodeOwners(content) } };
    } catch {
      // Not there: try the next place.
    }
  }
  return undefined;
}

/** `path` relative to `root`, with forward slashes. */
export function repoRelative(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

/** The nearest directory at or above `dir` with a `.git` entry. */
export async function findRepositoryRoot(dir: string): Promise<string | undefined> {
  let current = dir;
  for (;;) {
    try {
      await stat(join(current, '.git'));
      return current;
    } catch {
      const parent = dirname(current);
      if (parent === current) return undefined;
      current = parent;
    }
  }
}

/**
 * A CODEOWNERS pattern as a test on paths relative to the repository root. Like
 * gitignore: a leading or inner `/` anchors the pattern to the root, otherwise it matches
 * at any depth; a trailing `/` matches a directory and all inside it; `*` stays inside one
 * directory, `**` crosses them. As on GitHub, `docs/*` matches files directly in `docs`
 * only. Patterns GitHub does not support (`!`, `[ ]`) match nothing.
 */
function compilePattern(pattern: string): ((path: string) => boolean) | undefined {
  if (pattern.startsWith('!') || /[[\]]/.test(pattern)) return undefined;
  const directory = pattern.endsWith('/');
  let body = pattern.replace(/^\/+/, '').replace(/\/+$/, '');
  const anchored = pattern.startsWith('/') || body.includes('/');
  if (body === '' || body === '**') return () => true;
  const onlyChildren = body.endsWith('/*');

  let source = '';
  for (let i = 0; i < body.length; i++) {
    const char = body[i] as string;
    if (body.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 2;
    } else if (body.startsWith('/**', i) && i + 3 === body.length) {
      source += '/.*';
      i += 2;
    } else if (body.startsWith('**', i)) {
      source += '.*';
      i += 1;
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += char.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  body = source;
  const prefix = anchored ? '^' : '^(?:.*/)?';
  const suffix = directory ? '/.*$' : onlyChildren ? '$' : '(?:/.*)?$';
  const regex = new RegExp(prefix + body + suffix);
  return (path) => regex.test(path);
}
