import { type FSWatcher, watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import {
  type DiagramHistory,
  discoverProject,
  readDecisions,
  readDiagramHistory,
  readPages,
  readRepositoryInfo,
} from '@archtrail/core';
import { buildSite, type PlantUmlRenderer } from '@archtrail/viewer';
import { DEFAULT_OUT_DIR } from './build.js';
import { type CliIo, UsageError } from './io.js';
import { plural } from './markdown-text.js';
import {
  DEFAULT_SOURCE_DIR,
  loadProject,
  PLANTUML_SKIPPED,
  parseCommandArgs,
  SOURCE_OPTIONS,
  SOURCE_OPTIONS_HELP,
  warnAboutMetadata,
} from './options.js';

export const SERVE_HELP = `Usage: archtrail serve [dir] [options]

Builds the site from the diagrams in <dir> (default: ${DEFAULT_SOURCE_DIR}), serves it
on http://127.0.0.1:4000 and rebuilds it whenever a diagram changes. Open pages reload
by themselves.

Options:
  -p, --port <n>             Port (default: 4000; 0 picks a free one)
      --host <name>          Interface to listen on (default: 127.0.0.1, this machine only)
      --no-watch             Build and serve once, without rebuilding on changes
  -o, --out <dir>            Output directory (default: ${DEFAULT_OUT_DIR})
      --no-history           Skip the per-diagram version history from git
${SOURCE_OPTIONS_HELP}

Changes to the config file need a restart.`;

const SERVE_OPTIONS = {
  ...SOURCE_OPTIONS,
  port: { type: 'string', short: 'p' },
  host: { type: 'string' },
  watch: { type: 'boolean', default: true },
  out: { type: 'string', short: 'o' },
  history: { type: 'boolean' },
} as const;

const DEFAULT_PORT = 4000;
const RELOAD_PATH = '/__archtrail/reload';
const RELOAD_SCRIPT_PATH = '/__archtrail/reload.js';
/** Waits this long after the last change before rebuilding, so a save of many files rebuilds once. */
const DEBOUNCE_MS = 150;

const RELOAD_SCRIPT = `new EventSource('${RELOAD_PATH}').addEventListener('reload', () => location.reload());\n`;

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** A running preview. Returned so tests and embedders can stop it. */
export interface PreviewServer {
  url: string;
  /** Resolves after each rebuild triggered by a change, with the number of build errors. */
  rebuilt: () => Promise<number>;
  close: () => Promise<void>;
}

export async function serveCommand(
  args: string[],
  io: CliIo,
  onStart?: (server: PreviewServer) => void,
): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, SERVE_OPTIONS);
  if (values.help) {
    io.stdout(SERVE_HELP);
    return 0;
  }
  const port = parsePort(values.port);
  const host = values.host ?? '127.0.0.1';

  const project = await loadProject(values, positionals, io);
  const { config, sourceDir } = project;
  const outDir =
    (values.out === undefined ? undefined : resolve(io.cwd, values.out)) ??
    config?.out ??
    resolve(io.cwd, DEFAULT_OUT_DIR);
  const withHistory = values.history ?? config?.history ?? true;
  const plantuml = project.plantuml && sessionCachedRenderer(project.plantuml);
  if (
    !plantuml &&
    project.diagrams.some(
      (diagram) => diagram.format === 'plantuml' || diagram.format === 'structurizr',
    )
  ) {
    io.stderr(`warning: ${PLANTUML_SKIPPED}`);
  }

  const build = async (): Promise<number> => {
    const started = Date.now();
    try {
      const { diagrams, issues, identity, system } = await discoverProject(sourceDir, {
        ...(config?.ignore && { ignore: config.ignore }),
      });
      const read = project.decisionsDir
        ? await readDecisions(project.decisionsDir, { sourceDir, diagrams })
        : { decisions: [], issues: [] };
      const docs = project.pagesDir
        ? await readPages(project.pagesDir, { sourceDir, diagrams, decisions: read.decisions })
        : { pages: [], issues: [] };
      warnAboutMetadata([...issues, ...read.issues, ...docs.issues], io);
      let history: DiagramHistory | undefined;
      if (withHistory) history = await readDiagramHistory(sourceDir, diagrams);
      const result = await buildSite({
        diagrams,
        outDir,
        repository: await readRepositoryInfo(sourceDir),
        identity,
        decisions: read.decisions,
        pages: docs.pages,
        ...(config?.home && { home: config.home }),
        ...(system && { system }),
        ...(config?.title !== undefined && { title: config.title }),
        ...(config?.theme?.color !== undefined && { themeColor: config.theme.color }),
        ...(plantuml && { plantuml }),
        d2: project.d2,
        ...(history && { history: history.versions }),
      });
      for (const error of result.errors) io.stderr(`error: ${error.path}: ${error.message}`);
      io.stdout(`Built ${plural(result.pages, 'diagram page')} in ${Date.now() - started} ms`);
      return result.errors.length;
    } catch (error) {
      // Keep serving the last good site: a half-saved file must not stop the preview.
      io.stderr(`error: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  };

  await build();

  const clients = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    handle(request, response, outDir, clients).catch((error: unknown) => {
      io.stderr(`error: ${error instanceof Error ? error.message : String(error)}`);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  try {
    await listen(server, port, host);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new UsageError(
        `Port ${port} is already in use on ${host}: pass another with --port, or --port 0 for a free one.`,
      );
    }
    throw error;
  }
  const address = server.address() as AddressInfo;
  const url = `http://${host.includes(':') ? `[${host}]` : host}:${address.port}/`;
  io.stdout(`Serving ${outDir} on ${url}`);

  let waiting: ((errors: number) => void)[] = [];
  let watcher: { close(): void } | undefined;
  if (values.watch) {
    const ignored = [outDir, ...(project.cacheDir ? [project.cacheDir] : [])];
    // Decisions and pages inside the diagrams directory are already watched with it.
    const dirs = [sourceDir];
    for (const dir of [project.decisionsDir, project.pagesDir]) {
      if (dir && !dirs.some((watched) => isInside(dir, watched) || dir === watched)) dirs.push(dir);
    }
    watcher = watchForChanges(dirs, ignored, async () => {
      const errors = await build();
      for (const client of clients) client.write('event: reload\ndata: \n\n');
      for (const resolveWait of waiting) resolveWait(errors);
      waiting = [];
    });
    io.stdout(`Watching ${dirs.join(' and ')} for changes. Press Ctrl+C to stop.`);
  }

  const close = async () => {
    watcher?.close();
    for (const client of clients) client.end();
    await new Promise<void>((done) => server.close(() => done()));
  };
  const preview: PreviewServer = {
    url,
    rebuilt: () => new Promise((done) => waiting.push(done)),
    close,
  };

  if (onStart) {
    onStart(preview);
  } else {
    await new Promise<void>((done) => {
      process.once('SIGINT', () => close().then(done));
      process.once('SIGTERM', () => close().then(done));
    });
  }
  return 0;
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new UsageError(`--port must be a number from 0 to 65535, got: ${value}`);
  }
  return port;
}

/** Renders each distinct PlantUML source once per session: rebuilds only render what changed. */
function sessionCachedRenderer(renderer: PlantUmlRenderer): PlantUmlRenderer {
  const cache = new Map<string, Promise<string>>();
  return {
    name: renderer.name,
    render: (code) => {
      let svg = cache.get(code);
      if (!svg) {
        svg = renderer.render(code);
        // Failures are not cached, so fixing a broken diagram is picked up.
        svg.catch(() => cache.delete(code));
        cache.set(code, svg);
      }
      return svg;
    },
  };
}

function watchForChanges(
  dirs: readonly string[],
  ignoredDirs: readonly string[],
  onChange: () => Promise<void>,
): { close(): void } {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let again = false;

  const run = async () => {
    if (running) {
      again = true; // a change arrived during a build: build once more afterwards
      return;
    }
    running = onChange();
    await running;
    running = undefined;
    if (again) {
      again = false;
      await run();
    }
  };

  const watchers: FSWatcher[] = dirs.map((root) =>
    watch(root, { recursive: true }, (_event, file) => {
      // The output and cache directories may sit inside the source directory; their writes
      // are not changes.
      const changed = file && join(root, file.toString());
      if (changed && ignoredDirs.some((dir) => isInside(changed, dir))) return;
      clearTimeout(timer);
      timer = setTimeout(() => void run(), DEBOUNCE_MS);
    }),
  );
  return {
    close: () => {
      clearTimeout(timer);
      for (const watcher of watchers) watcher.close();
    },
  };
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  outDir: string,
  clients: Set<ServerResponse>,
): Promise<void> {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);

  if (path === RELOAD_PATH) {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    response.write(': connected\n\n');
    clients.add(response);
    request.on('close', () => clients.delete(response));
    return;
  }
  if (path === RELOAD_SCRIPT_PATH) {
    send(response, 200, CONTENT_TYPES['.js'] as string, RELOAD_SCRIPT);
    return;
  }

  let file = resolve(outDir, `.${normalize(path)}`);
  if (!isInside(file, outDir)) {
    send(response, 403, CONTENT_TYPES['.txt'] as string, 'Forbidden');
    return;
  }
  if ((await stat(file).catch(() => undefined))?.isDirectory()) file = join(file, 'index.html');

  let body: Buffer;
  try {
    body = await readFile(file);
  } catch {
    send(response, 404, CONTENT_TYPES['.txt'] as string, 'Not found');
    return;
  }

  const type = CONTENT_TYPES[extname(file)] ?? 'application/octet-stream';
  if (extname(file) === '.html') {
    const script = `<script src="${RELOAD_SCRIPT_PATH}"></script>`;
    const html = body.toString('utf8');
    const index = html.lastIndexOf('</body>');
    send(
      response,
      200,
      type,
      index < 0 ? html + script : html.slice(0, index) + script + html.slice(index),
    );
    return;
  }
  send(response, 200, type, body);
}

function send(response: ServerResponse, status: number, type: string, body: string | Buffer): void {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(body);
}

function isInside(path: string, dir: string): boolean {
  const rel = relative(dir, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      server.off('error', fail);
      done();
    });
  });
}
