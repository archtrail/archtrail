import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main, type PreviewServer, serveCommand } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];
let preview: PreviewServer | undefined;

const io = (): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env: {},
  cwd,
});

const start = async (...args: string[]): Promise<PreviewServer> => {
  let started: PreviewServer | undefined;
  await serveCommand(['--port', '0', '--no-history', ...args], io(), (server) => {
    started = server;
  });
  if (!started) throw new Error('serve did not start');
  preview = started;
  return started;
};

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-serve-'));
  out = [];
  err = [];
  await mkdir(join(cwd, 'docs/architecture'), { recursive: true });
  await writeFile(join(cwd, 'docs/architecture/flow.mmd'), 'flowchart TD\n  A-->B\n');
});

afterEach(async () => {
  await preview?.close();
  preview = undefined;
  await rm(cwd, { recursive: true, force: true });
});

describe('serve', () => {
  it('serves the built site with a live reload script', async () => {
    const { url } = await start('--no-watch');

    const index = await fetch(url);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const html = await index.text();
    expect(html).toContain('<script src="/__archtrail/reload.js"></script></body>');

    const script = await fetch(new URL('__archtrail/reload.js', url));
    expect(await script.text()).toContain("new EventSource('/__archtrail/reload')");
    const css = await fetch(new URL('assets/viewer.css', url));
    expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(out).toContain(`Serving ${join(cwd, '_site')} on ${url}`);
  });

  it('answers 404 for missing files and never serves files outside the site', async () => {
    await writeFile(join(cwd, 'secret.txt'), 'do not serve');
    const { url } = await start('--no-watch');

    expect((await fetch(new URL('nope.html', url))).status).toBe(404);
    for (const path of ['%2e%2e/secret.txt', '..%2fsecret.txt', '..%5csecret.txt']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).not.toBe(200);
      expect(await response.text(), path).not.toContain('do not serve');
    }
  });

  it('rebuilds on changes and tells open pages to reload', async () => {
    const { url, rebuilt } = await start();
    const events = await fetch(new URL('__archtrail/reload', url));
    const reader = events.body?.getReader();
    await reader?.read(); // ": connected"

    const done = rebuilt();
    await writeFile(join(cwd, 'docs/architecture/second.mmd'), 'flowchart LR\n  C-->D\n');
    expect(await done).toBe(0);

    const chunk = await reader?.read();
    expect(new TextDecoder().decode(chunk?.value)).toContain('event: reload');
    expect((await fetch(new URL('d/second-mmd.html', url))).status).toBe(200);
    await reader?.cancel();
  });

  it('keeps serving when the build fails', async () => {
    // An invalid accent colour makes every build throw.
    await writeFile(join(cwd, 'archtrail.config.yml'), 'theme:\n  color: red\n');
    const { url } = await start('--no-watch');

    expect(err.some((line) => line.includes('themeColor must be a hex color'))).toBe(true);
    expect((await fetch(url)).status).toBe(404);
  });

  it('says which port is taken, and how to pick another', async () => {
    const running = await start();
    const port = new URL(running.url).port;
    expect(await main(['serve', '--port', port, '--no-history'], io())).toBe(2);
    expect(err.at(-1)).toContain(
      `Port ${port} is already in use on 127.0.0.1: pass another with --port`,
    );
  });

  it('rejects a bad port and shows help', async () => {
    expect(await main(['serve', '--port', 'abc'], io())).toBe(2);
    expect(err[0]).toContain('--port must be a number');
    expect(await main(['serve', '--help'], io())).toBe(0);
    expect(out[0]).toContain('Usage: archtrail serve');
  });
});
