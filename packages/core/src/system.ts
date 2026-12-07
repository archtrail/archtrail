import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseAllDocuments } from 'yaml';
import { toId } from './parse.js';
import type { DiagramMetadata } from './types.js';

/**
 * The system a repository describes. The hub uses its key to link repositories: an
 * arrow in one repository to an element named like another repository's system is a
 * dependency between the two.
 */
export interface SystemInfo {
  /** Display name, e.g. `Payments`. */
  name: string;
  /** Normalized name (`toId`), the identity across repositories. */
  key: string;
  description?: string;
  owner?: string;
  domain?: string;
  tags?: string[];
  /** Names of the systems it depends on, declared rather than drawn. */
  dependsOn?: string[];
}

/** File names Backstage reads entities from, at the repository root. */
export const BACKSTAGE_FILES = ['catalog-info.yaml', 'catalog-info.yml'] as const;

/** System fields as read from one source, before they are merged. */
export type SystemFields = Partial<Omit<SystemInfo, 'key'>>;

type Report = (message: string) => void;

const SYSTEM_KEYS = ['name', 'description', 'owner', 'domain', 'tags', 'dependsOn'] as const;

/**
 * Reads the `system:` value of the root `architecture.yml`: a name, or a mapping.
 *
 * ```yaml
 * system: Payments
 * # or
 * system:
 *   name: Payments
 *   description: Takes card payments and refunds
 *   dependsOn: [Orders, Ledger]
 * ```
 *
 * Owner, domain and tags default to the file's top-level ones.
 */
export function parseSystemConfig(value: unknown, report: Report): SystemFields {
  if (typeof value === 'string') {
    if (value.trim() !== '') return { name: value.trim() };
    report('"system" must be a name or a mapping with name, description and dependsOn.');
    return {};
  }
  if (!isRecord(value)) {
    report('"system" must be a name or a mapping with name, description and dependsOn.');
    return {};
  }
  const fields: SystemFields = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'name' || key === 'description' || key === 'owner' || key === 'domain') {
      if (typeof entry === 'string' && entry.trim() !== '') fields[key] = entry.trim();
      else report(`"system.${key}" must be a non-empty string.`);
    } else if (key === 'tags' || key === 'dependsOn') {
      const list = typeof entry === 'string' ? [entry] : entry;
      if (Array.isArray(list) && list.every((item) => typeof item === 'string' && item.trim())) {
        fields[key] = [...new Set(list.map((item: string) => item.trim()))];
      } else {
        report(`"system.${key}" must be a list of non-empty strings.`);
      }
    } else {
      report(`Unknown key "system.${key}". Known keys: ${SYSTEM_KEYS.join(', ')}.`);
    }
  }
  return fields;
}

/**
 * Reads a Backstage `catalog-info.yaml`. The first `System` entity wins, else the first
 * `Component`:
 * - name: `metadata.title`, else `metadata.name`
 * - description and tags: from `metadata`
 * - owner: `spec.owner`, without the `group:` or `user:` prefix
 * - domain: `spec.domain` of a System; `spec.system` of a Component
 * - dependsOn: `spec.dependsOn`, as entity names without kind and namespace
 *
 * Other entities in the file (APIs, resources, groups) are ignored.
 */
export function parseBackstageCatalog(content: string, report: Report): SystemFields | undefined {
  let documents: unknown[];
  try {
    documents = parseAllDocuments(content).map((document) => {
      if (document.errors.length > 0) throw document.errors[0];
      return document.toJS();
    });
  } catch (error) {
    report(`Invalid YAML: ${(error as Error).message.split('\n')[0]}`);
    return undefined;
  }
  const entities = documents.filter(isRecord);
  const entity =
    entities.find((e) => e.kind === 'System') ?? entities.find((e) => e.kind === 'Component');
  if (!entity) return undefined;

  const metadata = isRecord(entity.metadata) ? entity.metadata : {};
  const spec = isRecord(entity.spec) ? entity.spec : {};
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  const names = (value: unknown) =>
    Array.isArray(value)
      ? value.flatMap((v) => (text(v) ? [entityName(text(v) as string)] : []))
      : [];

  const name = text(metadata.title) ?? text(metadata.name);
  if (name === undefined) {
    report(`The ${String(entity.kind)} entity has no metadata.name.`);
    return undefined;
  }
  const fields: SystemFields = { name };
  const description = text(metadata.description);
  if (description !== undefined) fields.description = description;
  const owner = text(spec.owner);
  if (owner !== undefined) fields.owner = entityName(owner);
  const domain = text(entity.kind === 'System' ? spec.domain : spec.system);
  if (domain !== undefined) fields.domain = entityName(domain);
  const tags = names(metadata.tags);
  if (tags.length > 0) fields.tags = [...new Set(tags)];
  const dependsOn = names(spec.dependsOn);
  if (dependsOn.length > 0) fields.dependsOn = [...new Set(dependsOn)];
  return fields;
}

/** `component:default/orders` → `orders`; `group:payments-team` → `payments-team`. */
function entityName(ref: string): string {
  const withoutKind = ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref;
  return withoutKind.slice(withoutKind.lastIndexOf('/') + 1);
}

/**
 * Reads the Backstage catalog file at the repository root `root`, when there is one.
 * @returns The fields and the file name, or `undefined`.
 */
export async function readBackstageCatalog(
  root: string,
  report: (file: string, message: string) => void,
): Promise<{ file: string; fields: SystemFields } | undefined> {
  for (const file of BACKSTAGE_FILES) {
    let content: string;
    try {
      content = await readFile(join(root, file), 'utf8');
    } catch {
      continue;
    }
    const fields = parseBackstageCatalog(content, (message) => report(file, message));
    return fields ? { file, fields } : undefined;
  }
  return undefined;
}

/**
 * Merges system fields, later sources winning field by field, and fills owner, domain
 * and tags from the root metadata when no source gives them.
 * @returns `undefined` when no source names the system.
 */
export function mergeSystem(
  sources: readonly (SystemFields | undefined)[],
  rootMetadata: DiagramMetadata = {},
): SystemInfo | undefined {
  const merged: SystemFields = Object.assign({}, ...sources.filter(Boolean));
  if (merged.name === undefined) return undefined;
  const system: SystemInfo = { name: merged.name, key: toId(merged.name) };
  if (merged.description !== undefined) system.description = merged.description;
  const owner = merged.owner ?? rootMetadata.owner;
  if (owner !== undefined) system.owner = owner;
  const domain = merged.domain ?? rootMetadata.domain;
  if (domain !== undefined) system.domain = domain;
  const tags = merged.tags ?? rootMetadata.tags;
  if (tags !== undefined) system.tags = tags;
  if (merged.dependsOn !== undefined) system.dependsOn = merged.dependsOn;
  return system;
}

/** Owner and domain a Backstage entity gives the diagrams of its repository. */
export function backstageDefaults(fields: SystemFields | undefined): DiagramMetadata {
  const defaults: DiagramMetadata = {};
  if (fields?.owner !== undefined) defaults.owner = fields.owner;
  if (fields?.domain !== undefined) defaults.domain = fields.domain;
  return defaults;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
