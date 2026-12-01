/**
 * Compiles ignore patterns into one predicate over paths relative to the scanned root.
 *
 * Patterns follow a small, gitignore-like subset:
 * - `*` matches anything except `/`, `?` one character except `/`, `**` any number of
 *   path segments
 * - a pattern without `/` matches a file or directory name at any depth (`drafts`, `*.wip.puml`)
 * - a pattern with `/` matches from the root (`legacy/**`, `payments/old.puml`);
 *   a leading `/` is allowed and ignored
 * - a trailing `/` is ignored: an ignored directory skips everything inside it
 */
export function compileIgnore(patterns: readonly string[]): (relPath: string) => boolean {
  const matchers = patterns.map(compilePattern);
  return (relPath) => matchers.some((match) => match(relPath));
}

function compilePattern(raw: string): (relPath: string) => boolean {
  const pattern = raw.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  if (pattern === '') throw new Error(`Empty ignore pattern: "${raw}"`);

  const regex = new RegExp(`^${toRegExpSource(pattern)}$`);
  if (pattern.includes('/')) return (relPath) => regex.test(relPath);
  return (relPath) => regex.test(relPath.slice(relPath.lastIndexOf('/') + 1));
}

function toRegExpSource(pattern: string): string {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i] as string;
    if (char === '*' && pattern[i + 1] === '*') {
      const atSegmentStart = i === 0 || pattern[i - 1] === '/';
      if (atSegmentStart && pattern[i + 2] === '/') {
        source += '(?:.*/)?'; // `**/` → zero or more whole segments
        i += 2;
      } else {
        source += '.*';
        i += 1;
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return source;
}
