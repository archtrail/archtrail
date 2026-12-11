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

    expect(out.slice(0, 8)).toEqual([
      '  create  docs/architecture/overview.md',
      '  create  archtrail.config.yml',
      '  create  .github/workflows/architecture.yml',
      '  create  .github/workflows/architecture-diff.yml',
      '  create  .github/workflows/architecture-comment.yml',
      '  create  .github/workflows/architecture-cleanup.yml',
      '  create  .github/workflows/architecture-report.yml',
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

    // The pull request comment, split so a fork never gets write access.
    const diff = parseYaml(await read('.github/workflows/architecture-diff.yml'));
    const comment = parseYaml(await read('.github/workflows/architecture-comment.yml'));
    const cleanup = parseYaml(await read('.github/workflows/architecture-cleanup.yml'));
    const report = parseYaml(await read('.github/workflows/architecture-report.yml'));
    expect(diff.permissions).toEqual({ contents: 'read' });
    expect(diff.jobs.diff.steps[1].uses).toBe('archtrail/action@v0');
    expect(comment.on.workflow_run.workflows).toEqual([diff.name]);
    expect(comment.jobs.comment.steps[1].uses).toBe('archtrail/action/comment@v0');
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression, not a template
    expect(comment.concurrency.group).toContain('${{ github.event.workflow_run.head_branch }}');
    expect(cleanup.on).toEqual({ pull_request_target: { types: ['closed'] } });
    expect(cleanup.jobs.cleanup.steps).toEqual([{ uses: 'archtrail/action/cleanup@v0' }]);
    expect(report.on).toEqual({ release: { types: ['published'] } });
  });

  it('leaves out the review workflows with --no-review', async () => {
    expect(await main(['init', '--no-review'], io())).toBe(0);
    expect(out).toContain('  create  .github/workflows/architecture.yml');
    expect(out.join('\n')).not.toContain('architecture-diff.yml');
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

describe('init --hub', () => {
  it('sets up a hub repository: the hub file, its workflow and .gitignore', async () => {
    expect(await main(['init', '--hub', '--title', 'Acme "Hub"'], io())).toBe(0);
    expect(out.slice(0, 3)).toEqual([
      '  create  archtrail.hub.yml',
      '  create  .github/workflows/architecture-hub.yml',
      '  update  .gitignore (_hub/, .archtrail-hub/)',
    ]);
    const hub = parseYaml(await read('archtrail.hub.yml'));
    expect(hub).toEqual({ title: 'Acme "Hub"', repositories: ['archtrail/archtrail'] });

    const workflow = parseYaml(await read('.github/workflows/architecture-hub.yml'));
    expect(Object.keys(workflow.on)).toEqual([
      'schedule',
      'workflow_dispatch',
      'repository_dispatch',
    ]);
    expect(workflow.on.repository_dispatch.types).toEqual(['archtrail-published']);
    const build = workflow.jobs.build.steps.find((s: { name?: string }) => s.name === 'Build hub');
    expect(build.with.args).toBe('hub build --previous .archtrail-hub/hub.json --notify');
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression, not a template
    expect(build.env.ARCHTRAIL_HUB_TOKEN).toBe('${{ secrets.ARCHTRAIL_HUB_TOKEN }}');
    expect(workflow.jobs.deploy.permissions).toEqual({ pages: 'write', 'id-token': 'write' });
    await expect(read('docs/architecture/overview.md')).rejects.toThrow();
  });

  it('leaves the workflow out with --no-workflow', async () => {
    expect(await main(['init', '--hub', '--no-workflow'], io())).toBe(0);
    expect(out[0]).toBe('  create  archtrail.hub.yml');
    await expect(read('.github/workflows/architecture-hub.yml')).rejects.toThrow();
    expect(parseYaml(await read('archtrail.hub.yml')).title).toBe('payments-service Architecture');
  });

  it("tells the hub when a repository's site is published", async () => {
    expect(await main(['init'], io())).toBe(0);
    const workflow = parseYaml(await read('.github/workflows/architecture.yml'));
    const step = workflow.jobs.deploy.steps.at(-1);
    expect(step.if).toBe("vars.ARCHTRAIL_HUB != ''");
    expect(step.env).toEqual({
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression, not a template
      GH_TOKEN: '${{ secrets.ARCHTRAIL_HUB_DISPATCH_TOKEN }}',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression, not a template
      HUB: '${{ vars.ARCHTRAIL_HUB }}',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression, not a template
      REPOSITORY: '${{ github.repository }}',
    });
    // Values reach the shell through the environment, never through expressions in the script.
    expect(step.run).not.toContain('${{');
  });
});

describe('init --agents', () => {
  it('writes the rules for every agent and registers the MCP server', async () => {
    await writeFile(join(cwd, 'archtrail.config.yml'), 'source: docs/arch\ndecisions: docs/adr\n');
    await import('node:fs/promises').then((fs) =>
      fs.mkdir(join(cwd, 'docs/adr'), { recursive: true }),
    );
    expect(await main(['init', '--agents'], io())).toBe(0);
    expect(out.slice(0, 5)).toEqual([
      '  create  AGENTS.md',
      '  create  CLAUDE.md',
      '  create  .github/copilot-instructions.md',
      '  create  .cursor/rules/archtrail.mdc',
      '  create  .mcp.json',
    ]);
    const agents = await read('AGENTS.md');
    expect(agents).toMatch(/^<!-- archtrail:begin -->\n## Architecture diagrams\n/);
    expect(agents).toContain('diagrams in `docs/arch`');
    expect(agents).toContain('add or update a record in `docs/adr`');
    expect(agents.trimEnd().endsWith('<!-- archtrail:end -->')).toBe(true);
    expect(await read('.cursor/rules/archtrail.mdc')).toMatch(
      /^---\ndescription: .*\nglobs:\nalwaysApply: true\n---\n/,
    );
    expect(JSON.parse(await read('.mcp.json'))).toEqual({
      mcpServers: { archtrail: { command: 'archtrail', args: ['mcp'] } },
    });
  });

  it('updates its own section and leaves the rest of each file alone', async () => {
    await writeFile(join(cwd, 'CLAUDE.md'), '# Project\n\nUse pnpm.\n');
    await writeFile(
      join(cwd, 'AGENTS.md'),
      '# Agents\n\n<!-- archtrail:begin -->\nold rules\n<!-- archtrail:end -->\n\n## Tests\n\nRun them.\n',
    );
    await writeFile(join(cwd, '.mcp.json'), '{"mcpServers":{"other":{"command":"x"}}}');
    expect(await main(['init', '--agents', '--source', 'diagrams'], io())).toBe(0);

    const claude = await read('CLAUDE.md');
    expect(claude.startsWith('# Project\n\nUse pnpm.\n\n<!-- archtrail:begin -->\n')).toBe(true);
    const agents = await read('AGENTS.md');
    expect(agents).not.toContain('old rules');
    expect(agents).toMatch(/^# Agents\n\n<!-- archtrail:begin -->\n## Architecture/);
    expect(agents).toMatch(/<!-- archtrail:end -->\n\n## Tests\n\nRun them\.\n$/);
    expect(agents).toContain('diagrams in `diagrams`');
    expect(agents).not.toContain('docs/adr');
    expect(Object.keys(JSON.parse(await read('.mcp.json')).mcpServers)).toEqual([
      'other',
      'archtrail',
    ]);

    out = [];
    expect(await main(['init', '--agents', '--source', 'diagrams'], io())).toBe(0);
    expect(out.slice(0, 5)).toEqual([
      '  keep    AGENTS.md (up to date)',
      '  keep    CLAUDE.md (up to date)',
      '  keep    .github/copilot-instructions.md (up to date)',
      '  skip    .cursor/rules/archtrail.mdc (exists; --force overwrites it)',
      '  keep    .mcp.json (has an archtrail server)',
    ]);
  });

  it('leaves a broken .mcp.json alone, and refuses --hub with --agents', async () => {
    await writeFile(join(cwd, '.mcp.json'), '{ nope');
    expect(await main(['init', '--agents'], io())).toBe(0);
    expect(err).toContain(
      'warning: .mcp.json is not valid JSON: add the archtrail server to it by hand.',
    );
    expect(await read('.mcp.json')).toBe('{ nope');
    expect(await main(['init', '--agents', '--hub'], io())).toBe(2);
  });
});
