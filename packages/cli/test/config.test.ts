import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, loadConfig, main, validateConfig } from '../src/index.js';

let cwd: string;
let out: string[];
let err: string[];

const io = (env: CliIo['env'] = {}): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env,
  cwd,
});

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-config-'));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('returns undefined when there is no config file', async () => {
    expect(await loadConfig(cwd)).toBeUndefined();
  });

  it('reads YAML and resolves paths against the config directory', async () => {
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      [
        'source: diagrams',
        'out: public',
        'title: Payments',
        'theme:',
        '  color: "#0ea5e9"',
        'ignore: [drafts, "*.wip.puml"]',
        'history: false',
        'plantuml:',
        '  jar: tools/plantuml.jar',
      ].join('\n'),
    );

    expect(await loadConfig(cwd)).toEqual({
      file: join(cwd, 'archtrail.config.yml'),
      source: join(cwd, 'diagrams'),
      out: join(cwd, 'public'),
      title: 'Payments',
      theme: { color: '#0ea5e9' },
      ignore: ['drafts', '*.wip.puml'],
      history: false,
      plantuml: { jar: join(cwd, 'tools/plantuml.jar') },
    });
  });

  it('reads JSON and an explicit path', async () => {
    await mkdir(join(cwd, 'conf'));
    await writeFile(
      join(cwd, 'conf/site.json'),
      '{"plantuml": {"server": "http://localhost:8080"}}',
    );

    const config = await loadConfig(cwd, 'conf/site.json');

    expect(config?.plantuml).toEqual({ server: 'http://localhost:8080' });
  });

  it('treats an empty YAML file as an empty config', async () => {
    await writeFile(join(cwd, 'archtrail.config.yaml'), '# nothing yet\n');
    expect(await loadConfig(cwd)).toEqual({ file: join(cwd, 'archtrail.config.yaml') });
  });

  it('refuses more than one config file', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), '');
    await writeFile(join(cwd, 'archtrail.config.json'), '{}');
    await expect(loadConfig(cwd)).rejects.toThrow('more than one config file');
  });

  it('reports missing and unparseable files', async () => {
    await expect(loadConfig(cwd, 'nope.yml')).rejects.toThrow('Cannot read config file');
    await writeFile(join(cwd, 'archtrail.config.json'), '{ broken');
    await expect(loadConfig(cwd)).rejects.toThrow('Invalid config file');
  });
});

describe('validateConfig', () => {
  const invalid = (data: unknown) => () => validateConfig(data, '/repo/archtrail.config.yml');

  it('rejects unknown keys, naming the known ones', () => {
    expect(invalid({ titel: 'x' })).toThrow('unknown key "titel". Known keys: source, out');
    expect(invalid({ theme: { colour: '#fff' } })).toThrow('unknown key "theme.colour"');
    expect(invalid({ plantuml: { url: 'x' } })).toThrow('unknown key "plantuml.url"');
  });

  it('reads required metadata fields', () => {
    expect(
      validateConfig({ metadata: { required: ['owner', 'tags'] } }, '/r/c.yml').metadata,
    ).toEqual({ required: ['owner', 'tags'] });
    expect(validateConfig({ metadata: {} }, '/r/c.yml').metadata).toEqual({});
    expect(invalid({ metadata: { required: ['team'] } })).toThrow(
      '"metadata.required" must be a list of: owner, domain, tags',
    );
    expect(invalid({ metadata: { required: 'owner' } })).toThrow('"metadata.required"');
    expect(invalid({ metadata: { optional: [] } })).toThrow('unknown key "metadata.optional"');
  });

  it('rejects values of the wrong type', () => {
    expect(invalid(['source'])).toThrow('the top level must be a mapping');
    expect(invalid({ title: 3 })).toThrow('"title" must be a non-empty string');
    expect(invalid({ out: ' ' })).toThrow('"out" must be a non-empty string');
    expect(invalid({ theme: 'dark' })).toThrow('"theme" must be a mapping');
    expect(invalid({ ignore: 'drafts' })).toThrow('"ignore" must be a list');
    expect(invalid({ ignore: [1] })).toThrow('"ignore" must be a list');
    expect(invalid({ history: 'yes' })).toThrow('"history" must be true or false');
    expect(invalid({ plantuml: { jar: 'a.jar', server: 'http://x' } })).toThrow('not both');
    expect(invalid({ home: 'pages' })).toThrow('"home" must be diagrams or docs');
    expect(invalid({ pages: '' })).toThrow('"pages" must be a non-empty string');
  });

  it('reads the pages directory and the home page', () => {
    expect(validateConfig({ pages: 'docs', home: 'docs' }, join('/repo', 'c.yml'))).toMatchObject({
      pages: resolve('/repo', 'docs'),
      home: 'docs',
    });
  });

  it('accepts an empty theme', () => {
    expect(validateConfig({ theme: {} }, '/repo/c.yml').theme).toEqual({});
  });
});

describe('build with a config file', () => {
  beforeEach(async () => {
    await mkdir(join(cwd, 'diagrams/drafts'), { recursive: true });
    await writeFile(join(cwd, 'diagrams/flow.mmd'), 'flowchart TD\n  A-->B\n');
    await writeFile(join(cwd, 'diagrams/drafts/idea.mmd'), 'flowchart TD\n  C-->D\n');
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      'source: diagrams\nout: public\ntitle: From config\nignore: [drafts]\nhistory: false\n',
    );
  });

  it('uses the config file', async () => {
    expect(await main(['build'], io())).toBe(0);
    expect(err).toEqual([`Using config ${join(cwd, 'archtrail.config.yml')}`]);
    expect(out).toEqual([`Built 1 diagram page into ${join(cwd, 'public')}`]);
    expect(await readFile(join(cwd, 'public/index.html'), 'utf8')).toContain('From config');
  });

  it('builds the Docs pages from the config file, opening on them with home: docs', async () => {
    await mkdir(join(cwd, 'docs'));
    await writeFile(
      join(cwd, 'docs/README.md'),
      '# Welcome\n\nSee [the flow](../diagrams/flow.mmd).\n',
    );
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      'source: diagrams\nout: public\nhistory: false\npages: docs\nhome: docs\n',
    );
    expect(await main(['build'], io())).toBe(0);
    const index = await readFile(join(cwd, 'public/index.html'), 'utf8');
    expect(index).toContain('<h1>Welcome</h1>');
    expect(index).toContain('<a href="d/flow-mmd.html">the flow</a>');
    expect(await readFile(join(cwd, 'public/diagrams.html'), 'utf8')).toContain('d/flow-mmd.html');
  });

  it('takes the pages directory from --pages', async () => {
    await mkdir(join(cwd, 'guide'));
    await writeFile(join(cwd, 'guide/start.md'), '# Start\n');
    expect(await main(['build', '--pages', 'guide'], io())).toBe(0);
    expect(await readFile(join(cwd, 'public/p/start.html'), 'utf8')).toContain('<h1>Start</h1>');
    expect(await main(['build', '--pages', 'nowhere'], io())).toBe(2);
  });

  it('lets command-line options win over the config file', async () => {
    await mkdir(join(cwd, 'other'));
    await writeFile(join(cwd, 'other/x.mmd'), 'flowchart TD\n  X-->Y\n');

    expect(await main(['build', 'other', '-o', 'site', '-t', 'From flags'], io())).toBe(0);
    expect(await readFile(join(cwd, 'site/index.html'), 'utf8')).toContain('From flags');
  });

  it('lets environment variables win over the config PlantUML renderer', async () => {
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      'source: diagrams\nhistory: false\nplantuml:\n  jar: missing.jar\n',
    );
    await writeFile(join(cwd, 'diagrams/seq.puml'), '@startuml\nA -> B\n@enduml\n');
    // Neither renderer can work here; the error message tells which one ran.
    const env = { PLANTUML_SERVER: 'http://127.0.0.1:9' };

    expect(await main(['build'], io(env))).toBe(1);
    expect(err).toContain('error: seq.puml: fetch failed');
  });

  it('renders PlantUML with the jar from the config file', async () => {
    await writeFile(
      join(cwd, 'archtrail.config.yml'),
      'source: diagrams\nhistory: false\nplantuml:\n  jar: missing.jar\n',
    );
    await writeFile(join(cwd, 'diagrams/seq.puml'), '@startuml\nA -> B\n@enduml\n');

    expect(await main(['build'], io())).toBe(1);
    // Java fails on the missing jar, or is not installed: either way the jar renderer ran.
    const failure = err.find((line) => line.startsWith('error: seq.puml:')) ?? '';
    expect(failure).toMatch(/PlantUML failed|spawn java/);
    // Starting Java can take longer than the default 5 seconds on a busy CI runner.
  }, 30_000);

  it('fails with exit code 1 on an invalid config file', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'titel: typo\n');
    expect(await main(['build'], io())).toBe(1);
    expect(err[0]).toContain('unknown key "titel"');
  });
});
