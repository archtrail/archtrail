import { posix } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { type ElementsConfig, parseElementsConfig } from './identity.js';
import { parseSystemConfig, type SystemFields } from './system.js';
import type { DiagramMetadata, DiagramSource } from './types.js';
import type { ValidationIssue } from './validate.js';

/** File names that hold metadata for the diagrams in their directory and below. */
export const METADATA_FILES = ['architecture.yml', 'architecture.yaml'] as const;

export const METADATA_FIELDS = ['owner', 'domain', 'tags'] as const;
export type MetadataField = (typeof METADATA_FIELDS)[number];

/** A parsed metadata file: defaults for its directory, and entries for single files. */
export interface MetadataFile {
  /** Path of the file relative to the scanned root. */
  path: string;
  /** Directory relative to the scanned root, `''` for the root itself. */
  dir: string;
  defaults: DiagramMetadata;
  /** Per-file metadata, keyed by path relative to the root. */
  files: Map<string, DiagramMetadata>;
  /** Synonyms and distinct names, for the whole project. */
  elements?: ElementsConfig;
  /** The `system:` section, read from the root file only. */
  system?: SystemFields;
}

type Report = (message: string) => void;

/**
 * Parses an `architecture.yml` file.
 *
 * ```yaml
 * owner: payments-team
 * domain: payments
 * tags: [pci]
 * diagrams:
 *   refund.puml:
 *     owner: refunds-team
 * elements:
 *   synonyms:
 *     Orders DB: [PostgreSQL]
 * system: Payments   # root file only
 * ```
 */
export function parseMetadataFile(path: string, content: string, report: Report): MetadataFile {
  const dir = posix.dirname(path) === '.' ? '' : posix.dirname(path);
  const result: MetadataFile = { path, dir, defaults: {}, files: new Map() };

  let data: unknown;
  try {
    data = parseYaml(content) ?? {};
  } catch (error) {
    report(`Invalid YAML: ${(error as Error).message.split('\n')[0]}`);
    return result;
  }
  if (!isRecord(data)) {
    report('Expected a mapping of keys to values.');
    return result;
  }

  const { diagrams, elements, system, ...defaults } = data;
  result.defaults = readMetadata(defaults, '', report);
  if (elements !== undefined) result.elements = parseElementsConfig(elements, report);
  if (system !== undefined) {
    if (dir === '') result.system = parseSystemConfig(system, report);
    else report('"system" belongs in the architecture.yml at the root of the diagrams directory.');
  }
  if (diagrams === undefined) return result;
  if (!isRecord(diagrams)) {
    report('"diagrams" must map file names to metadata.');
    return result;
  }
  for (const [file, value] of Object.entries(diagrams)) {
    if (!isRecord(value)) {
      report(`"diagrams.${file}" must be a mapping with ${METADATA_FIELDS.join(', ')}.`);
      continue;
    }
    const key = posix.normalize(posix.join(dir, file.replaceAll('\\', '/')));
    result.files.set(key, readMetadata(value, `diagrams.${file}.`, report));
  }
  return result;
}

/** Validates metadata fields; unknown keys and wrong types are reported and skipped. */
export function readMetadata(
  data: Record<string, unknown>,
  prefix: string,
  report: Report,
): DiagramMetadata {
  const metadata: DiagramMetadata = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === 'owner' || key === 'domain') {
      if (typeof value === 'string' && value.trim() !== '') metadata[key] = value.trim();
      else report(`"${prefix}${key}" must be a non-empty string.`);
    } else if (key === 'tags') {
      const tags = typeof value === 'string' ? [value] : value;
      if (Array.isArray(tags) && tags.every((tag) => typeof tag === 'string' && tag.trim())) {
        metadata.tags = [...new Set(tags.map((tag: string) => tag.trim()))];
      } else {
        report(`"${prefix}tags" must be a list of non-empty strings.`);
      }
    } else {
      const known =
        prefix === '' ? [...METADATA_FIELDS, 'diagrams', 'elements', 'system'] : METADATA_FIELDS;
      report(`Unknown key "${prefix}${key}". Known keys: ${known.join(', ')}.`);
    }
  }
  return metadata;
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

/** Splits YAML front matter (`---` … `---` at the very top) from a Markdown document. */
export function splitFrontmatter(text: string): { frontmatter: string | undefined; body: string } {
  const match = FRONTMATTER.exec(text);
  if (!match) return { frontmatter: undefined, body: text };
  // Keep the line count, so nothing downstream shifts.
  return {
    frontmatter: match[1],
    body: '\n'.repeat(match[0].split('\n').length - 1) + text.slice(match[0].length),
  };
}

/**
 * Reads metadata from Markdown front matter. Keys other than the metadata fields
 * are ignored, since front matter often carries settings for other tools.
 */
export function frontmatterMetadata(frontmatter: string, report: Report): DiagramMetadata {
  let data: unknown;
  try {
    data = parseYaml(frontmatter);
  } catch (error) {
    report(`Invalid front matter: ${(error as Error).message.split('\n')[0]}`);
    return {};
  }
  if (!isRecord(data)) return {};
  const known = Object.fromEntries(
    Object.entries(data).filter(([key]) => (METADATA_FIELDS as readonly string[]).includes(key)),
  );
  return readMetadata(known, '', report);
}

/**
 * Applies metadata to diagrams. Later sources win, field by field: `base` (from a
 * Backstage catalog file), metadata files from the root down to the diagram's directory,
 * then that file's `diagrams:` entry, then Markdown front matter.
 */
export function applyMetadata(
  diagrams: readonly DiagramSource[],
  files: readonly MetadataFile[],
  frontmatter: ReadonlyMap<string, DiagramMetadata>,
  base: DiagramMetadata = {},
): { diagrams: DiagramSource[]; issues: ValidationIssue[] } {
  const byDir = new Map(files.map((file) => [file.dir, file]));
  const issues: ValidationIssue[] = [];

  for (const file of files) {
    for (const path of file.files.keys()) {
      if (!diagrams.some((diagram) => diagram.path === path)) {
        issues.push({
          severity: 'warning',
          rule: 'metadata',
          path: file.path,
          message: `"diagrams" names ${path}, which is not a diagram file in this directory.`,
        });
      }
    }
  }

  const result = diagrams.map((diagram) => {
    const dirs = ancestors(posix.dirname(diagram.path));
    const layers = [
      base,
      ...dirs.map((dir) => byDir.get(dir)?.defaults),
      ...dirs.map((dir) => byDir.get(dir)?.files.get(diagram.path)),
      frontmatter.get(diagram.path),
    ];
    const metadata: DiagramMetadata = Object.assign({}, ...layers.filter(Boolean));
    return Object.keys(metadata).length > 0 ? { ...diagram, metadata } : diagram;
  });
  return { diagrams: result, issues };
}

/** `'a/b'` → `['', 'a', 'a/b']`; `'.'` → `['']`. */
function ancestors(dir: string): string[] {
  if (dir === '.' || dir === '') return [''];
  const parts = dir.split('/');
  return ['', ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
