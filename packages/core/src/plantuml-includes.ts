import { posix } from 'node:path';

/**
 * A place outside the project that a PlantUML diagram asks the renderer to read:
 * an `!include`, `!import` or `%load_json` target, or an `<img:…>` image.
 */
export interface FileAccess {
  /** Line in the diagram source, counting from 1. */
  line: number;
  /** The directive, e.g. `!include`, `!includeurl`, `%load_json`, `<img>`. */
  directive: string;
  /** What it reads, as written. */
  target: string;
  /** Why it is refused. */
  reason: 'url' | 'absolute' | 'outside' | 'computed';
}

export interface IncludePolicy {
  /**
   * URL or absolute path prefixes that may be read anyway, e.g.
   * `https://raw.githubusercontent.com/plantuml-stdlib/`. A target is allowed when it
   * starts with one of them.
   */
  allow?: readonly string[];
}

const DIRECTIVE =
  /^[ \t]*(!include(?:url|_many|_once|sub|def)?|!import)\b[ \t]*(.*?)[ \t]*(?:'.*)?$/i;
const LOAD_JSON = /%load_json\(\s*"([^"]*)"/gi;
const IMAGE = /<img(?::|\s+src\s*=\s*"?)([^>\s"]+)/gi;

/**
 * Finds what a PlantUML diagram would read from outside the project when it is rendered,
 * so it can be refused before a renderer sees it. Allowed without asking: the standard
 * library (`!include <C4/C4_Container>`), the official C4-PlantUML URLs (rendered from the
 * standard library, see {@link useStandardLibrary}) and relative paths that stay inside
 * the project root. Refused unless {@link IncludePolicy.allow} names them: URLs and absolute paths.
 * Always refused: paths that climb out of the root with `..`, and targets built from
 * variables or functions, which cannot be checked without running the preprocessor.
 *
 * A pull request from a fork can change any diagram, so a renderer that follows these
 * would let it read files on the CI machine or call any URL from it.
 */
export function plantUmlFileAccess(code: string, policy: IncludePolicy = {}): FileAccess[] {
  const allow = policy.allow ?? [];
  const found: FileAccess[] = [];
  const lines = code.split(/\r?\n/);
  lines.forEach((text, index) => {
    const line = index + 1;
    const check = (directive: string, raw: string, url = false) => {
      const target = unquote(raw);
      const reason = refuse(target, url, allow);
      if (reason) found.push({ line, directive, target, reason });
    };
    const directive = DIRECTIVE.exec(text);
    if (directive) {
      const name = (directive[1] as string).toLowerCase();
      // `!includesub file.puml!PART` and `!include file.puml!2` select a part of a file.
      const raw = (directive[2] as string).replace(/!\w*$/, '');
      check(name, raw, name === '!includeurl');
    }
    for (const match of text.matchAll(LOAD_JSON)) check('%load_json', match[1] as string);
    for (const match of text.matchAll(IMAGE)) check('<img>', match[1] as string);
  });
  return found;
}

/**
 * The official C4-PlantUML files, as their README tells people to include them
 * (`!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Container.puml`),
 * ship inside PlantUML as its standard library: `<C4/C4_Container>`.
 */
const C4_URL =
  /^https:\/\/raw\.githubusercontent\.com\/plantuml-stdlib\/C4-PlantUML\/[\w.-]+\/([\w-]+(?:\/[\w-]+)*)\.puml$/;

/** `<C4/C4_Container>` for an official C4-PlantUML URL, else undefined. */
export function standardLibraryTarget(target: string): string | undefined {
  const file = C4_URL.exec(target)?.[1];
  return file === undefined ? undefined : `<C4/${file}>`;
}

/**
 * Rewrites includes of the official C4-PlantUML URLs to PlantUML's bundled copy, so
 * these diagrams render without reading any URL.
 */
export function useStandardLibrary(code: string): string {
  return code.replace(
    /^([ \t]*)!include(?:url)?[ \t]+(\S+)[ \t]*$/gim,
    (line, indent: string, raw: string) => {
      const library = standardLibraryTarget(unquote(raw));
      return library ? `${indent}!include ${library}` : line;
    },
  );
}

/** A sentence about a refused access, for error messages and validation issues. */
export function describeFileAccess(access: FileAccess): string {
  const what = `${access.directive} ${access.target}`;
  switch (access.reason) {
    case 'url':
      return `${what}: reading URLs while rendering is turned off. Allow this URL with allowIncludes in the config file or --allow-include <prefix>.`;
    case 'absolute':
      return `${what}: absolute paths are turned off. Use a path relative to the project, or allow it with allowIncludes in the config file or --allow-include <prefix>.`;
    case 'outside':
      return `${what}: the path leaves the project directory.`;
    case 'computed':
      return `${what}: a target built from variables or functions cannot be checked, so it is refused. Write the path or URL out.`;
  }
}

function refuse(
  target: string,
  url: boolean,
  allow: readonly string[],
): FileAccess['reason'] | undefined {
  if (target === '') return undefined;
  // The standard library ships inside PlantUML: `<C4/C4_Container>`.
  if (/^<[^<>]+>$/.test(target)) return undefined;
  // Rendered from the standard library instead, see useStandardLibrary.
  if (standardLibraryTarget(target)) return undefined;
  if (/[$%]/.test(target)) return 'computed';
  const allowed = allow.some((prefix) => prefix !== '' && target.startsWith(prefix));
  if (url || /^[a-z][a-z\d+.-]*:\/\//i.test(target)) return allowed ? undefined : 'url';
  if (/^(?:[/\\]|[a-z]:)/i.test(target)) return allowed ? undefined : 'absolute';
  const normalized = posix.normalize(target.replaceAll('\\', '/'));
  if (normalized === '..' || normalized.startsWith('../')) return 'outside';
  return undefined;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  const quoted = /^"(.*)"$/.exec(trimmed);
  return quoted ? (quoted[1] as string) : trimmed;
}
