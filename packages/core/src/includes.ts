import { posix } from 'node:path';
import type { DiagramSource, SourceSegment } from './types.js';

/** How discovery reads the files a diagram includes. Paths are relative to the scanned root. */
export interface IncludeFiles {
  /** The file's text, or `undefined` when there is no such file. */
  read(path: string): Promise<string | undefined>;
  /** Every file under a directory, at any depth; empty when there is no such directory. */
  list(dir: string): Promise<string[]>;
}

/** An `!include` archtrail could not follow. */
export interface IncludeProblem {
  /** File the `!include` is in. */
  path: string;
  line: number;
  message: string;
}

/** A file with its includes written out in place. */
export interface ExpandedFile {
  text: string;
  /** Where each line of `text` comes from, counting from 1; `path` absent for the file itself. */
  origins: LineOrigin[];
  /** Files written out, by path. */
  included: Set<string>;
  problems: IncludeProblem[];
}

export interface LineOrigin {
  /** Included file the line is in; absent for the file being expanded. */
  path?: string;
  line: number;
  /** For a line of an included file: the line of the file's own `!include` that pulls it in. */
  via?: number;
  /** The line comes from the workspace this one extends (`workspace extends`). */
  base?: true;
}

export type IncludeSyntax = 'plantuml' | 'structurizr' | 'd2';

/**
 * `!include`, `!include_once` and `!include_many` (PlantUML); `!include` (Structurizr);
 * `...@file` (D2, a spread import).
 */
const DIRECTIVE: Readonly<Record<IncludeSyntax, RegExp>> = {
  plantuml: /^\s*!include(_once|_many)?\s+(.+?)\s*$/i,
  structurizr: /^\s*!include\s+(.+?)\s*$/i,
  d2: /^\s*\.\.\.@(\S+?)\s*;?\s*$/,
};
/** `workspace extends base.dsl {` */
const EXTENDS = /^\s*workspace\s+extends\s+(.+?)\s*\{\s*$/i;
/** D2 `x: @file`: the file is the board of `x`. */
const D2_BOARD_IMPORT = /^(\s*)([^:]+?)\s*:\s*@(\S+?)\s*;?\s*$/;

/** How deep includes may nest, so a chain that never ends is reported, not followed. */
const MAX_DEPTH = 20;

/**
 * Writes out the relative `!include`s of a PlantUML or Structurizr file, and the imports
 * of a D2 file, in place, so the diagram reads, renders (also through Kroki, which cannot
 * read local files) and diffs as one text. Includes nest. Left as written: the standard library (`<C4/C4_Container>`),
 * URLs, absolute paths, paths that climb out of the scanned root, targets built from
 * variables or `!define` macros, and PlantUML's `file!2` and `!includesub`. In a PlantUML file the included
 * file's `@startuml` and `@enduml` lines are dropped, as PlantUML does; a file is included
 * once unless `!include_many` asks again. A Structurizr `!include` of a directory writes
 * out every file in it, in path order. `workspace extends base.dsl {` writes out the base
 * workspace without its closing brace, so what follows adds to it. In D2, `...@file` writes
 * out `file.d2`, and `x: @file` writes it out as the block of `x`; a partial import
 * (`@file.x`) is left as written.
 *
 * A target that does not exist, or that includes itself, is reported and its line left
 * blank.
 */
export async function expandIncludes(
  path: string,
  text: string,
  syntax: IncludeSyntax,
  files: IncludeFiles,
): Promise<ExpandedFile> {
  const included = new Set<string>();
  const problems: IncludeProblem[] = [];
  const out: string[] = [];
  const origins: LineOrigin[] = [];
  // `!define ICONS https://…` then `!include ICONS/x.puml`: a macro, not a directory.
  const macros = new Set<string>();

  const expand = async (
    file: string,
    content: string,
    stack: readonly string[],
    via: number | undefined,
    base = false,
  ): Promise<void> => {
    const own = file === path;
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    for (const [index, line] of lines.entries()) {
      const at = index + 1;
      const origin: LineOrigin = own
        ? { line: at }
        : { path: file, line: at, via: via ?? at, ...(base && { base: true as const }) };
      const push = (text: string) => {
        out.push(text);
        origins.push(origin);
      };
      if (!own && syntax === 'plantuml' && /^\s*@(?:start|end)\w+/i.test(line)) continue;
      const macro = syntax === 'plantuml' ? /^\s*!define\s+([A-Za-z_]\w*)/.exec(line) : null;
      if (macro?.[1]) macros.add(macro[1]);

      const nextVia = own ? at : via;
      const report = (message: string) => {
        problems.push({ path: file, line: at, message });
        push('');
      };

      const extend = syntax === 'structurizr' ? EXTENDS.exec(line) : null;
      if (extend?.[1]) {
        const candidates = localTargets(file, extend[1], syntax);
        const loop = candidates?.find((c) => stack.includes(c) || c === path);
        const found = candidates && !loop ? await readFirst(files, candidates) : undefined;
        // Without its base (a URL, a file that is not there) the workspace cannot be read:
        // the line stays, and reading it says so once, instead of every missing element.
        if (!candidates || (!loop && !found)) {
          push(line);
        } else if (loop) {
          problems.push({
            path: file,
            line: at,
            message: `workspace extends "${loop}" extends itself, through ${[...stack, loop].join(' → ')}.`,
          });
          push('workspace {');
        } else if (found) {
          included.add(found.path);
          const start = out.length;
          await expand(found.path, found.content, [...stack, found.path], nextVia, true);
          // The base's closing brace: the rest of this file adds to the base workspace.
          for (let i = out.length - 1; i >= start; i--) {
            if (out[i]?.trim() === '}') {
              out.splice(i, 1);
              origins.splice(i, 1);
              break;
            }
          }
        }
        continue;
      }

      const board =
        syntax === 'd2' && !line.trim().startsWith('...') ? D2_BOARD_IMPORT.exec(line) : null;
      if (board?.[2] && board[3]) {
        const found = await d2Import(file, board[3], files);
        if (found === undefined) {
          push(line);
        } else if (found === 'missing') {
          report(`@${board[3]}: no such file.`);
        } else if (stack.includes(found.path) || found.path === path) {
          report(`@${board[3]} imports itself, through ${[...stack, found.path].join(' → ')}.`);
        } else {
          included.add(found.path);
          push(`${board[1]}${board[2]}: {`);
          await expand(found.path, found.content, [...stack, found.path], nextVia, base);
          push(`${board[1]}}`);
        }
        continue;
      }

      const directive = DIRECTIVE[syntax].exec(line);
      const raw = directive?.at(-1) ?? '';
      if (syntax === 'd2' && directive) {
        const found = await d2Import(file, raw, files);
        if (found === undefined) {
          push(line);
        } else if (found === 'missing') {
          report(`...@${raw}: no such file.`);
        } else if (stack.includes(found.path) || found.path === path) {
          report(`...@${raw} imports itself, through ${[...stack, found.path].join(' → ')}.`);
        } else {
          included.add(found.path);
          await expand(found.path, found.content, [...stack, found.path], nextVia, base);
        }
        continue;
      }
      const candidates =
        directive && !macros.has(firstSegment(raw)) ? localTargets(file, raw, syntax) : undefined;
      if (!directive || candidates === undefined) {
        push(line);
        continue;
      }
      if (stack.length >= MAX_DEPTH) {
        report(`Includes nest more than ${MAX_DEPTH} deep at "${candidates[0]}".`);
        continue;
      }

      let target = candidates[0] as string;
      let content: string | undefined;
      for (const candidate of candidates) {
        content = await files.read(candidate);
        if (content !== undefined) {
          target = candidate;
          break;
        }
      }
      const targets =
        content !== undefined
          ? [target]
          : syntax === 'structurizr'
            ? (await files.list(target)).sort()
            : [];
      if (targets.length === 0) {
        report(
          `!include "${target}": no such file${syntax === 'structurizr' ? ' or directory' : ''}.`,
        );
        continue;
      }
      const many = syntax === 'structurizr' || directive[1]?.toLowerCase() === '_many';
      for (const next of targets) {
        if (stack.includes(next) || next === path) {
          report(`!include "${next}" includes itself, through ${[...stack, next].join(' → ')}.`);
          continue;
        }
        if (!many && included.has(next)) continue;
        const nextContent =
          next === target && content !== undefined ? content : await files.read(next);
        if (nextContent === undefined) continue;
        included.add(next);
        await expand(next, nextContent, [...stack, next], nextVia, base);
      }
    }
  };

  await expand(path, text, [path], undefined);
  return { text: out.join('\n'), origins, included, problems };
}

/** The first of `candidates` that exists, with its text. */
async function readFirst(
  files: IncludeFiles,
  candidates: readonly string[],
): Promise<{ path: string; content: string } | undefined> {
  for (const candidate of candidates) {
    const content = await files.read(candidate);
    if (content !== undefined) return { path: candidate, content };
  }
  return undefined;
}

/**
 * The file a D2 import reads: `@x` and `@x.d2` read `x.d2` next to `file`. `undefined`
 * when archtrail leaves the import as written (a URL, a path out of the root, a partial
 * import such as `@x.shape` whose file does not exist); `'missing'` when there is no file.
 */
async function d2Import(
  file: string,
  raw: string,
  files: IncludeFiles,
): Promise<{ path: string; content: string } | 'missing' | undefined> {
  const target = raw.replace(/^["']|["']$/g, '');
  const named = target.toLowerCase().endsWith('.d2') ? target : `${target}.d2`;
  const candidates = localTargets(file, named, 'd2');
  if (!candidates) return undefined;
  const found = await readFirst(files, candidates);
  if (found) return found;
  // `@x.y` may be object `y` of file `x`: not followed.
  const name = target.slice(target.lastIndexOf('/') + 1);
  return name.includes('.') && !target.toLowerCase().endsWith('.d2') ? undefined : 'missing';
}

/** `ICONS` in `ICONS/x.puml` and `"ICONS/x.puml"`. */
function firstSegment(raw: string): string {
  return raw.trim().replace(/^"/, '').split(/[\\/]/)[0] ?? '';
}

/**
 * The paths, relative to the scanned root, that `!include <raw>` in `file` may read, in
 * order, or `undefined` when archtrail leaves the include as written. A path is relative
 * to the including file; for PlantUML, which archtrail used to render from the scanned
 * root, also to the root.
 */
function localTargets(file: string, raw: string, syntax: IncludeSyntax): string[] | undefined {
  let target = raw.trim();
  if (syntax === 'plantuml') {
    // A trailing comment, then the quotes.
    target = target.replace(/\s+'.*$/, '');
  }
  target = target.replace(/^"(.*)"$/, '$1').trim();
  if (
    target === '' ||
    target.startsWith('<') ||
    /^[a-z][a-z\d+.-]*:\/\//i.test(target) ||
    target.startsWith('/') ||
    /^[a-z]:[\\/]/i.test(target) ||
    /[$%]/.test(target) ||
    (syntax === 'plantuml' && target.includes('!'))
  ) {
    return undefined;
  }
  const relative = target.replaceAll('\\', '/');
  const bases = syntax === 'plantuml' ? [posix.dirname(file), '.'] : [posix.dirname(file)];
  const candidates = [
    ...new Set(
      bases
        .map((base) => posix.normalize(posix.join(base, relative)).replace(/\/$/, ''))
        .filter((resolved) => resolved !== '..' && !resolved.startsWith('../')),
    ),
  ];
  return candidates.length === 0 ? undefined : candidates;
}

/**
 * The segments of a diagram's code, from the origins of the expanded file: `code` is
 * `count` lines starting at line `start` of the expanded text. Returns `undefined` when
 * every line is the file's own, so diagrams without includes stay as they were.
 */
export function segmentsOf(
  origins: readonly LineOrigin[],
  start: number,
  count: number,
): SourceSegment[] | undefined {
  const lines = origins.slice(start - 1, start - 1 + count);
  if (lines.every((origin) => origin.path === undefined)) return undefined;
  const segments: SourceSegment[] = [];
  lines.forEach((origin, index) => {
    const last = segments.at(-1);
    if (
      last &&
      last.path === origin.path &&
      last.via === origin.via &&
      last.fileLine + last.count === origin.line
    ) {
      last.count += 1;
      return;
    }
    segments.push({
      line: index + 1,
      count: 1,
      fileLine: origin.line,
      ...(origin.path !== undefined && { path: origin.path, via: origin.via ?? origin.line }),
    });
  });
  return segments;
}

/**
 * Where a line of a diagram's code is in the files: its own file, or a file it includes.
 * `line` counts from 1 in the code.
 */
export function sourceOf(
  diagram: Pick<DiagramSource, 'path' | 'line' | 'sources'>,
  line: number,
): { path: string; line: number; via?: number } {
  const segment = diagram.sources?.find((s) => line >= s.line && line < s.line + s.count);
  if (!segment) return { path: diagram.path, line: (diagram.line ?? 1) + line - 1 };
  const fileLine = segment.fileLine + line - segment.line;
  return segment.path === undefined
    ? { path: diagram.path, line: fileLine }
    : { path: segment.path, line: fileLine, via: segment.via ?? fileLine };
}
