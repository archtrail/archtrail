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
}

export type IncludeSyntax = 'plantuml' | 'structurizr';

/** `!include`, `!include_once` and `!include_many` (PlantUML); `!include` (Structurizr). */
const DIRECTIVE: Readonly<Record<IncludeSyntax, RegExp>> = {
  plantuml: /^\s*!include(_once|_many)?\s+(.+?)\s*$/i,
  structurizr: /^\s*!include\s+(.+?)\s*$/i,
};

/** How deep includes may nest, so a chain that never ends is reported, not followed. */
const MAX_DEPTH = 20;

/**
 * Writes out the relative `!include`s of a PlantUML or Structurizr file in place, so the
 * diagram reads, renders (also through Kroki, which cannot read local files) and diffs as
 * one text. Includes nest. Left as written: the standard library (`<C4/C4_Container>`),
 * URLs, absolute paths, paths that climb out of the scanned root, targets built from
 * variables or `!define` macros, and PlantUML's `file!2` and `!includesub`. In a PlantUML file the included
 * file's `@startuml` and `@enduml` lines are dropped, as PlantUML does; a file is included
 * once unless `!include_many` asks again. A Structurizr `!include` of a directory writes
 * out every file in it, in path order.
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
  ): Promise<void> => {
    const own = file === path;
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    for (const [index, line] of lines.entries()) {
      const at = index + 1;
      const origin: LineOrigin = own ? { line: at } : { path: file, line: at, via: via ?? at };
      const push = (text: string) => {
        out.push(text);
        origins.push(origin);
      };
      if (!own && syntax === 'plantuml' && /^\s*@(?:start|end)\w+/i.test(line)) continue;
      const macro = syntax === 'plantuml' ? /^\s*!define\s+([A-Za-z_]\w*)/.exec(line) : null;
      if (macro?.[1]) macros.add(macro[1]);

      const directive = DIRECTIVE[syntax].exec(line);
      const raw = directive?.at(-1) ?? '';
      const candidates =
        directive && !macros.has(firstSegment(raw)) ? localTargets(file, raw, syntax) : undefined;
      if (!directive || candidates === undefined) {
        push(line);
        continue;
      }
      const report = (message: string) => {
        problems.push({ path: file, line: at, message });
        push('');
      };
      const nextVia = own ? at : via;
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
        await expand(next, nextContent, [...stack, next], nextVia);
      }
    }
  };

  await expand(path, text, [path], undefined);
  return { text: out.join('\n'), origins, included, problems };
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
