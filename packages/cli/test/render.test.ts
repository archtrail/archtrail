import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateConfig } from '../src/config.js';
import { type CliIo, main } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];
let kroki: Server;
let krokiUrl: string;
/** Diagram sources the fake Kroki server received. */
let received: string[];

const io = (env: CliIo['env'] = {}): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-render-'));
  out = [];
  err = [];
  received = [];
  await mkdir(join(cwd, 'docs/architecture'), { recursive: true });
  await writeFile(join(cwd, 'docs/architecture/seq.puml'), '@startuml\nA -> B\n@enduml\n');

  // A stand-in for Kroki: answers POST /plantuml/svg, fails on "broken" diagrams.
  kroki = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      received.push(body);
      const known = ['/plantuml/svg', '/mermaid/svg', '/d2/svg'].includes(request.url ?? '');
      if (request.method !== 'POST' || !known || body.includes('broken')) {
        response.writeHead(400, { 'Content-Type': 'text/plain' }).end('Syntax Error?');
        return;
      }
      response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end('<svg>ok</svg>');
    });
  });
  await new Promise<void>((resolve) => kroki.listen(0, '127.0.0.1', resolve));
  krokiUrl = `http://127.0.0.1:${(kroki.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => kroki.close(resolve));
  await rm(cwd, { recursive: true, force: true });
});

const build = (...args: string[]) => main(['build', '--no-history', ...args], io());

describe('rendering with Kroki', () => {
  it('renders PlantUML through --kroki', async () => {
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(received).toEqual(['@startuml\nA -> B\n@enduml']);
  });

  it('takes the server from KROKI_URL or the config file', async () => {
    expect(await main(['build', '--no-history'], io({ KROKI_URL: krokiUrl }))).toBe(0);
    await writeFile(join(cwd, 'archtrail.config.yml'), `kroki:\n  server: ${krokiUrl}\n`);
    expect(await build('--no-cache')).toBe(0);
    expect(received).toHaveLength(2);
  });

  it('reports syntax errors in validate', async () => {
    await writeFile(join(cwd, 'docs/architecture/bad.puml'), '@startuml\nbroken\n@enduml\n');
    expect(await main(['validate', '--kroki', krokiUrl], io())).toBe(1);
    expect(out).toContain(
      'bad.puml:1: error [plantuml-render] Kroki responded with HTTP 400: Syntax Error?',
    );
  });

  it('checks Mermaid syntax through Kroki in validate, unless --no-mermaid', async () => {
    await writeFile(join(cwd, 'docs/architecture/ok.mmd'), 'flowchart TD\n  A-->B\n');
    await writeFile(join(cwd, 'docs/architecture/bad.mmd'), 'flowchart TD\n  broken-->\n');
    expect(await main(['validate', '--kroki', krokiUrl, '--no-cache'], io())).toBe(1);
    expect(out).toContain(
      'bad.mmd:1: error [mermaid-render] Kroki responded with HTTP 400: Syntax Error?',
    );
    expect(received).toContain('flowchart TD\n  A-->B');

    out = [];
    expect(await main(['validate', '--kroki', krokiUrl, '--no-mermaid'], io())).toBe(0);
    expect(out.join('\n')).not.toContain('mermaid-render');
  });

  it('refuses two renderers on the command line', async () => {
    expect(await build('--kroki', krokiUrl, '--plantuml-server', krokiUrl)).toBe(2);
    expect(err.join('\n')).toContain('Pass only one of');
  });

  it('refuses public servers unless allowed', async () => {
    expect(await build('--kroki', 'https://kroki.io')).toBe(2);
    expect(err.join('\n')).toContain('kroki.io is a public server');
    expect(await build('--plantuml-server', 'https://www.plantuml.com/plantuml')).toBe(2);
    expect(err.join('\n')).toContain('www.plantuml.com is a public server');
  });

  it('accepts a public server with --allow-public-server', async () => {
    // Without PlantUML diagrams, nothing is sent to the server.
    await rm(join(cwd, 'docs/architecture/seq.puml'));
    await writeFile(join(cwd, 'docs/architecture/flow.mmd'), 'flowchart TD\n  A-->B\n');
    expect(await build('--kroki', 'https://kroki.io', '--allow-public-server')).toBe(0);
    await writeFile(join(cwd, 'archtrail.config.yml'), 'allowPublicServer: true\n');
    expect(await build('--kroki', 'https://kroki.io')).toBe(0);
    expect(err.join('\n')).not.toContain('public server');
  });
});

describe('PlantUML includes', () => {
  const remote = '@startuml\n!include https://example.com/evil.puml\nA -> B\n@enduml\n';

  it('refuses URLs before the renderer sees them', async () => {
    await writeFile(join(cwd, 'docs/architecture/remote.puml'), remote);
    expect(await main(['validate', '--kroki', krokiUrl], io())).toBe(1);
    expect(out).toContain(
      'remote.puml:2: error [plantuml-file-access] !include https://example.com/evil.puml: reading URLs while rendering is turned off. Allow this URL with allowIncludes in the config file or --allow-include <prefix>.',
    );
    expect(await build('--kroki', krokiUrl)).toBe(1);
    expect(received.some((code) => code.includes('evil'))).toBe(false);
    expect(err.join('\n')).toMatch(/remote\.puml.*reading URLs while rendering is turned off/s);
  });

  it('renders them with --allow-include or allowIncludes', async () => {
    await writeFile(join(cwd, 'docs/architecture/remote.puml'), remote);
    expect(
      await main(
        ['validate', '--kroki', krokiUrl, '--allow-include', 'https://example.com/'],
        io(),
      ),
    ).toBe(0);
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      `kroki:\n  server: ${krokiUrl}\nallowIncludes:\n  - https://example.com/\n`,
    );
    expect(await build('--no-cache')).toBe(0);
    expect(received.filter((code) => code.includes('evil'))).toHaveLength(2);
  });
});

describe('render cache', () => {
  const cacheEntries = async () => {
    const dir = join(cwd, '.archtrail-cache');
    const shards = await readdir(dir).catch(() => [] as string[]);
    return (await Promise.all(shards.map((shard) => readdir(join(dir, shard))))).flat();
  };

  it('renders unchanged diagrams only once across builds', async () => {
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(out[1]).toBe(
      `PlantUML: 1 rendered, 0 from the cache in ${join(cwd, '.archtrail-cache')}`,
    );
    out = [];
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(out[1]).toMatch(/^PlantUML: 0 rendered, 1 from the cache/);
    expect(received).toHaveLength(1);
    expect(await cacheEntries()).toHaveLength(1);
  });

  it('caches D2 too, and says how many it rendered', async () => {
    await writeFile(join(cwd, 'docs/architecture/flow.d2'), 'web -> api\n');
    const cache = join(cwd, '.archtrail-cache');
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(out).toContain(`D2: 1 rendered, 0 from the cache in ${cache}`);
    out = [];
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(out).toContain(`D2: 0 rendered, 1 from the cache in ${cache}`);
    expect(received.filter((code) => code.includes('web -> api'))).toHaveLength(1);
  });

  it('is shared with validate', async () => {
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(await main(['validate', '--kroki', krokiUrl], io())).toBe(0);
    expect(received).toHaveLength(1);
  });

  it('is skipped with --no-cache or cache: false', async () => {
    expect(await build('--kroki', krokiUrl, '--no-cache')).toBe(0);
    await writeFile(join(cwd, 'archtrail.config.yml'), 'cache: false\n');
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(received).toHaveLength(2);
    expect(await cacheEntries()).toEqual([]);
  });

  it('uses the directory from --cache-dir or the config file', async () => {
    expect(await build('--kroki', krokiUrl, '--cache-dir', 'tmp/cache')).toBe(0);
    expect(await readdir(join(cwd, 'tmp/cache'))).toHaveLength(1);

    await writeFile(join(cwd, 'archtrail.config.yml'), 'cache: build-cache\n');
    expect(await build('--kroki', krokiUrl)).toBe(0);
    expect(await readdir(join(cwd, 'build-cache'))).toHaveLength(1);
  });
});

describe('config file', () => {
  const file = '/repo/archtrail.config.yml';
  const invalid = (data: unknown) => () => validateConfig(data, file);

  it('reads kroki, allowPublicServer and cache', () => {
    expect(
      validateConfig(
        { kroki: { server: 'http://kroki:8000' }, allowPublicServer: true, cache: '.cache' },
        file,
      ),
    ).toMatchObject({
      kroki: { server: 'http://kroki:8000' },
      allowPublicServer: true,
      cache: resolve('/repo', '.cache'),
    });
    expect(validateConfig({ cache: false }, file).cache).toBe(false);
  });

  it('rejects invalid values', () => {
    expect(invalid({ kroki: { url: 'x' } })).toThrow('unknown key "kroki.url"');
    expect(invalid({ kroki: { server: 'x' }, plantuml: { jar: 'a.jar' } })).toThrow('not both');
    expect(invalid({ allowPublicServer: 'yes' })).toThrow('must be true or false');
    expect(invalid({ cache: true })).toThrow('"cache" must be a directory or false');
    expect(invalid({ allowIncludes: 'https://x/' })).toThrow('list of URL or path prefixes');
    expect(invalid({ allowIncludes: [''] })).toThrow('list of URL or path prefixes');
  });
});
