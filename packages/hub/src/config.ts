import { parse as parseYaml } from 'yaml';

/** File names of the hub configuration, looked up in the working directory. */
export const HUB_CONFIG_FILES = ['archtrail.hub.yml', 'archtrail.hub.yaml'] as const;

/** Where one repository's manifest comes from. */
export type HubSource =
  | {
      kind: 'url';
      /** URL of a published `architecture.json`. */
      url: string;
      /** Base URL of the published site, for links: the manifest's directory. */
      site: string;
    }
  | {
      kind: 'repository';
      /** `owner/name` on GitHub. */
      repository: string;
      /** Branch, tag or commit to read. @defaultValue the default branch */
      ref?: string;
      /** Diagrams directory in the repository; else its archtrail config decides. */
      source?: string;
      /** Base URL of the repository's published site, for links, when it has one. */
      site?: string;
    };

/** `archtrail.hub.yml` after validation. */
export interface HubConfig {
  title?: string;
  sources: HubSource[];
}

/** Thrown for a configuration that cannot be used; lists every problem found. */
export class HubConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid hub configuration:\n  ${problems.join('\n  ')}`);
    this.name = 'HubConfigError';
  }
}

const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;
const TOP_KEYS = ['title', 'repositories'];
const ENTRY_KEYS = ['repository', 'url', 'ref', 'source', 'site'];

/**
 * Parses `archtrail.hub.yml`:
 *
 * ```yaml
 * title: Acme Architecture
 * repositories:
 *   - acme/payments                 # cloned; the hub builds its manifest
 *   - repository: acme/orders
 *     ref: main
 *     source: docs/architecture
 *     site: https://acme.github.io/orders/
 *   - url: https://acme.github.io/shop/architecture.json  # published manifest
 * ```
 *
 * @throws {HubConfigError} Listing every problem, so one run shows them all.
 */
export function parseHubConfig(text: string): HubConfig {
  let data: unknown;
  try {
    data = parseYaml(text) ?? {};
  } catch (error) {
    throw new HubConfigError([`Invalid YAML: ${(error as Error).message.split('\n')[0]}`]);
  }
  const problems: string[] = [];
  if (!isRecord(data))
    throw new HubConfigError(['Expected a mapping with title and repositories.']);

  for (const key of Object.keys(data)) {
    if (!TOP_KEYS.includes(key)) {
      problems.push(`Unknown key "${key}". Known keys: ${TOP_KEYS.join(', ')}.`);
    }
  }
  const config: HubConfig = { sources: [] };
  if (data.title !== undefined) {
    if (typeof data.title === 'string' && data.title.trim() !== '')
      config.title = data.title.trim();
    else problems.push('"title" must be a non-empty string.');
  }

  const entries = data.repositories;
  if (!Array.isArray(entries) || entries.length === 0) {
    problems.push('"repositories" must list at least one repository or manifest URL.');
    throw new HubConfigError(problems);
  }
  const seen = new Set<string>();
  entries.forEach((entry, i) => {
    const where = `repositories[${i}]`;
    const source = readEntry(entry, where, problems);
    if (!source) return;
    const id = source.kind === 'url' ? source.url : source.repository.toLowerCase();
    if (seen.has(id)) problems.push(`${where}: ${id} is listed twice.`);
    seen.add(id);
    config.sources.push(source);
  });

  if (problems.length > 0) throw new HubConfigError(problems);
  return config;
}

function readEntry(entry: unknown, where: string, problems: string[]): HubSource | undefined {
  if (typeof entry === 'string') entry = { repository: entry };
  if (!isRecord(entry)) {
    problems.push(`${where} must be owner/name, or a mapping with repository or url.`);
    return undefined;
  }
  let ok = true;
  const text = (key: string): string | undefined => {
    const value = entry[key];
    if (value === undefined) return undefined;
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
    problems.push(`${where}.${key} must be a non-empty string.`);
    ok = false;
    return undefined;
  };
  for (const key of Object.keys(entry)) {
    if (!ENTRY_KEYS.includes(key)) {
      problems.push(`${where}: unknown key "${key}". Known keys: ${ENTRY_KEYS.join(', ')}.`);
      ok = false;
    }
  }
  const repository = text('repository');
  const url = text('url');
  const ref = text('ref');
  const source = text('source');
  const site = text('site');
  if (site !== undefined && !isHttpUrl(site)) {
    problems.push(`${where}.site must be an http(s) URL.`);
    ok = false;
  }

  if ((repository === undefined) === (url === undefined)) {
    problems.push(`${where} needs exactly one of repository and url.`);
    return undefined;
  }
  if (url !== undefined) {
    if (!isHttpUrl(url)) {
      problems.push(`${where}.url must be an http(s) URL.`);
      return undefined;
    }
    if (ref !== undefined || source !== undefined) {
      problems.push(`${where}: ref and source apply to repositories, not to manifest URLs.`);
      return undefined;
    }
    return ok ? { kind: 'url', url, site: withSlash(site ?? new URL('.', url).href) } : undefined;
  }
  if (!REPOSITORY.test(repository as string)) {
    problems.push(`${where}.repository must be owner/name, got "${repository}".`);
    return undefined;
  }
  if (!ok) return undefined;
  return {
    kind: 'repository',
    repository: repository as string,
    ...(ref !== undefined && { ref }),
    ...(source !== undefined && { source }),
    ...(site !== undefined && { site: withSlash(site) }),
  };
}

/** A short name for a source in messages and the catalog. */
export function sourceLabel(source: HubSource): string {
  return source.kind === 'url' ? source.url : source.repository;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function withSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
