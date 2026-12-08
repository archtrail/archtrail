import { access, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { METADATA_FIELDS, type MetadataField } from '@archtrail/core';
import { parse as parseYaml } from 'yaml';

/** Config file names looked up in the working directory, in this order. */
export const CONFIG_FILES = [
  'archtrail.config.yml',
  'archtrail.config.yaml',
  'archtrail.config.json',
] as const;

/** `archtrail.config.*` after validation. Paths are absolute, resolved against the file's directory. */
export interface ArchtrailConfig {
  /** The config file this was read from. */
  file: string;
  source?: string;
  out?: string;
  title?: string;
  theme?: { color?: string };
  ignore?: string[];
  history?: boolean;
  plantuml?: { jar?: string; server?: string };
  kroki?: { server?: string };
  /** Allow rendering on a known public server, which receives the diagram source. */
  allowPublicServer?: boolean;
  /**
   * URL and absolute path prefixes PlantUML diagrams may `!include`. Everything else outside
   * the project is refused, so a pull request cannot make CI read files or call URLs.
   */
  allowIncludes?: string[];
  /** Render cache directory, or `false` to render everything on every build. */
  cache?: string | false;
  metadata?: { required?: MetadataField[] };
  /** Directory of Architecture Decision Records, or `false` to leave them out. */
  decisions?: string | false;
  /** Directory of Markdown pages, shown under the site's Docs tab. */
  pages?: string;
  /** What the site opens on: the diagrams (default) or the Docs home page. */
  home?: 'diagrams' | 'docs';
  /** Issue keys in commit messages and pull request titles, linked in diffs and reports. */
  tickets?: { url: string; projects?: string[] };
  /**
   * Code that must not change without its diagrams: with `diff --strict`, a change to a
   * file matching `code` (from the repository root) needs a change to a diagram matching
   * `diagrams` (from the diagrams directory; any diagram when absent).
   */
  strict?: StrictRule[];
  /**
   * More AI coding agents to recognize in commits, as text in the author's or a
   * co-author's `Name <email>`, such as an in-house agent's bot account.
   */
  agents?: string[];
  /** Settings of the native connectors `notify --to` sends to. */
  connectors?: {
    /** CODEOWNERS owner → Slack id: `U…` for a person, `S…` for a user group. */
    slack?: { owners?: Record<string, string> };
    /** CODEOWNERS owner → e-mail or Entra ID of the person to mention in Teams. */
    teams?: { owners?: Record<string, string> };
  };
}

export interface StrictRule {
  code: string[];
  diagrams?: string[];
}

/**
 * Reads `explicitPath`, or the first of {@link CONFIG_FILES} found in `cwd`.
 * Returns `undefined` when no path is given and no config file exists.
 *
 * @throws When the file cannot be read or parsed, or does not match the expected shape.
 */
export async function loadConfig(
  cwd: string,
  explicitPath?: string,
): Promise<ArchtrailConfig | undefined> {
  const file = explicitPath === undefined ? await findConfig(cwd) : resolve(cwd, explicitPath);
  if (file === undefined) return undefined;

  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read config file: ${file}`, { cause: error });
  }

  let data: unknown;
  try {
    data = file.endsWith('.json') ? JSON.parse(text) : parseYaml(text);
  } catch (error) {
    throw new Error(`Invalid config file ${file}: ${(error as Error).message}`, { cause: error });
  }
  return validateConfig(data ?? {}, file);
}

async function findConfig(cwd: string): Promise<string | undefined> {
  const found: string[] = [];
  for (const name of CONFIG_FILES) {
    const file = join(cwd, name);
    if (await exists(file)) found.push(file);
  }
  if (found.length > 1) {
    throw new Error(`Found more than one config file, keep only one: ${found.join(', ')}`);
  }
  return found[0];
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

/** Validates parsed config data. Unknown keys are errors, so a typo never goes unnoticed. */
export function validateConfig(data: unknown, file: string): ArchtrailConfig {
  const fail = (message: string): never => {
    throw new Error(`Invalid config file ${file}: ${message}`);
  };
  const base = dirname(file);
  const root = record(data, 'the top level', fail);
  checkKeys(
    root,
    [
      'source',
      'out',
      'title',
      'theme',
      'ignore',
      'history',
      'plantuml',
      'kroki',
      'allowPublicServer',
      'allowIncludes',
      'cache',
      'metadata',
      'decisions',
      'pages',
      'home',
      'tickets',
      'strict',
      'agents',
      'connectors',
    ],
    '',
    fail,
  );

  const config: ArchtrailConfig = { file };
  const source = string(root.source, 'source', fail);
  if (source !== undefined) config.source = resolve(base, source);
  const out = string(root.out, 'out', fail);
  if (out !== undefined) config.out = resolve(base, out);
  const title = string(root.title, 'title', fail);
  if (title !== undefined) config.title = title;

  if (root.theme !== undefined) {
    const theme = record(root.theme, '"theme"', fail);
    checkKeys(theme, ['color'], 'theme.', fail);
    const color = string(theme.color, 'theme.color', fail);
    config.theme = color === undefined ? {} : { color };
  }

  if (root.agents !== undefined) {
    if (
      !Array.isArray(root.agents) ||
      root.agents.some((item) => typeof item !== 'string' || item.trim() === '')
    ) {
      fail('"agents" must be a list of names or email addresses');
    }
    config.agents = (root.agents as string[]).map((item) => item.trim());
  }
  if (root.ignore !== undefined) {
    if (!Array.isArray(root.ignore) || root.ignore.some((item) => typeof item !== 'string')) {
      fail('"ignore" must be a list of glob patterns');
    }
    config.ignore = root.ignore as string[];
  }

  if (root.history !== undefined) {
    if (typeof root.history !== 'boolean') fail('"history" must be true or false');
    config.history = root.history as boolean;
  }

  if (root.metadata !== undefined) {
    const metadata = record(root.metadata, '"metadata"', fail);
    checkKeys(metadata, ['required'], 'metadata.', fail);
    const required = metadata.required;
    const fields: readonly string[] = METADATA_FIELDS;
    if (
      required !== undefined &&
      (!Array.isArray(required) || required.some((field) => !fields.includes(field)))
    ) {
      fail(`"metadata.required" must be a list of: ${METADATA_FIELDS.join(', ')}`);
    }
    config.metadata = required === undefined ? {} : { required: required as MetadataField[] };
  }

  if (root.plantuml !== undefined) {
    const plantuml = record(root.plantuml, '"plantuml"', fail);
    checkKeys(plantuml, ['jar', 'server'], 'plantuml.', fail);
    const jar = string(plantuml.jar, 'plantuml.jar', fail);
    const server = string(plantuml.server, 'plantuml.server', fail);
    if (jar !== undefined && server !== undefined) {
      fail('set either "plantuml.jar" or "plantuml.server", not both');
    }
    config.plantuml = {
      ...(jar !== undefined && { jar: resolve(base, jar) }),
      ...(server !== undefined && { server }),
    };
  }

  if (root.kroki !== undefined) {
    const kroki = record(root.kroki, '"kroki"', fail);
    checkKeys(kroki, ['server'], 'kroki.', fail);
    const server = string(kroki.server, 'kroki.server', fail);
    if (server !== undefined && (config.plantuml?.jar || config.plantuml?.server)) {
      fail('set either "kroki.server" or "plantuml", not both');
    }
    config.kroki = server === undefined ? {} : { server };
  }

  if (root.allowPublicServer !== undefined) {
    if (typeof root.allowPublicServer !== 'boolean') {
      fail('"allowPublicServer" must be true or false');
    }
    config.allowPublicServer = root.allowPublicServer as boolean;
  }

  if (root.allowIncludes !== undefined) {
    if (
      !Array.isArray(root.allowIncludes) ||
      root.allowIncludes.some((item) => typeof item !== 'string' || item.trim() === '')
    ) {
      fail('"allowIncludes" must be a list of URL or path prefixes');
    }
    config.allowIncludes = root.allowIncludes as string[];
  }

  if (root.cache !== undefined) {
    if (root.cache === false) config.cache = false;
    else if (typeof root.cache === 'string' && root.cache.trim() !== '') {
      config.cache = resolve(base, root.cache);
    } else fail('"cache" must be a directory or false');
  }

  if (root.tickets !== undefined) {
    const tickets = record(root.tickets, '"tickets"', fail);
    checkKeys(tickets, ['url', 'projects'], 'tickets.', fail);
    const url = string(tickets.url, 'tickets.url', fail);
    if (url === undefined || !/^https?:\/\/[^\s]+$/.test(url) || !/\{(key|number)\}/.test(url)) {
      fail(
        '"tickets.url" must be an http(s) URL with {key}, e.g. https://acme.atlassian.net/browse/{key}',
      );
    }
    const projects = tickets.projects;
    if (
      projects !== undefined &&
      (!Array.isArray(projects) ||
        projects.some((p) => typeof p !== 'string' || !/^[A-Za-z][A-Za-z\d_]{1,19}$/.test(p)))
    ) {
      fail('"tickets.projects" must be a list of project keys, e.g. [PAY, OPS]');
    }
    config.tickets = {
      url: url as string,
      ...(projects !== undefined && {
        projects: (projects as string[]).map((p) => p.toUpperCase()),
      }),
    };
  }

  if (root.strict !== undefined) {
    if (!Array.isArray(root.strict)) fail('"strict" must be a list of { code, diagrams } rules');
    config.strict = (root.strict as unknown[]).map((item, i) => {
      const rule = record(item, `"strict[${i}]"`, fail);
      checkKeys(rule, ['code', 'diagrams'], `strict[${i}].`, fail);
      const patterns = (value: unknown, key: string) => {
        const list = typeof value === 'string' ? [value] : value;
        if (
          !Array.isArray(list) ||
          list.length === 0 ||
          list.some((p) => typeof p !== 'string' || p.trim() === '')
        ) {
          fail(`"strict[${i}].${key}" must be a glob pattern or a list of them`);
        }
        return list as string[];
      };
      return {
        code: patterns(rule.code, 'code'),
        ...(rule.diagrams !== undefined && { diagrams: patterns(rule.diagrams, 'diagrams') }),
      };
    });
  }

  if (root.decisions !== undefined) {
    if (root.decisions === false) config.decisions = false;
    else if (typeof root.decisions === 'string' && root.decisions.trim() !== '') {
      config.decisions = resolve(base, root.decisions);
    } else fail('"decisions" must be a directory or false');
  }

  if (root.connectors !== undefined) {
    const connectors = record(root.connectors, '"connectors"', fail);
    checkKeys(connectors, ['slack', 'teams'], 'connectors.', fail);
    config.connectors = {};
    for (const name of ['slack', 'teams'] as const) {
      if (connectors[name] === undefined) continue;
      const settings = record(connectors[name], `"connectors.${name}"`, fail);
      checkKeys(settings, ['owners'], `connectors.${name}.`, fail);
      if (settings.owners === undefined) {
        config.connectors[name] = {};
        continue;
      }
      const owners = record(settings.owners, `"connectors.${name}.owners"`, fail);
      for (const [owner, id] of Object.entries(owners)) {
        if (typeof id !== 'string' || id.trim() === '') {
          fail(`"connectors.${name}.owners.${owner}" must be a non-empty string`);
        }
        if (name === 'slack' && !/^[USW][A-Z0-9]{2,}$/.test(id as string)) {
          fail(
            `"connectors.slack.owners.${owner}" must be a Slack member id (U…) or user group id (S…)`,
          );
        }
      }
      config.connectors[name] = { owners: owners as Record<string, string> };
    }
  }

  const pages = string(root.pages, 'pages', fail);
  if (pages !== undefined) config.pages = resolve(base, pages);
  if (root.home !== undefined) {
    if (root.home === 'diagrams' || root.home === 'docs') config.home = root.home;
    else fail('"home" must be diagrams or docs');
  }

  return config;
}

type Fail = (message: string) => never;

function record(value: unknown, what: string, fail: Fail): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${what} must be a mapping of keys to values`);
  }
  return value as Record<string, unknown>;
}

function checkKeys(
  value: Record<string, unknown>,
  known: readonly string[],
  prefix: string,
  fail: Fail,
): void {
  for (const key of Object.keys(value)) {
    if (!known.includes(key)) {
      fail(`unknown key "${prefix}${key}". Known keys: ${known.map((k) => prefix + k).join(', ')}`);
    }
  }
}

function string(value: unknown, key: string, fail: Fail): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') fail(`"${key}" must be a non-empty string`);
  return value as string;
}
