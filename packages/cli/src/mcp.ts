import { readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  buildProjectModel,
  createManifest,
  type DiscoveredProject,
  discoverProject,
  type ManifestDiagram,
  readDecisions,
  readRepositoryInfo,
  toId,
  type ValidationIssue,
  validateDiagrams,
} from '@archtrail/core';
import {
  buildHubIndex,
  diagramLink,
  type EdgeEvidence,
  type HubEdge,
  type HubIndex,
  type HubInput,
  type HubSystem,
  neighbours,
  readManifest,
  type SearchKind,
  searchHub,
  searchRecords,
} from '@archtrail/hub';
import type { ArchtrailConfig } from './config.js';
import { type CliIo, UsageError } from './io.js';
import { type McpTool, serve, ToolError } from './mcp-protocol.js';
import { findDecisionsDir, loadSource, parseCommandArgs } from './options.js';

export const MCP_HELP = `Usage: archtrail mcp [dir] [options]

Runs a Model Context Protocol server on stdin and stdout, so AI coding agents can ask
about the architecture: which systems exist, who owns them, what depends on what, which
diagrams draw an element, which decisions shaped it, and whether edited diagrams still
parse and link up.

On one repository (the default), it reads the diagrams in <dir> (default: the source
of archtrail.config.yml, else docs/architecture) again on every question, so it sees
the agent's edits. With --hub, it answers for a whole organization from a built hub.

Options:
      --hub <dir|url>    A hub built with \`archtrail hub build\`: its output directory (or
                         its hub.json) or the URL it is published at
  -c, --config <file>    Config file (default: archtrail.config.yml, .yaml or .json)
  -h, --help             Show this help

Add it to an agent, for example in .mcp.json:
  { "mcpServers": { "archtrail": { "command": "archtrail", "args": ["mcp"] } } }

Tools: search, list_systems, get_system, get_element, list_decisions, and on one
repository check_diagrams.`;

const MCP_OPTIONS = {
  hub: { type: 'string' },
  config: { type: 'string', short: 'c' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** What the tools read: an index of one or many systems, and how to reach their files. */
interface Snapshot {
  mode: 'repository' | 'hub';
  index: HubIndex;
  /** One repository: its project, for check_diagrams. */
  project?: {
    discovered: DiscoveredProject;
    sourceDir: string;
    config: ArchtrailConfig | undefined;
  };
}

export interface McpStreams {
  input: AsyncIterable<string | Buffer>;
  write: (line: string) => void;
}

export async function mcpCommand(
  args: string[],
  io: CliIo,
  version: string,
  streams: McpStreams = {
    input: process.stdin,
    write: (line) => process.stdout.write(`${line}\n`),
  },
): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, MCP_OPTIONS);
  if (values.help) {
    io.stdout(MCP_HELP);
    return 0;
  }
  if (values.hub !== undefined && positionals.length > 0) {
    throw new UsageError('Pass a diagrams directory or --hub, not both.');
  }

  let load: () => Promise<Snapshot>;
  if (values.hub !== undefined) {
    const hub = await loadHub(values.hub, io);
    io.stderr(`archtrail mcp: ${hub.index.systems.length} systems from ${values.hub}`);
    load = async () => hub;
  } else {
    // Stdout belongs to the protocol: everything else goes to stderr.
    const quiet: CliIo = { ...io, stdout: io.stderr, stderr: () => {} };
    const first = await loadRepository(values, positionals, quiet, version);
    io.stderr(
      `archtrail mcp: ${first.project?.discovered.diagrams.length ?? 0} diagrams in ${first.project?.sourceDir}`,
    );
    load = () => loadRepository(values, positionals, quiet, version);
  }

  const tools = mcpTools(load);
  await serve(streams.input, streams.write, tools, {
    name: 'archtrail',
    version,
    instructions:
      'archtrail knows the architecture from the diagrams kept in the repository (or in every repository of a hub): systems, their owners and domains, elements (services, databases, queues, people), the relations between them, and the decisions (ADRs) behind them. Ask it before changing how services connect, and after editing diagrams, run check_diagrams. When a change adds, removes or rewires a service, a database or a dependency, update the diagrams that draw it (get_element lists them with file and line) in the same change.',
  });
  return 0;
}

async function loadRepository(
  values: { config?: string | undefined },
  positionals: string[],
  io: CliIo,
  version: string,
): Promise<Snapshot> {
  const { config, sourceDir } = await loadSource(values, positionals, io);
  const discovered = await discoverProject(sourceDir, {
    ...(config?.ignore && { ignore: config.ignore }),
  });
  const decisionsDir = await findDecisionsDir({}, config, io);
  const decisions = decisionsDir
    ? (await readDecisions(decisionsDir, { sourceDir, diagrams: discovered.diagrams })).decisions
    : undefined;
  const manifest = createManifest({
    diagrams: discovered.diagrams,
    title: config?.title ?? 'Architecture',
    generatorVersion: version,
    repository: await readRepositoryInfo(sourceDir),
    ...(discovered.system && { system: discovered.system }),
    model: buildProjectModel(discovered.diagrams, discovered.identity),
    ...(decisions && { decisions }),
  });
  if (decisionsDir && manifest.decisions) {
    // Paths an agent can open: relative to the working directory.
    const base = relative(io.cwd, decisionsDir).replaceAll('\\', '/');
    for (const decision of manifest.decisions) {
      decision.path = base ? `${base}/${decision.path}` : decision.path;
    }
  }
  return {
    mode: 'repository',
    index: buildHubIndex([{ source: '.', manifest }], { title: manifest.title }),
    project: { discovered, sourceDir, config },
  };
}

/** Reads a built hub: `hub.json` and the manifests it lists, from a directory or a URL. */
async function loadHub(given: string, io: CliIo): Promise<Snapshot> {
  // The hub.json file itself names its hub as well as its directory does.
  const where = given.replace(/(^|[\\/])hub\.json$/, '$1') || '.';
  const isUrl = /^https?:\/\//.test(where);
  const base = isUrl ? (where.endsWith('/') ? where : `${where}/`) : resolve(io.cwd, where);
  const read = async (path: string): Promise<unknown> => {
    if (!isUrl) return JSON.parse(await readFile(resolve(base, path), 'utf8'));
    const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${new URL(path, base)} answered HTTP ${response.status}`);
    return response.json();
  };
  let hub: { title?: unknown; systems?: unknown; issues?: unknown };
  try {
    hub = (await read('hub.json')) as typeof hub;
  } catch (error) {
    throw new UsageError(
      `Not a built hub: cannot read hub.json in ${where} (${(error as Error).message})`,
    );
  }
  const systems = Array.isArray(hub.systems) ? hub.systems : [];
  const inputs: HubInput[] = [];
  for (const system of systems as { source?: unknown; site?: unknown; manifest?: unknown }[]) {
    if (typeof system.source !== 'string' || typeof system.manifest !== 'string') continue;
    if (!/^m\/[\w.-]+\.json$/.test(system.manifest)) continue;
    inputs.push({
      source: system.source,
      manifest: readManifest(await read(system.manifest)),
      ...(typeof system.site === 'string' && { site: system.site }),
    });
  }
  return {
    mode: 'hub',
    index: buildHubIndex(inputs, {
      ...(typeof hub.title === 'string' && { title: hub.title }),
      ...(Array.isArray(hub.issues) && { issues: hub.issues }),
    }),
  };
}

/** The tools, reading a fresh snapshot for every call. */
export function mcpTools(load: () => Promise<Snapshot>): McpTool[] {
  const text = (
    args: Record<string, unknown>,
    key: string,
    required = true,
  ): string | undefined => {
    const value = args[key];
    if (value === undefined && !required) return undefined;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new ToolError(`"${key}" must be a non-empty string.`);
    }
    return value.trim();
  };

  return [
    {
      name: 'search',
      title: 'Search the architecture',
      description:
        'Finds systems, elements (services, databases, queues, people), diagrams and decisions whose names or details contain every word of the query. Start here when you do not know the exact name.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Words to look for, e.g. "orders db" or a team name',
          },
          kind: { type: 'string', enum: ['system', 'element', 'diagram', 'decision'] },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        },
        required: ['query'],
      },
      run: async (args) => {
        const snapshot = await load();
        const kind = text(args, 'kind', false) as SearchKind | undefined;
        if (kind !== undefined && !['system', 'element', 'diagram', 'decision'].includes(kind)) {
          throw new ToolError('"kind" must be one of system, element, diagram, decision.');
        }
        const limit = typeof args.limit === 'number' ? Math.min(100, Math.max(1, args.limit)) : 20;
        const results = searchHub(searchRecords(snapshot.index), text(args, 'query') as string, {
          limit,
          ...(kind && { kind }),
        });
        return {
          results: results.map((r) => ({
            kind: r.kind,
            name: r.title,
            ...(snapshot.mode === 'hub' && { system: systemName(snapshot.index, r.system) }),
            ...(r.detail && { detail: r.detail }),
            ...(r.kind === 'diagram' && fileOf(snapshot, r.system, r.id)),
          })),
        };
      },
    },
    {
      name: 'list_systems',
      title: 'List systems',
      description:
        'Lists the systems with their owner, domain, number of diagrams, and the systems each depends on and is used by.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => {
        const { index } = await load();
        return {
          title: index.title,
          systems: index.systems.map((system) => {
            const { dependsOn, usedBy } = neighbours(index, system.key);
            return {
              name: system.name,
              key: system.key,
              ...(system.description && { description: system.description }),
              ...(system.owner && { owner: system.owner }),
              ...(system.domain && { domain: system.domain }),
              source: system.source,
              diagrams: system.counts.diagrams,
              dependsOn: dependsOn.map((e) => systemName(index, e.to)),
              usedBy: usedBy.map((e) => systemName(index, e.from)),
            };
          }),
          ...(index.issues.length > 0 && { problems: index.issues }),
        };
      },
    },
    {
      name: 'get_system',
      title: 'Describe a system',
      description:
        'Everything about one system: owner, domain, repository, what it depends on and what depends on it (with the diagram and line that show each dependency), its diagrams and its decisions.',
      inputSchema: {
        type: 'object',
        properties: { system: { type: 'string', description: 'Name or key of the system' } },
        required: ['system'],
      },
      run: async (args) => {
        const snapshot = await load();
        const { index } = snapshot;
        const system = findSystem(index, text(args, 'system') as string);
        const { dependsOn, usedBy } = neighbours(index, system.key);
        const decisions = system.manifest.decisions ?? [];
        return {
          name: system.name,
          key: system.key,
          ...(system.description && { description: system.description }),
          owners: system.owner ? [system.owner] : system.owners,
          ...(system.domain && { domain: system.domain }),
          ...(system.tags && { tags: system.tags }),
          source: system.source,
          ...(system.repository?.url && { repository: system.repository.url }),
          dependsOn: dependsOn.map((edge) => edgeData(snapshot, edge, edge.to)),
          usedBy: usedBy.map((edge) => edgeData(snapshot, edge, edge.from)),
          ...(system.unresolved.length > 0 && { dependsOnOutsideHub: system.unresolved }),
          diagrams: system.manifest.diagrams.map((d) => ({
            title: d.title,
            ...fileOf(snapshot, system.key, d.id),
            ...(d.owner && { owner: d.owner }),
          })),
          decisions: decisions.map((d) => ({
            ...(d.number !== undefined && { number: d.number }),
            title: d.title,
            ...(d.status && { status: d.status }),
            ...(snapshot.mode === 'repository' && { file: d.path }),
          })),
        };
      },
    },
    {
      name: 'get_element',
      title: 'Describe an element',
      description:
        'Where an element (a service, database, queue, person) is drawn: every diagram with its file and line, the relations to and from it, its owners and the decisions that name it. Use it to find the diagrams to update when the element changes.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Name of the element, as any diagram writes it' },
          system: { type: 'string', description: 'Only in this system (hub)' },
        },
        required: ['name'],
      },
      run: async (args) => {
        const snapshot = await load();
        const { index } = snapshot;
        const name = text(args, 'name') as string;
        const only = text(args, 'system', false);
        const systems = only === undefined ? index.systems : [findSystem(index, only)];
        const key = toId(name);
        const found = systems.flatMap((system) => {
          const element = system.manifest.elements?.find(
            (e) => e.key === key || e.names?.some((n) => toId(n) === key),
          );
          return element ? [{ system, element }] : [];
        });
        if (found.length === 0) {
          const similar = searchHub(searchRecords(index), name, { kind: 'element', limit: 5 });
          throw new ToolError(
            `No element named "${name}".${similar.length > 0 ? ` Similar: ${similar.map((r) => r.title).join(', ')}.` : ' Try search.'}`,
          );
        }
        return {
          matches: found.map(({ system, element }) => {
            const manifest = system.manifest;
            const labels = new Map((manifest.elements ?? []).map((e) => [e.key, e.label]));
            const byId = new Map(manifest.diagrams.map((d) => [d.id, d]));
            const relation = (
              other: string,
              d: { id: string; line: number; label?: string; technology?: string },
            ) => ({
              element: labels.get(other) ?? other,
              ...(d.label && { label: d.label }),
              ...(d.technology && { technology: d.technology }),
              ...fileOf(snapshot, system.key, d.id, d.line),
            });
            const owners = new Set<string>();
            for (const { id } of element.diagrams) {
              const owner = byId.get(id)?.owner;
              if (owner) owners.add(owner);
            }
            return {
              name: element.label,
              ...(snapshot.mode === 'hub' && { system: system.name }),
              kind: element.kind,
              ...(element.technology && { technology: element.technology }),
              ...(element.description && { description: element.description }),
              ...(element.names && { alsoWrittenAs: element.names }),
              owners: [...owners],
              drawnIn: element.diagrams.map((d) => ({
                diagram: byId.get(d.id)?.title ?? d.id,
                ...fileOf(snapshot, system.key, d.id, d.line),
              })),
              uses: (manifest.relations ?? [])
                .filter((r) => r.from === element.key)
                .flatMap((r) => r.diagrams.map((d) => relation(r.to, d))),
              usedBy: (manifest.relations ?? [])
                .filter((r) => r.to === element.key && r.from !== element.key)
                .flatMap((r) => r.diagrams.map((d) => relation(r.from, d))),
              decisions: (manifest.decisions ?? [])
                .filter((d) => d.elements?.includes(element.key))
                .map((d) => ({ title: d.title, ...(d.status && { status: d.status }) })),
            };
          }),
        };
      },
    },
    {
      name: 'list_decisions',
      title: 'List decisions',
      description:
        'Architecture Decision Records, with status and date, optionally only those of one system or those that name an element.',
      inputSchema: {
        type: 'object',
        properties: {
          system: { type: 'string' },
          element: { type: 'string', description: 'Only decisions that name this element' },
        },
      },
      run: async (args) => {
        const snapshot = await load();
        const only = text(args, 'system', false);
        const element = text(args, 'element', false);
        const key = element === undefined ? undefined : toId(element);
        const systems =
          only === undefined ? snapshot.index.systems : [findSystem(snapshot.index, only)];
        return {
          decisions: systems.flatMap((system) =>
            (system.manifest.decisions ?? [])
              .filter((d) => key === undefined || d.elements?.includes(key))
              .map((d) => ({
                ...(d.number !== undefined && { number: d.number }),
                title: d.title,
                ...(d.status && { status: d.status }),
                ...(d.date && { date: d.date }),
                ...(d.deciders && { deciders: d.deciders }),
                ...(snapshot.mode === 'hub' ? { system: system.name } : { file: d.path }),
                diagrams: d.diagrams.map(
                  (id) => system.manifest.diagrams.find((x) => x.id === id)?.title ?? id,
                ),
              })),
          ),
        };
      },
    },
    {
      name: 'check_diagrams',
      title: 'Check diagrams',
      description:
        'Runs the checks of archtrail validate on the diagrams as they are on disk now: syntax markers, metadata, names that look like typos of names in other diagrams. With paths, also says for each element of those diagrams whether other diagrams draw it too, so a new name that should match an existing one stands out. Run it after editing diagrams, before committing. One repository only.',
      inputSchema: {
        type: 'object',
        properties: {
          paths: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Diagram files you changed, relative to the repository root or the diagrams directory',
          },
        },
      },
      run: async (args) => {
        const snapshot = await load();
        if (!snapshot.project)
          throw new ToolError('check_diagrams works on one repository, not on a hub.');
        const { discovered, sourceDir, config } = snapshot.project;
        const paths = args.paths === undefined ? undefined : args.paths;
        if (
          paths !== undefined &&
          (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string'))
        ) {
          throw new ToolError('"paths" must be a list of file paths.');
        }
        const issues: ValidationIssue[] = [
          ...discovered.issues,
          ...validateDiagrams(discovered.diagrams, {
            identity: discovered.identity,
            ...(config?.metadata?.required && { requiredMetadata: config.metadata.required }),
          }),
        ];
        const system = snapshot.index.systems[0] as HubSystem;
        const wanted =
          paths === undefined
            ? undefined
            : new Set((paths as string[]).map((p) => normalize(p, sourceDir, system)));
        const shown = wanted
          ? issues.filter(
              (issue) => wanted.has(issue.path) || issue.path.endsWith('architecture.yml'),
            )
          : issues;
        const manifest = system.manifest;
        const diagrams = wanted ? manifest.diagrams.filter((d) => wanted.has(d.path)) : [];
        if (wanted && diagrams.length === 0 && wanted.size > 0) {
          throw new ToolError(
            `None of ${[...new Set(paths as string[])].join(', ')} is a diagram file. Diagram files: ${[
              ...new Set(manifest.diagrams.map((d) => repoPath(system, d))),
            ]
              .slice(0, 20)
              .join(', ')}`,
          );
        }
        const elements = manifest.elements ?? [];
        return {
          valid: !shown.some((issue) => issue.severity === 'error'),
          diagramsChecked: discovered.diagrams.length,
          issues: shown.map((issue) => ({
            severity: issue.severity,
            rule: issue.rule,
            file: repoPath(system, { path: issue.path }),
            ...(issue.line !== undefined && { line: issue.line }),
            message: issue.message,
          })),
          ...(diagrams.length > 0 && {
            links: diagrams.map((d) => {
              const keys = d.model?.supported ? d.model.elements : [];
              return {
                file: repoPath(system, d),
                ...(d.model && !d.model.supported && { noModel: d.model.reason }),
                elements: keys.map((key) => {
                  const element = elements.find((e) => e.key === key);
                  const others = (element?.diagrams ?? []).filter((x) => x.id !== d.id);
                  return {
                    name: element?.label ?? key,
                    alsoIn: others.map(
                      (x) => manifest.diagrams.find((y) => y.id === x.id)?.title ?? x.id,
                    ),
                  };
                }),
              };
            }),
          }),
        };
      },
    },
  ];
}

function systemName(index: HubIndex, key: string): string {
  return index.systems.find((s) => s.key === key)?.name ?? key;
}

function findSystem(index: HubIndex, wanted: string): HubSystem {
  const key = toId(wanted);
  const system = index.systems.find((s) => s.key === key || toId(s.name) === key);
  if (system) return system;
  throw new ToolError(
    `No system "${wanted}". Systems: ${index.systems.map((s) => s.name).join(', ') || 'none'}.`,
  );
}

/** A diagram file relative to its repository root (`docs/architecture/x.mmd`). */
function repoPath(system: HubSystem, diagram: Pick<ManifestDiagram, 'path'>): string {
  const dir = system.repository?.directory;
  return dir ? `${dir}/${diagram.path}` : diagram.path;
}

/** Where to open a diagram: its file in a repository, or its page or file link in a hub. */
function fileOf(
  snapshot: Snapshot,
  systemKey: string,
  diagramId: string,
  line?: number,
): { file?: string; line?: number; link?: string } {
  const system = snapshot.index.systems.find((s) => s.key === systemKey);
  const diagram = system?.manifest.diagrams.find((d) => d.id === diagramId);
  if (!system || !diagram) return {};
  if (snapshot.mode === 'repository') {
    return { file: repoPath(system, diagram), ...(line !== undefined && { line }) };
  }
  const link = diagramLink(system, diagram);
  return {
    file: repoPath(system, diagram),
    ...(line !== undefined && { line }),
    ...(link && { link }),
  };
}

function edgeData(snapshot: Snapshot, edge: HubEdge, other: string) {
  return {
    system: systemName(snapshot.index, other),
    evidence: edge.evidence.map((e: EdgeEvidence) =>
      e.kind === 'declared'
        ? { declaredBy: systemName(snapshot.index, e.system) }
        : {
            drawnIn: systemName(snapshot.index, e.system),
            ...fileOf(snapshot, e.system, e.diagram, e.line),
            from: e.from,
            to: e.to,
            ...(e.label && { label: e.label }),
            ...(e.technology && { technology: e.technology }),
          },
    ),
  };
}

/** A path as given by an agent → relative to the diagrams directory. */
function normalize(path: string, sourceDir: string, system: HubSystem): string {
  const clean = path.replaceAll('\\', '/').replace(/^\.\//, '');
  if (isAbsolute(path)) return relative(sourceDir, path).replaceAll('\\', '/');
  const dir = system.repository?.directory;
  return dir && clean.startsWith(`${dir}/`) ? clean.slice(dir.length + 1) : clean;
}
