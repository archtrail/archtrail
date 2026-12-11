import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main } from '../src/index.js';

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
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-cli-'));
  out = [];
  err = [];
  await mkdir(join(cwd, 'docs/architecture'), { recursive: true });
  await writeFile(join(cwd, 'docs/architecture/flow.mmd'), 'flowchart TD\n  A-->B\n');
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('main', () => {
  it('prints help and exits with 2 when called without a command', async () => {
    expect(await main([], io())).toBe(2);
    expect(err.join('\n')).toContain('Usage: archtrail <command>');
  });

  it('prints help on --help and help', async () => {
    expect(await main(['--help'], io())).toBe(0);
    expect(await main(['help'], io())).toBe(0);
    expect(out[0]).toContain('Commands:');
    expect(out[1]).toContain('Commands:');
  });

  it('prints command help', async () => {
    expect(await main(['help', 'build'], io())).toBe(0);
    expect(await main(['build', '--help'], io())).toBe(0);
    expect(out[0]).toContain('Usage: archtrail build');
    expect(out[1]).toContain('Usage: archtrail build');
  });

  it('prints the package version', async () => {
    expect(await main(['--version'], io())).toBe(0);
    expect(out[0]).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('rejects unknown commands', async () => {
    expect(await main(['deploy'], io())).toBe(2);
    expect(err[0]).toContain('Unknown command: deploy');
  });
});

describe('build', () => {
  it('writes the model to architecture.json, merging declared synonyms', async () => {
    const dir = join(cwd, 'docs/architecture');
    await writeFile(join(dir, 'flow.mmd'), 'flowchart LR\n  api[API] --> db[(PostgreSQL)]\n');
    await writeFile(join(dir, 'ctx.mmd'), 'flowchart LR\n  api[API] --> db[(Orders DB)]\n');
    await writeFile(
      join(dir, 'architecture.yml'),
      'elements:\n  synonyms:\n    Orders DB: [PostgreSQL]\n',
    );
    expect(await main(['build', '--no-history'], io())).toBe(0);
    const manifest = JSON.parse(await readFile(join(cwd, '_site/architecture.json'), 'utf8'));
    expect(manifest.elements.map((e: { label: string }) => e.label)).toEqual(['API', 'Orders DB']);
    expect(manifest.elements[1].names).toEqual(['PostgreSQL']);
    expect(manifest.relations).toHaveLength(1);
  });

  it('builds from docs/architecture into _site by default', async () => {
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(out[0]).toBe(`Built 1 diagram page into ${join(cwd, '_site')}`);
    const index = await readFile(join(cwd, '_site/index.html'), 'utf8');
    expect(index).toContain('Architecture Diagrams');
  });

  it('takes a source directory, output directory and title', async () => {
    await mkdir(join(cwd, 'diagrams'));
    await writeFile(join(cwd, 'diagrams/a.mmd'), 'flowchart LR\n  X-->Y\n');
    await writeFile(join(cwd, 'diagrams/b.mmd'), 'flowchart LR\n  Y-->Z\n');

    const code = await main(['build', 'diagrams', '-o', 'public', '--title', 'Payments'], io());

    expect(code).toBe(0);
    expect(out[0]).toMatch(/^Built 2 diagram pages and \d+ versions into /);
    const index = await readFile(join(cwd, 'public/index.html'), 'utf8');
    expect(index).toContain('Payments');
  });

  it('writes a job summary in GitHub Actions', async () => {
    const summaryFile = join(cwd, 'summary.md');
    const env = { GITHUB_STEP_SUMMARY: summaryFile, GITHUB_WORKSPACE: cwd };

    expect(await main(['build', '--no-history'], io(env))).toBe(0);
    const summary = await readFile(summaryFile, 'utf8');
    expect(summary).toContain('### archtrail build\n\n✓ Built\n');
    expect(summary).toContain('| Diagram pages | 1 |');
    expect(summary).toContain('| PlantUML | 0 |');
    expect(summary).toContain('| Output | `_site` |');
    expect(summary).not.toContain('Versions in history');
  });

  it('lists render errors in the job summary', async () => {
    await writeFile(join(cwd, 'docs/architecture/seq.puml'), '\n@startuml\nA -> B\n@enduml\n');
    const summaryFile = join(cwd, 'summary.md');
    const env = {
      GITHUB_STEP_SUMMARY: summaryFile,
      GITHUB_WORKSPACE: cwd,
      PLANTUML_SERVER: 'http://127.0.0.1:9', // unreachable: every render fails
    };

    expect(await main(['build', '--no-history'], io(env))).toBe(1);
    const summary = await readFile(summaryFile, 'utf8');
    expect(summary).toContain('✗ Built with errors');
    expect(summary).toContain('| ❌ error | `docs/architecture/seq.puml:2` | `render` |');
  });

  it('warns when history cannot be read', async () => {
    // The temporary directory is not a git repository.
    expect(await main(['build'], io())).toBe(0);
    expect(err.some((line) => line.startsWith('warning:'))).toBe(true);
  });

  it('warns when no diagrams are found', async () => {
    await mkdir(join(cwd, 'empty'));
    expect(await main(['build', 'empty', '--no-history'], io())).toBe(0);
    expect(err).toContain(`warning: no diagrams found in ${join(cwd, 'empty')}`);
  });

  it('fails with exit code 1 when the source directory is missing', async () => {
    expect(await main(['build', 'missing', '--no-history'], io())).toBe(1);
    expect(err[0]).toContain('Diagrams directory not found');
  });

  it('reports PlantUML diagrams that could not be rendered', async () => {
    await writeFile(join(cwd, 'docs/architecture/seq.puml'), '@startuml\nA -> B\n@enduml\n');

    expect(await main(['build', '--no-history'], io())).toBe(1);
    expect(err).toContain(
      'warning: PlantUML rendering skipped: pass --plantuml-jar, --plantuml-server or --kroki, or set plantuml or kroki in the config file.',
    );
    expect(err.some((line) => line.startsWith('error: seq.puml:'))).toBe(true);
  });

  it('renders PlantUML with a server from the environment', async () => {
    await writeFile(join(cwd, 'docs/architecture/seq.puml'), '@startuml\nA -> B\n@enduml\n');
    // An unreachable server: the build runs with a renderer and reports the failure.
    const env = { PLANTUML_SERVER: 'http://127.0.0.1:9' };

    expect(await main(['build', '--no-history'], io(env))).toBe(1);
    expect(err.some((line) => line.includes('PlantUML rendering skipped'))).toBe(false);
  });

  it('rejects usage mistakes with exit code 2', async () => {
    expect(await main(['build', 'a', 'b'], io())).toBe(2);
    expect(await main(['build', '--bogus'], io())).toBe(2);
    expect(
      await main(['build', '--plantuml-jar', 'x.jar', '--plantuml-server', 'http://x'], io()),
    ).toBe(2);
    expect(err[0]).toContain('at most one diagrams directory');
    expect(err[1]).toBe("Unknown option '--bogus'.\nRun `archtrail build --help` for usage.");
    expect(err.every((line) => line.includes('archtrail build --help'))).toBe(true);
  });
});

describe('decisions', () => {
  const adr = async (dir: string, name: string, content: string) => {
    await mkdir(join(cwd, dir), { recursive: true });
    await writeFile(join(cwd, dir, name), content);
  };
  const decisionPages = async () => {
    try {
      return (await readdir(join(cwd, '_site/adr'))).sort();
    } catch {
      return [];
    }
  };

  it('finds records in docs/adr and links them to diagrams', async () => {
    await adr(
      'docs/adr',
      '0001-flow.md',
      '# 1. Draw the flow\n\nDate: 2026-01-02\n\n## Status\n\nAccepted\n\nSee [the flow](../architecture/flow.mmd).\n',
    );
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(await decisionPages()).toEqual(['adr-0001.html']);
    const manifest = JSON.parse(await readFile(join(cwd, '_site/architecture.json'), 'utf8'));
    expect(manifest.decisions[0]).toMatchObject({ id: 'adr-0001', diagrams: ['flow-mmd'] });
  });

  it('uses the directory adr-tools records in .adr-dir', async () => {
    await writeFile(join(cwd, '.adr-dir'), 'records/decisions\n');
    await adr('records/decisions', '0001-a.md', '# 1. A\n');
    await adr('docs/adr', '0001-b.md', '# 1. B\n');
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(await readFile(join(cwd, '_site/adr/adr-0001.html'), 'utf8')).toContain('<h1>A</h1>');
  });

  it('takes --decisions and the config file, and can be turned off', async () => {
    await adr('notes', '0007-x.md', '# X\n');
    expect(await main(['build', '--no-history', '--decisions', 'notes'], io())).toBe(0);
    expect(await decisionPages()).toEqual(['adr-0007.html']);

    expect(await main(['build', '--no-history', '--decisions', 'missing'], io())).toBe(2);
    expect(err.at(-1)).toContain('Not a directory');

    await rm(join(cwd, '_site'), { recursive: true });
    await adr('docs/adr', '0001-b.md', '# 1. B\n');
    await writeFile(join(cwd, 'archtrail.config.yml'), 'decisions: false\n');
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(await decisionPages()).toEqual([]);
  });

  it('reports diagrams a record names that do not exist', async () => {
    await adr('docs/adr', '0001-a.md', '---\ndiagrams: [gone.mmd]\n---\n# A\n');
    expect(await main(['validate'], io())).toBe(0);
    expect(out[0]).toBe(
      '../adr/0001-a.md: warning [decision] "diagrams" names gone.mmd, which is not a diagram file. Paths are relative to the diagrams directory.',
    );
  });
});
