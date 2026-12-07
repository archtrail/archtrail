import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createManifest,
  discoverProject,
  discoverProjectAtRevision,
  parseBackstageCatalog,
} from '../src/index.js';

let root: string;

async function write(relPath: string, content: string): Promise<void> {
  const file = join(root, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-system-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const CATALOG = `apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: payments-service
  title: Payments
  description: Takes card payments
  tags: [pci, java]
spec:
  type: service
  owner: group:default/payments-team
  system: commerce
  dependsOn:
    - component:default/orders
    - resource:ledger-db
---
apiVersion: backstage.io/v1alpha1
kind: API
metadata:
  name: payments-api
`;

describe('parseBackstageCatalog', () => {
  it('reads name, owner, domain, tags and dependencies of a component', () => {
    const issues: string[] = [];
    expect(parseBackstageCatalog(CATALOG, (m) => issues.push(m))).toEqual({
      name: 'Payments',
      description: 'Takes card payments',
      owner: 'payments-team',
      domain: 'commerce',
      tags: ['pci', 'java'],
      dependsOn: ['orders', 'ledger-db'],
    });
    expect(issues).toEqual([]);
  });

  it('prefers a System entity, whose domain is spec.domain', () => {
    const yaml = `kind: Component\nmetadata: {name: web}\n---\nkind: System\nmetadata: {name: shop}\nspec: {owner: user:alice, domain: retail}\n`;
    expect(parseBackstageCatalog(yaml, () => {})).toEqual({
      name: 'shop',
      owner: 'alice',
      domain: 'retail',
    });
  });

  it('returns nothing without a system or component, and reports bad files', () => {
    const issues: string[] = [];
    expect(parseBackstageCatalog('kind: Group\nmetadata: {name: team}\n', () => {})).toBe(
      undefined,
    );
    expect(parseBackstageCatalog('kind: [', (m) => issues.push(m))).toBe(undefined);
    expect(parseBackstageCatalog('kind: System\nmetadata: {}\n', (m) => issues.push(m))).toBe(
      undefined,
    );
    expect(issues).toHaveLength(2);
    expect(issues[1]).toBe('The System entity has no metadata.name.');
  });
});

describe('system identity', () => {
  it('reads system: from the root architecture.yml, with the root owner and domain', async () => {
    await write(
      'architecture.yml',
      'owner: payments-team\ndomain: payments\nsystem:\n  name: Payments\n  description: Card payments\n  dependsOn: [Orders]\n',
    );
    await write('flow.mmd', 'flowchart TD\n  A --> B');
    const { system, issues } = await discoverProject(root);
    expect(issues).toEqual([]);
    expect(system).toEqual({
      name: 'Payments',
      key: 'payments',
      description: 'Card payments',
      owner: 'payments-team',
      domain: 'payments',
      dependsOn: ['Orders'],
    });
  });

  it('takes a plain name, and has no system when nothing names one', async () => {
    await write('flow.mmd', 'flowchart TD');
    expect((await discoverProject(root)).system).toBe(undefined);
    await write('architecture.yml', 'system: Order Service\n');
    expect((await discoverProject(root)).system).toEqual({
      name: 'Order Service',
      key: 'order-service',
    });
  });

  it('reports system: below the root and invalid fields', async () => {
    await write('architecture.yml', 'system:\n  name: Shop\n  colour: red\n  tags: 3\n');
    await write('sub/architecture.yml', 'system: Other\n');
    await write('sub/flow.mmd', 'flowchart TD');
    const { system, issues } = await discoverProject(root);
    expect(system).toEqual({ name: 'Shop', key: 'shop' });
    expect(issues.map((issue) => `${issue.path}: ${issue.message}`)).toEqual([
      'architecture.yml: Unknown key "system.colour". Known keys: name, description, owner, domain, tags, dependsOn.',
      'architecture.yml: "system.tags" must be a list of non-empty strings.',
      'sub/architecture.yml: "system" belongs in the architecture.yml at the root of the diagrams directory.',
    ]);
  });

  it('reads Backstage at the repository root: system, and owner and domain defaults', async () => {
    git('init', '-q');
    await write('catalog-info.yaml', CATALOG);
    await write('docs/architecture/flow.mmd', 'flowchart TD');
    await write('docs/architecture/team/architecture.yml', 'owner: refunds-team\n');
    await write('docs/architecture/team/refund.mmd', 'flowchart TD');
    await write('docs/architecture/architecture.yml', 'system:\n  description: Ours wins\n');

    const project = await discoverProject(join(root, 'docs/architecture'));
    expect(project.system).toEqual({
      name: 'Payments',
      key: 'payments',
      description: 'Ours wins',
      owner: 'payments-team',
      domain: 'commerce',
      tags: ['pci', 'java'],
      dependsOn: ['orders', 'ledger-db'],
    });
    expect(Object.fromEntries(project.diagrams.map((d) => [d.path, d.metadata]))).toEqual({
      'flow.mmd': { owner: 'payments-team', domain: 'commerce' },
      'team/refund.mmd': { owner: 'refunds-team', domain: 'commerce' },
    });
    // Without Backstage, nothing names the system: a description alone is not one.
    const without = await discoverProject(join(root, 'docs/architecture'), { backstage: false });
    expect(without.system).toBe(undefined);
  });

  it('wins over CODEOWNERS, and is read at a revision too', async () => {
    git('init', '-q');
    await write('.github/CODEOWNERS', '* @org/everyone\n');
    await write(
      'catalog-info.yaml',
      'kind: System\nmetadata: {name: shop}\nspec: {owner: shop-team}\n',
    );
    await write('docs/flow.mmd', 'flowchart TD');
    git('add', '.');
    git('commit', '-q', '-m', 'initial');

    const now = await discoverProject(join(root, 'docs'));
    expect(now.diagrams[0]?.metadata).toEqual({ owner: 'shop-team' });
    const then = await discoverProjectAtRevision(join(root, 'docs'), 'HEAD');
    expect(then.system).toEqual({ name: 'shop', key: 'shop', owner: 'shop-team' });
    expect(then.diagrams[0]?.metadata).toEqual({ owner: 'shop-team' });
  });

  it('warns about a broken catalog file', async () => {
    git('init', '-q');
    await write('catalog-info.yaml', 'kind: [');
    await write('docs/flow.mmd', 'flowchart TD');
    const { issues, system } = await discoverProject(join(root, 'docs'));
    expect(system).toBe(undefined);
    expect(issues).toMatchObject([
      { severity: 'warning', rule: 'backstage', path: '../catalog-info.yaml' },
    ]);
  });

  it('is written to the manifest', () => {
    const manifest = createManifest({
      diagrams: [],
      title: 't',
      generatorVersion: '1',
      system: { name: 'Shop', key: 'shop' },
    });
    expect(manifest.system).toEqual({ name: 'Shop', key: 'shop' });
  });
});
