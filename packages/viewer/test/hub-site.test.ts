import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Manifest } from '@archtrail/core';
import { buildHubIndex, type HubInput } from '@archtrail/hub';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calloutSvg, evidenceSummary } from '../src/hub-callout.js';
import { domainOf, layers, layoutPlan, NO_DOMAIN, planSvg } from '../src/hub-plan.js';
import { buildHubSite } from '../src/index.js';

const key = (name: string) => name.toLowerCase().replaceAll(' ', '-');

function input(
  name: string,
  domain: string | undefined,
  arrows: [string, string, string?][] = [],
  extra: Partial<NonNullable<Manifest['system']>> = {},
): HubInput {
  const labels = [
    ...new Set(arrows.flat().filter((x): x is string => x !== undefined && !x.startsWith('#'))),
  ];
  return {
    source: `acme/${key(name)}`,
    manifest: {
      $schema: 'x',
      schemaVersion: 1,
      generator: { name: 'archtrail', version: '0.5.0' },
      generatedAt: '2026-12-07T10:00:00.000Z',
      title: name,
      repository: { url: `https://github.com/acme/${key(name)}`, commit: 'abc1234' },
      system: {
        name,
        key: key(name),
        owner: `${key(name)}-team`,
        ...(domain && { domain }),
        ...extra,
      },
      diagrams: [
        {
          id: 'context',
          title: 'Context',
          format: 'mermaid',
          path: 'docs/context.mmd',
          category: 'docs',
          page: 'd/context.html',
        },
      ],
      elements: labels.map((label) => ({
        key: key(label),
        label,
        kind: 'container',
        diagrams: [{ id: 'context', line: 1 }],
      })),
      relations: arrows.map(([from, to, label], i) => ({
        from: key(from),
        to: key(to),
        diagrams: [{ id: 'context', line: i + 2, ...(label && { label: label.replace('#', '') }) }],
      })),
      decisions: [
        {
          id: '0001-x',
          number: 1,
          title: 'Use <Kafka>',
          status: 'accepted',
          path: '0001.md',
          page: 'adr/0001-x.html',
          diagrams: [],
        },
      ],
    },
  };
}

const index = buildHubIndex(
  [
    input('Storefront', 'commerce', [['Web', 'Orders', '#places']]),
    input('Orders', 'commerce', [['API', 'Payments']]),
    input('Payments', 'commerce', [['API', 'Ledger']], { dependsOn: ['Risk', 'Nowhere'] }),
    input('Ledger', 'finance'),
    input('Risk', 'finance', [['Scorer', 'Ledger']]),
    input('Loose', undefined),
  ],
  { title: 'Acme <Hub>' },
);

describe('plan layout', () => {
  it('puts each system one column right of what depends on it', () => {
    expect(Object.fromEntries(layers(index))).toEqual({
      ledger: 4, // after Payments and after Risk
      loose: 0,
      orders: 1,
      payments: 2,
      risk: 3,
      storefront: 0,
    });
  });

  it('ignores the edge that closes a cycle', () => {
    const cycle = buildHubIndex([
      input('A', 'x', [['A', 'B']]),
      input('B', 'x', [['B', 'C']]),
      input('C', 'x', [['C', 'A']]),
    ]);
    const columns = [...layers(cycle).values()].sort();
    expect(columns).toEqual([0, 1, 2]);
    expect(planSvg(cycle).value).toContain('V'); // the back edge is routed below
  });

  it('draws one lane per domain, systems without a domain last', () => {
    const plan = layoutPlan(index);
    expect(plan.lanes.map((lane) => [lane.name, lane.systems])).toEqual([
      ['commerce', 3],
      ['finance', 2],
      [NO_DOMAIN, 1],
    ]);
    // biome-ignore lint/style/noNonNullAssertion: the fixture has a system keyed loose
    expect(domainOf(index.systems.find((s) => s.key === 'loose')!)).toBe(NO_DOMAIN);
  });

  it('links every system and marks declared-only edges', () => {
    const svg = planSvg(index).value;
    expect(svg).toContain('href="s/payments.html"');
    expect(svg.match(/<path class="plan-edge/g)).toHaveLength(index.edges.length);
    expect(svg).toContain('class="plan-edge is-declared" data-from="payments" data-to="risk"');
    expect(svg).not.toContain('<Hub>');
  });

  it('keeps its links reachable by screen readers', () => {
    // role="img" would hide the links inside the drawing.
    expect(planSvg(index).value).toContain('<svg class="plan"');
    expect(planSvg(index).value).not.toContain('role="img"');
    expect(calloutSvg(index, 'payments').value).toContain('role="group"');
  });
});

describe('callout', () => {
  it('shows callers left, dependencies right, with evidence', () => {
    const svg = calloutSvg(index, 'payments').value;
    expect(svg).toContain('href="../s/orders.html"');
    expect(svg).toContain('href="../s/ledger.html"');
    expect(svg).toContain('context.mmd:2');
    expect(svg).toContain('dependsOn');
    expect(calloutSvg(index, 'loose').value.match(/Nothing in the hub/g)).toHaveLength(2);
    expect(calloutSvg(index, 'missing').value).toBe('');
  });

  it('summarizes evidence', () => {
    const edge = index.edges.find((e) => e.from === 'storefront');
    expect(edge && evidenceSummary(edge, index)).toEqual({
      what: 'places',
      where: 'context.mmd:2',
    });
  });
});

describe('buildHubSite', () => {
  let out: string;
  beforeEach(async () => {
    out = await mkdtemp(join(tmpdir(), 'archtrail-hub-site-'));
  });
  afterEach(async () => {
    await rm(out, { recursive: true, force: true });
  });

  it('writes the plan, a page per system, owners, search, hub.json and the manifests', async () => {
    const result = await buildHubSite({
      index,
      outDir: out,
      generatorVersion: '0.5.0',
      generatedAt: new Date('2026-12-07T12:00:00Z'),
    });
    expect(result).toEqual({ systems: 6, edges: 5 });

    const home = await readFile(join(out, 'index.html'), 'utf8');
    expect(home).toContain('<title>Acme &lt;Hub&gt;</title>');
    expect(home).toContain('class="plan"');
    expect(home).toContain('assets/hub.js');
    expect(home).toContain('6 systems · 5 dependencies · 3 domains');

    const payments = await readFile(join(out, 's', 'payments.html'), 'utf8');
    expect(payments).toContain('Not in the hub');
    expect(payments).toContain('Nowhere');
    expect(payments).toContain('https://github.com/acme/orders/blob/abc1234/docs/context.mmd');
    expect(payments).toContain('Use &lt;Kafka&gt;');

    const search = await readFile(join(out, 'search.html'), 'utf8');
    const json = /<script type="application\/json" id="hub-records">(.*?)<\/script>/s.exec(
      search,
    )?.[1];
    expect(json).not.toContain('<');
    const records = JSON.parse(json ?? '[]');
    expect(records.find((r: { t: string }) => r.t === 'Payments')).toMatchObject({
      k: 'system',
      h: 's/payments.html',
    });

    const owners = await readFile(join(out, 'owners.html'), 'utf8');
    expect(owners).toContain('payments-team');

    const hub = JSON.parse(await readFile(join(out, 'hub.json'), 'utf8'));
    expect(hub).toMatchObject({
      schemaVersion: 1,
      generator: { version: '0.5.0' },
      generatedAt: '2026-12-07T12:00:00.000Z',
    });
    expect(hub.systems[0]).toMatchObject({ manifest: 'm/ledger.json', page: 's/ledger.html' });
    expect(hub.systems[0].counts).toBeDefined();
    const manifest = JSON.parse(await readFile(join(out, 'm', 'payments.json'), 'utf8'));
    expect(manifest.system.key).toBe('payments');
    await readFile(join(out, 'assets', 'hub.js'), 'utf8');
  });

  it('shows collection problems and an empty hub', async () => {
    const empty = buildHubIndex([], {
      issues: [{ severity: 'error', source: 'acme/x', message: 'not found' }],
    });
    await buildHubSite({ index: empty, outDir: out });
    const home = await readFile(join(out, 'index.html'), 'utf8');
    expect(home).toContain('1 problem while collecting');
    expect(home).toContain('No systems yet');
    await expect(buildHubSite({ index: empty, outDir: out, themeColor: 'red' })).rejects.toThrow(
      /theme colour/,
    );
  });
});
