import { spawn } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';

/** Turns PlantUML source into an SVG document. */
export interface PlantUmlRenderer {
  readonly name: string;
  render(code: string): Promise<string>;
}

export interface JavaPlantUmlOptions {
  /** Path to `plantuml.jar`. */
  jarPath: string;
  /** Java executable. @defaultValue `'java'` */
  javaPath?: string;
  /** Kill the process after this many milliseconds. @defaultValue `60000` */
  timeoutMs?: number;
}

/**
 * Renders with a local `plantuml.jar`. Diagrams never leave the machine.
 * Needs Java, and Graphviz for diagram types other than sequence diagrams
 * (or `!pragma layout smetana` in the diagram).
 */
export function javaPlantUmlRenderer(options: JavaPlantUmlOptions): PlantUmlRenderer {
  const { jarPath, javaPath = 'java', timeoutMs = 60_000 } = options;
  const args = ['-Djava.awt.headless=true', '-jar', jarPath, '-tsvg', '-pipe', '-charset', 'UTF-8'];

  return {
    name: 'plantuml-jar',
    render: (code) =>
      new Promise((resolve, reject) => {
        const child = spawn(javaPath, args, { timeout: timeoutMs });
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
          reject(new Error(`PlantUML failed (${reason}): ${details}`));
        });
        // When Java exits before reading its input (a missing jar, a bad option), writing
        // fails with EPIPE. Without a listener that error would crash the process; the
        // 'close' handler above already reports the failure with Java's own message.
        child.stdin.on('error', () => {});
        child.stdin.end(code, 'utf8');
      }),
  };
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
