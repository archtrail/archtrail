import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, main } from '../src/index.js';
import { lineInCode } from '../src/validate.js';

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
    expect(out[0]).toMatch(/^a\/typo\.mmd:1: warning \[mermaid-type\] /);
    expect(out[1]).toBe('b/broken.puml:1: error [plantuml-markers] @startuml has no @enduml.');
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
    expect(result).toMatchObject({ valid: true, diagrams: 2, errors: 0, warnings: 1, notes: 0 });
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

  it('still checks the syntax of diagrams that only miss required metadata', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'metadata:\n  required: [owner]\n');
    await write('seq.puml', '@startuml\nA -> B\n@enduml\n');
    const env = { PLANTUML_SERVER: 'http://127.0.0.1:9' }; // unreachable: every render fails

    expect(await main(['validate', '--json', '--no-mermaid'], io(env))).toBe(1);
    const result = JSON.parse(out.join('\n'));
    expect(result.rendered).toBe(1);
    expect(
      result.issues
        .filter((i: { path: string }) => i.path === 'seq.puml')
        .map((i: { rule: string }) => i.rule),
    ).toEqual(['missing-metadata', 'plantuml-render']);
  });

  it('finds the line in the error messages of PlantUML, Mermaid and D2', () => {
    expect(lineInCode('PlantUML syntax error on line 3: Syntax Error?')).toBe(3);
    expect(lineInCode('Mermaid: Parse error on line 2:\n...> b[Pay')).toBe(2);
    const d2 = 'D2 failed (exit code 1): err: failed to compile -: -:4:9: maps must be terminated';
    expect(lineInCode(d2)).toBe(4);
    expect(lineInCode('PlantUML failed (exit code 1): no error output')).toBeUndefined();
  });

  const jar = process.env.PLANTUML_JAR;
  it.runIf(jar)(
    'reports PlantUML syntax errors with a real plantuml.jar',
    async () => {
      await write('bad.puml', '@startuml\nA -> B : ok\nthis is not plantuml ((\n@enduml\n');
      expect(await main(['validate', '--plantuml-jar', jar ?? ''], io())).toBe(1);
      // Joined, so a failure shows the whole output instead of an array cut short.
      expect(out.join('\n')).toContain(
        'bad.puml:3: error [plantuml-render] PlantUML syntax error on line 3: Syntax Error? (Assumed diagram type: sequence)',
      );
    },
    // A JVM and a browser start here; on a busy CI runner that alone can take 20s.
    60_000,
  );

  it('checks metadata: invalid files, and required fields from the config file', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'metadata:\n  required: [owner]\n');
    await write('architecture.yml', 'teem: typo\n');
    await write('payments/architecture.yml', 'owner: payments-team\n');
    await write('payments/pay.mmd', 'flowchart TD\n  A-->B\n');

    expect(await main(['validate'], io())).toBe(1);
    expect(out).toEqual([
      'architecture.yml: error [metadata] Unknown key "teem". Known keys: owner, domain, tags, diagrams, elements, system.',
      'flow.mmd:1: error [missing-metadata] No owner. Set it in an architecture.yml file or, for Markdown, in the front matter.',
      '✗ 2 errors, 0 warnings in 2 diagrams',
    ]);
  });

  it('only warns about invalid metadata when building', async () => {
    await write('architecture.yml', 'teem: typo\n');
    expect(await main(['build', '--no-history'], io())).toBe(0);
    expect(err).toContain(
      'warning: architecture.yml: Unknown key "teem". Known keys: owner, domain, tags, diagrams, elements, system.',
    );
  });

  it('reports issues as GitHub annotations with --format github', async () => {
    await write('payments/README.md', '# Pay\n\n```plantuml\n@startuml\nA -> B\n```\n');
    const env = { GITHUB_WORKSPACE: cwd };

    expect(await main(['validate', '--format', 'github'], io(env))).toBe(1);
    expect(out).toEqual([
      '::error file=docs/architecture/payments/README.md,line=4,title=archtrail plantuml-markers::@startuml has no @enduml.',
      '✗ 1 error, 0 warnings in 2 diagrams',
    ]);
  });

  it('escapes annotation messages and properties', async () => {
    await write('a,b.mmd', 'flowchat TD\n');
    expect(await main(['validate', '-f', 'github'], io())).toBe(0);
    expect(out[0]).toMatch(
      /^::warning file=docs\/architecture\/a%2Cb\.mmd,line=1,title=archtrail mermaid-type::/,
    );
  });

  it('reports look-alike element names, unless architecture.yml declares them distinct', async () => {
    await write('a.mmd', 'flowchart LR\n  pay[Payment Service] --> db[(Orders DB)]\n');
    await write('b.mmd', 'flowchart LR\n  pay[Payment Servce]\n');
    expect(await main(['validate', '--strict'], io())).toBe(1);
    expect(out[0]).toMatch(/^b\.mmd:2: warning \[similar-elements\] "Payment Servce" looks like/);

    out = [];
    await write(
      'architecture.yml',
      'elements:\n  distinct:\n    - [Payment Service, Payment Servce]\n',
    );
    expect(await main(['validate', '--strict'], io())).toBe(0);
    expect(out).toEqual(['✓ 0 errors, 0 warnings in 3 diagrams']);
  });

  it('notes diagrams without a model, without failing', async () => {
    await write('plan.mmd', 'gantt\n  title Plan\n');
    const env = { GITHUB_WORKSPACE: cwd };
    expect(await main(['validate', '--strict', '-f', 'github'], io(env))).toBe(0);
    expect(out).toEqual([
      '::notice file=docs/architecture/plan.mmd,line=1,title=archtrail model-unsupported::No model: Mermaid "gantt" diagrams are outside the supported syntax subset (flowchart, sequenceDiagram, architecture-beta). The diagram still renders.',
      '✓ 0 errors, 0 warnings, 1 note in 2 diagrams',
    ]);
  });

  it('rejects unknown and contradicting formats', async () => {
    expect(await main(['validate', '--format', 'xml'], io())).toBe(2);
    expect(err.at(-1)).toContain('Unknown format "xml"');
    expect(await main(['validate', '--json', '--format', 'github'], io())).toBe(2);
  });

  it('writes a job summary in GitHub Actions', async () => {
    await write('typo.mmd', 'flowchat TD\n  A-->B\n');
    const summaryFile = join(cwd, 'summary.md');
    await writeFile(summaryFile, '# Earlier step\n\n');
    const env = { GITHUB_STEP_SUMMARY: summaryFile, GITHUB_WORKSPACE: cwd };

    expect(await main(['validate'], io(env))).toBe(0);
    const summary = await readFile(summaryFile, 'utf8');
    expect(summary).toMatch(/^# Earlier step\n\n### archtrail validate\n\n✓ 0 errors, 1 warning/);
    expect(summary).toContain(
      '| ⚠️ warning | `docs/architecture/typo.mmd:1` | `mermaid-type` | Unknown Mermaid diagram type',
    );
  });

  it('never fails because the job summary cannot be written', async () => {
    const env = { GITHUB_STEP_SUMMARY: join(cwd, 'missing-dir', 'summary.md') };
    expect(await main(['validate'], io(env))).toBe(0);
    expect(err.at(-1)).toMatch(/^warning: cannot write the job summary/);
  });

  it('shows help', async () => {
    expect(await main(['validate', '--help'], io())).toBe(0);
    expect(out[0]).toContain('Usage: archtrail validate');
  });
});
