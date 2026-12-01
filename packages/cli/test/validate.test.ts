import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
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

const write = async (relPath: string, content: string) => {
  await mkdir(join(cwd, 'docs/architecture', relPath, '..'), { recursive: true });
  await writeFile(join(cwd, 'docs/architecture', relPath), content);
};

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'archtrail-validate-'));
  out = [];
  err = [];
  await write('flow.mmd', 'flowchart TD\n  A-->B\n');
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('validate', () => {
  it('passes valid diagrams', async () => {
    expect(await main(['validate'], io())).toBe(0);
    expect(out).toEqual(['✓ 0 errors, 0 warnings in 1 diagram']);
  });

  it('fails on errors and lists every issue by path', async () => {
    await write('b/broken.puml', '@startuml\nA -> B\n');
    await write('a/typo.mmd', 'flowchat TD\n  A-->B\n');

    expect(await main(['validate'], io())).toBe(1);
    expect(out[0]).toMatch(/^a\/typo\.mmd: warning \[mermaid-type\] /);
    expect(out[1]).toBe('b/broken.puml: error [plantuml-markers] @startuml has no @enduml.');
    expect(out[2]).toBe('✗ 1 error, 1 warning in 3 diagrams');
    expect(err.some((line) => line.includes('PlantUML syntax was not checked'))).toBe(true);
  });

  it('passes with warnings, and fails on them with --strict', async () => {
    await write('typo.mmd', 'flowchat TD\n  A-->B\n');
    expect(await main(['validate'], io())).toBe(0);
    expect(await main(['validate', '--strict'], io())).toBe(1);
  });

  it('prints JSON with --json', async () => {
    await write('typo.mmd', 'flowchat TD\n  A-->B\n');
    expect(await main(['validate', '--json'], io())).toBe(0);
    const result = JSON.parse(out.join('\n'));
    expect(result).toMatchObject({ valid: true, diagrams: 2, errors: 0, warnings: 1 });
    expect(result.issues[0]).toMatchObject({ rule: 'mermaid-type', path: 'typo.mmd' });
  });

  it('renders PlantUML to find syntax errors when a renderer is configured', async () => {
    await write('seq.puml', '@startuml\nA -> B\n@enduml\n');
    await write('broken.puml', '@startuml\nA -> B\n'); // fails structurally, not rendered again
    const env = { PLANTUML_SERVER: 'http://127.0.0.1:9' }; // unreachable: every render fails

    expect(await main(['validate', '--json'], io(env))).toBe(1);
    const result = JSON.parse(out.join('\n'));
    expect(result.rendered).toBe(1);
    expect(result.issues.map((i: { path: string; rule: string }) => `${i.path} ${i.rule}`)).toEqual(
      ['broken.puml plantuml-markers', 'seq.puml plantuml-render'],
    );
  });

  const jar = process.env.PLANTUML_JAR;
  it.runIf(jar)(
    'reports PlantUML syntax errors with a real plantuml.jar',
    async () => {
      await write('bad.puml', '@startuml\nA -> B : ok\nthis is not plantuml ((\n@enduml\n');
      expect(await main(['validate', '--plantuml-jar', jar ?? ''], io())).toBe(1);
      expect(out.some((line) => line.startsWith('bad.puml: error [plantuml-render]'))).toBe(true);
    },
    30_000,
  );

  it('checks metadata: invalid files, and required fields from the config file', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'metadata:\n  required: [owner]\n');
    await write('architecture.yml', 'teem: typo\n');
    await write('payments/architecture.yml', 'owner: payments-team\n');
    await write('payments/pay.mmd', 'flowchart TD\n  A-->B\n');

    expect(await main(['validate'], io())).toBe(1);
    expect(out).toEqual([
      'architecture.yml: error [metadata] Unknown key "teem". Known keys: owner, domain, tags.',
      'flow.mmd: error [missing-metadata] No owner. Set it in an architecture.yml file or, for Markdown, in the front matter.',
      '✗ 2 errors, 0 warnings in 2 diagrams',
    ]);
  });

  it('only warns about invalid metadata when building', async () => {
    await write('architecture.yml', 'teem: typo\n');
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(err).toContain(
      'warning: architecture.yml: Unknown key "teem". Known keys: owner, domain, tags.',
    );
  });

  it('shows help', async () => {
    expect(await main(['validate', '--help'], io())).toBe(0);
    expect(out[0]).toContain('Usage: archtrail validate');
  });
});
