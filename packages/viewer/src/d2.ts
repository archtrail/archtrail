import { spawn } from 'node:child_process';
import type { DiagramRenderer } from './plantuml.js';

export interface LocalD2Options {
  /** The `d2` executable. @defaultValue `'d2'`, from the PATH */
  binPath?: string;
  /** Kill the process after this many milliseconds. @defaultValue `60000` */
  timeoutMs?: number;
}

/**
 * Renders D2 with a local [`d2`](https://d2lang.com) executable: diagrams never leave the
 * machine. Icons are linked, not downloaded into the SVG (`--bundle=false`), so a build
 * makes no network requests.
 */
export function localD2Renderer(options: LocalD2Options = {}): DiagramRenderer {
  const bin = options.binPath ?? 'd2';
  const timeoutMs = options.timeoutMs ?? 60_000;
  let version: Promise<string> | undefined;

  return {
    name: 'd2',
    cacheKey: () => {
      version ??= run(bin, ['--version'], '', timeoutMs).then((out) => out.trim());
      return version.then((v) => `d2:${v}`);
    },
    render: async (code) => {
      const svg = await run(bin, ['--bundle=false', '--pad=20', '-', '-'], code, timeoutMs);
      if (!svg.includes('<svg')) throw new Error('D2 wrote no SVG');
      return svg;
    },
  };
}

function run(bin: string, args: string[], input: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { timeout: timeoutMs });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'ENOENT'
          ? new Error(
              `D2 is not installed (no "${bin}" on the PATH): install it from https://d2lang.com, set ARCHTRAIL_D2 to its path, or render with --kroki.`,
            )
          : error,
      );
    });
    child.on('close', (exitCode, signal) => {
      if (exitCode === 0) {
        resolve(Buffer.concat(stdout).toString('utf8'));
        return;
      }
      if (exitCode === null && !signal) return; // 'error' already rejected
      const reason = signal ? `killed by ${signal}` : `exit code ${exitCode}`;
      const details = Buffer.concat(stderr).toString('utf8').trim() || 'no error output';
      reject(new Error(`D2 failed (${reason}): ${details}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input, 'utf8');
  });
}
