import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, realpathSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { deflateRawSync } from 'node:zlib';

/** Turns diagram source (PlantUML or Mermaid, depending on the renderer) into an SVG document. */
export interface DiagramRenderer {
  readonly name: string;
  render(code: string): Promise<string>;
  /**
   * Identifies what this renderer produces: two renderers with the same key turn the same
   * code into the same SVG. Used by {@link cachedRenderer} to keep renders from different
   * tools or versions apart. Without it, a renderer's output is not cached on disk.
   */
  cacheKey?(): Promise<string>;
  /** Releases what the renderer holds, such as a browser. */
  close?(): Promise<void>;
}

/** A renderer for PlantUML source. */
export type PlantUmlRenderer = DiagramRenderer;

export interface JavaPlantUmlOptions {
  /** Path to `plantuml.jar`. */
  jarPath: string;
  /** Java executable. @defaultValue `'java'` */
  javaPath?: string;
  /** Kill the process after this many milliseconds. @defaultValue `60000` */
  timeoutMs?: number;
  /**
   * The only directory diagrams may `!include` files from; relative includes resolve
   * against it. @defaultValue the current working directory
   */
  includeRoot?: string;
  /** URL prefixes diagrams may `!include`, e.g. `https://raw.githubusercontent.com/plantuml-stdlib/`. */
  allowUrls?: readonly string[];
}

/**
 * Renders with a local `plantuml.jar`. Diagrams never leave the machine.
 * Needs Java, and Graphviz for diagram types other than sequence diagrams
 * (or `!pragma layout smetana` in the diagram).
 */
export function javaPlantUmlRenderer(options: JavaPlantUmlOptions): PlantUmlRenderer {
  const { jarPath, javaPath = 'java', timeoutMs = 60_000 } = options;
  const includeRoot = canonicalPath(resolvePath(options.includeRoot ?? '.'));
  const args = [
    // PlantUML's own sandbox: files only from includeRoot, URLs only from the allow list,
    // no environment variables. Without it, the jar reads any file the user can read.
    '-DPLANTUML_SECURITY_PROFILE=ALLOWLIST',
    `-Dplantuml.allowlist.path=${includeRoot}`,
    `-Dplantuml.allowlist.url=${(options.allowUrls ?? []).join(';')}`,
    '-Djava.awt.headless=true',
    '-jar',
    // Absolute: the process runs in includeRoot.
    resolvePath(jarPath),
    '-tsvg',
    '-pipe',
    '-charset',
    'UTF-8',
  ];
  let jarHash: Promise<string> | undefined;

  return {
    name: 'plantuml-jar',
    // The jar's content, not its path or date: CI downloads the same jar on every run.
    cacheKey: () => {
      jarHash ??= hashFile(resolvePath(jarPath));
      // `sandbox`: renders from before the security profile may hold files it no longer reads.
      return jarHash.then((hash) => `plantuml-jar:${hash}:sandbox`);
    },
    render: (code) =>
      new Promise((resolve, reject) => {
        const child = spawn(javaPath, args, { timeout: timeoutMs, cwd: includeRoot });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
        child.on('error', reject);
        child.on('close', (exitCode, signal) => {
          const svg = Buffer.concat(stdout).toString('utf8');
          if (exitCode === 0 && svg.includes('<svg')) {
            resolve(svg);
            return;
          }
          const reason = signal ? `killed by ${signal}` : `exit code ${exitCode}`;
          const details = Buffer.concat(stderr).toString('utf8').trim() || 'no error output';
          reject(new Error(plantumlFailure(reason, details)));
        });
        // When Java exits before reading its input (a missing jar, a bad option), writing
        // fails with EPIPE. Without a listener that error would crash the process; the
        // 'close' handler above already reports the failure with Java's own message.
        child.stdin.on('error', () => {});
        child.stdin.end(code, 'utf8');
      }),
  };
}

/**
 * The jar reports a syntax error as `ERROR`, the line counting from 0, then the message,
 * each on its own line. Said in one sentence, with the line counting from 1. The JVM may
 * write to stderr first (`Picked up JAVA_TOOL_OPTIONS`, a VM warning): that is skipped.
 */
export function plantumlFailure(reason: string, details: string): string {
  const syntax = /(?:^|\n)ERROR\r?\n(\d+)\r?\n([\s\S]+)$/.exec(details);
  if (!syntax) return `PlantUML failed (${reason}): ${details}`;
  const message = (syntax[2] as string).replace(/\s+/g, ' ').trim();
  return `PlantUML syntax error on line ${Number(syntax[1]) + 1}: ${message}`;
}

export interface ServerPlantUmlOptions {
  /** Base URL of a PlantUML server, e.g. `http://localhost:8080`. */
  serverUrl: string;
  /** Override for tests. @defaultValue global `fetch` */
  fetch?: typeof fetch;
}

/**
 * Renders through a PlantUML server. Prefer a server you run yourself
 * (`docker run -p 8080:8080 plantuml/plantuml-server:jetty`): with a public server,
 * the diagram source is sent to a third party.
 */
export function serverPlantUmlRenderer(options: ServerPlantUmlOptions): PlantUmlRenderer {
  const baseUrl = options.serverUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetch ?? fetch;

  return {
    name: 'plantuml-server',
    cacheKey: async () => `plantuml-server:${baseUrl}`,
    render: async (code) => {
      const response = await fetchImpl(`${baseUrl}/svg/${encodePlantUml(code)}`);
      const body = await response.text();
      if (!response.ok) {
        throw new Error(`PlantUML server responded with HTTP ${response.status}`);
      }
      return body;
    },
  };
}

export interface KrokiOptions {
  /** Base URL of a Kroki server, e.g. `http://localhost:8000`. */
  serverUrl: string;
  /** Which diagram language the renderer takes. @defaultValue `'plantuml'` */
  diagramType?: 'plantuml' | 'mermaid' | 'd2';
  /** Override for tests. @defaultValue global `fetch` */
  fetch?: typeof fetch;
  /** Abort a request after this many milliseconds. @defaultValue `60000` */
  timeoutMs?: number;
}

/**
 * Renders PlantUML through a [Kroki](https://kroki.io) server, which needs neither Java nor
 * Graphviz on the machine that builds the site. Run one yourself
 * (`docker run -p 8000:8000 yuzutech/kroki`): with a public server, the diagram source
 * is sent to a third party.
 */
export function krokiRenderer(options: KrokiOptions): DiagramRenderer {
  const baseUrl = options.serverUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const type = options.diagramType ?? 'plantuml';

  return {
    name: 'kroki',
    cacheKey: async () => (type === 'plantuml' ? `kroki:${baseUrl}` : `kroki-${type}:${baseUrl}`),
    render: async (code) => {
      // POST, not the GET form with the diagram in the URL: no length limit.
      const response = await fetchImpl(`${baseUrl}/${type}/svg`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8', Accept: 'image/svg+xml' },
        body: code,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await response.text();
      if (!response.ok) {
        // Kroki explains syntax errors in a plain-text body.
        const details = body.trim().split('\n').slice(0, 5).join('\n');
        throw new Error(
          `Kroki responded with HTTP ${response.status}${details ? `: ${details}` : ''}`,
        );
      }
      return body;
    },
  };
}

/**
 * The path as PlantUML compares it: symlinks resolved and, on Windows, short 8.3 names
 * (`C:\Users\RUNNER~1`) expanded. Otherwise an allowed directory never matches.
 */
function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex').slice(0, 16)));
  });
}

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

/** Encodes PlantUML source the way PlantUML servers expect in URLs (deflate + custom base64). */
export function encodePlantUml(code: string): string {
  const data = deflateRawSync(Buffer.from(code, 'utf8'), { level: 9 });
  let encoded = '';
  for (let i = 0; i < data.length; i += 3) {
    const b1 = data[i] ?? 0;
    const b2 = data[i + 1] ?? 0;
    const b3 = data[i + 2] ?? 0;
    encoded +=
      ALPHABET.charAt(b1 >> 2) +
      ALPHABET.charAt(((b1 & 0x3) << 4) | (b2 >> 4)) +
      ALPHABET.charAt(((b2 & 0xf) << 2) | (b3 >> 6)) +
      ALPHABET.charAt(b3 & 0x3f);
  }
  return encoded;
}
