import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { type CliIo, loadConfig, main } from '../src/index.js';

let root: string;
let cwd: string;
let out: string[];
let err: string[];

const io = (): CliIo => ({
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
  env: {},
  cwd,
});

const read = (path: string) => readFile(join(cwd, path), 'utf8');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-init-'));
  cwd = join(root, 'payments-service');
  await import('node:fs/promises').then((fs) => fs.mkdir(cwd));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('init', () => {
  it('creates an example diagram, a config file, a workflow and ignores _site/', async () => {
    expect(await main(['init'], io())).toBe(0);

    expect(out.slice(0, 4)).toEqual([
      '  create  docs/architecture/overview.md',
      '  create  archtrail.config.yml',
      '  create  .github/workflows/architecture.yml',
      '  update  .gitignore (_site/, .archtrail-cache/)',
    ]);
    expect(await read('docs/architecture/overview.md')).toContain('```mermaid');
    expect(await read('.gitignore')).toBe('_site/\n.archtrail-cache/\n');

    const config = await loadConfig(cwd);
    expect(config?.title).toBe('payments-service Architecture');
    expect(config?.source).toBe(join(cwd, 'docs/architecture'));

    const workflow = parseYaml(await read('.github/workflows/architecture.yml'));
    const steps = workflow.jobs.build.steps;
    expect(steps[0].with['fetch-depth']).toBe(0);
    expect(steps[1].with).toEqual({
      path: '.archtrail-cache',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression
      key: "archtrail-${{ hashFiles('docs/architecture/**') }}",
      'restore-keys': 'archtrail-',
    });
    expect(steps.map((step: { with?: { args?: string } }) => step.with?.args)).toContain(
      'validate --format github',
    );
    expect(workflow.jobs.deploy.permissions).toEqual({ pages: 'write', 'id-token': 'write' });
  });

  it('produces a project that validates and builds', async () => {
    await main(['init', '--no-workflow'], io());
    out = [];

    expect(await main(['validate'], io())).toBe(0);
    expect(out.at(-1)).toBe('✓ 0 errors, 0 warnings in 1 diagram');
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(await read('_site/index.html')).toContain('payments-service Architecture');
  });

  it('leaves existing files alone unless --force is given', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'title: Mine\n');
    await writeFile(join(cwd, '.gitignore'), 'node_modules/\n_site\n/.archtrail-cache\n');

    await main(['init'], io());
    expect(out).toContain('  skip    archtrail.config.yml (exists; --force overwrites it)');
    expect(await read('archtrail.config.yml')).toBe('title: Mine\n');
    expect(await read('.gitignore')).toBe('node_modules/\n_site\n/.archtrail-cache\n');

    out = [];
    await main(['init', '--force'], io());
    expect(out).toContain('  replace archtrail.config.yml');
    expect(await read('archtrail.config.yml')).toContain('source: docs/architecture');
  });

  it('appends to a .gitignore without a final newline', async () => {
    await writeFile(join(cwd, '.gitignore'), 'node_modules/');
    await main(['init'], io());
    expect(await read('.gitignore')).toBe('node_modules/\n_site/\n.archtrail-cache/\n');
  });

  it('takes a source directory and title, and can skip the workflow', async () => {
    expect(
      await main(['init', '--source', 'arch\\', '-t', 'Pay "core"', '--no-workflow'], io()),
    ).toBe(0);

    expect(await read('arch/overview.md')).toContain('# Overview');
    const config = await loadConfig(cwd);
    expect(config?.title).toBe('Pay "core"');
    expect(config?.source).toBe(join(cwd, 'arch'));
    await expect(read('.github/workflows/architecture.yml')).rejects.toThrow();
    expect(out.join('\n')).not.toContain('GitHub Actions');
  });

  it('rejects arguments and shows help', async () => {
    expect(await main(['init', 'somewhere'], io())).toBe(2);
    expect(err[0]).toContain('takes no arguments');
    expect(await main(['init', '--help'], io())).toBe(0);
    expect(out[0]).toContain('Usage: archtrail init');
  });
});
