import type { Manifest, ManifestElement } from '@archtrail/core';
import { describe, expect, it } from 'vitest';
import {
  buildHubIndex,
  catalog,
  diagramLink,
  fetchManifest,
  HubConfigError,
  type HubSystem,
  ManifestError,
  neighbours,
  parseHubConfig,
  readManifest,
  searchHub,
  searchRecords,
} from '../src/index.js';

function manifest(parts: Partial<Manifest> & { title: string }): Manifest {
  return {
    $schema: 'x',
    schemaVersion: 1,
    generator: { name: 'archtrail', version: '0.5.0' },
    generatedAt: '2026-12-07T10:00:00.000Z',
    diagrams: [],
    ...parts,
  };
}

const element = (label: string, extra: Partial<ManifestElement> = {}): ManifestElement => ({
  key: label.toLowerCase().replaceAll(' ', '-'),
  label,
  kind: 'container',
  diagrams: [{ id: 'context', line: 3 }],
  ...extra,
});

const diagram = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: id[0]?.toUpperCase() + id.slice(1),
  format: 'mermaid' as const,
  path: `${id}.mmd`,
  category: 'general',
  page: `d/${id}.html`,
  ...extra,
});

const payments = manifest({
  title: 'Payments Architecture',
  repository: { url: 'https://github.com/acme/payments', commit: 'abc123', directory: 'docs/arch' },
  system: {
    name: 'Payments',
    key: 'payments',
    owner: 'payments-team',
    domain: 'commerce',
    dependsOn: ['Ledger', 'Fraud Check'],
  },
  diagrams: [
    diagram('context', { owner: 'payments-team', domain: 'commerce' }),
    diagram('refund', { owner: 'refunds-team', tags: ['pci'] }),
  ],
  elements: [
    element('Payments API'),
    element('Orders', { kind: 'system', names: ['Order Service'] }),
    element('Stripe', { kind: 'system', technology: 'HTTPS' }),
  ],
  relations: [
    { from: 'payments-api', to: 'stripe', diagrams: [{ id: 'context', line: 5 }] },
    // Orders calls us: drawn here, a dependency of Orders on Payments.
    {
      from: 'orders',
      to: 'payments-api',
      diagrams: [{ id: 'context', line: 6, label: 'charges', technology: 'REST' }],
    },
  ],
  decisions: [
    {
      id: '0001-use-stripe',
      title: 'Use Stripe',
      status: 'accepted',
      path: '0001.md',
      page: 'adr/0001.html',
      diagrams: [],
    },
  ],
});

const orders = manifest({
  title: 'Orders',
  repository: { url: 'https://github.com/acme/order-service' },
  system: { name: 'Order Service', key: 'order-service', owner: 'orders-team' },
  diagrams: [diagram('flow', { domain: 'commerce' })],
  elements: [element('Checkout'), element('Payments', { kind: 'system' }), element('Stripe')],
  relations: [{ from: 'checkout', to: 'payments', diagrams: [{ id: 'flow', line: 2 }] }],
});

// No system declared: named after its repository.
const ledger = manifest({
  title: 'Ledger docs',
  repository: { url: 'https://github.com/acme/ledger/' },
});

describe('parseHubConfig', () => {
  it('reads repositories and manifest URLs', () => {
    expect(
      parseHubConfig(`title: Acme
repositories:
  - acme/payments
  - repository: acme/orders
    ref: main
    source: docs/architecture
    site: https://acme.github.io/orders
  - url: https://acme.github.io/shop/architecture.json
`),
    ).toEqual({
      title: 'Acme',
      sources: [
        { kind: 'repository', repository: 'acme/payments' },
        {
          kind: 'repository',
          repository: 'acme/orders',
          ref: 'main',
          source: 'docs/architecture',
          site: 'https://acme.github.io/orders/',
        },
        {
          kind: 'url',
          url: 'https://acme.github.io/shop/architecture.json',
          site: 'https://acme.github.io/shop/',
        },
      ],
    });
  });

  it('lists every problem at once', () => {
    let error: unknown;
    try {
      parseHubConfig(`titel: x
repositories:
  - not a repo
  - url: ftp://x/architecture.json
  - repository: a/b
    url: https://x/architecture.json
  - url: https://x/a.json
    ref: main
  - a/b
  - A/B
  - repository: c/d
    colour: red
  - 3
`);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(HubConfigError);
    expect((error as HubConfigError).problems).toEqual([
      'Unknown key "titel". Known keys: title, repositories.',
      'repositories[0].repository must be owner/name, got "not a repo".',
      'repositories[1].url must be an http(s) URL.',
      'repositories[2] needs exactly one of repository and url.',
      'repositories[3]: ref and source apply to repositories, not to manifest URLs.',
      'repositories[5]: a/b is listed twice.',
      'repositories[6]: unknown key "colour". Known keys: repository, url, ref, source, site.',
      'repositories[7] must be owner/name, or a mapping with repository or url.',
    ]);
  });

  it('needs at least one repository and valid YAML', () => {
    expect(() => parseHubConfig('title: x')).toThrow(/"repositories" must list/);
    expect(() => parseHubConfig('repositories: [')).toThrow(/Invalid YAML/);
    expect(() => parseHubConfig('- a')).toThrow(/Expected a mapping/);
  });
});

describe('readManifest and fetchManifest', () => {
  it('accepts manifests of schema version 1 and rejects others', () => {
    expect(readManifest(JSON.parse(JSON.stringify(payments))).title).toBe('Payments Architecture');
    expect(() => readManifest({ ...payments, schemaVersion: 2 })).toThrow(
      /Unsupported schemaVersion 2/,
    );
    expect(() => readManifest([])).toThrow(ManifestError);
    expect(() => readManifest({ ...payments, diagrams: [{ id: 'x' }] })).toThrow(/"diagrams"/);
    expect(() => readManifest({ ...payments, elements: {} })).toThrow(/"elements" must be a list/);
    expect(() => readManifest({ ...payments, system: { name: 'x' } })).toThrow(/"system"/);
    expect(() => readManifest({ ...payments, title: 3 })).toThrow(/"title"/);
  });

  it('drops links that are not http(s) or not paths, so a manifest cannot run script', () => {
    const hostile = readManifest({
      ...JSON.parse(JSON.stringify(payments)),
      repository: { url: 'javascript:alert(1)', commit: 'abc' },
      diagrams: [{ ...diagram('x'), page: 'javascript:alert(2)' }],
      decisions: [
        { id: 'adr-1', title: 'A', page: '//evil.example/x', diagrams: [], elements: [] },
      ],
    });
    expect(hostile.repository).toEqual({ commit: 'abc' });
    expect(hostile.diagrams[0]?.page).toBe('index.html');
    expect(hostile.decisions?.[0]?.page).toBe('decisions.html');
    const system = { repository: { url: 'javascript:alert(1)' } } as unknown as HubSystem;
    expect(diagramLink(system, diagram('x') as never)).toBeUndefined();
  });

  it('reads what a newer archtrail may write: new fields, formats and kinds', () => {
    const newer = readManifest({
      ...JSON.parse(JSON.stringify(payments)),
      futureField: { anything: true },
      diagrams: [{ id: 'd', title: 'D', path: 'd.drawio', page: 'd/d.html', format: 'drawio' }],
      elements: [
        { key: 'api', label: 'API', kind: 'service', diagrams: [{ id: 'd', line: 1 }] },
        { key: 'db', label: 'DB', kind: 'database', diagrams: [{ id: 'd', line: 2 }] },
      ],
    });
    expect(newer.diagrams[0]?.format).toBe('drawio');
    expect(newer.elements?.map((element) => element.kind)).toEqual(['element', 'database']);
  });

  it('downloads a manifest, with headers, and explains failures', async () => {
    const seen: [string, RequestInit | undefined][] = [];
    const fake = (body: string, status = 200) =>
      (async (url: string, init?: RequestInit) => {
        seen.push([url, init]);
        return new Response(body, { status });
      }) as typeof fetch;

    const got = await fetchManifest('https://x/architecture.json', {
      fetch: fake(JSON.stringify(orders)),
      headers: { Authorization: 'Bearer t' },
    });
    expect(got.system?.name).toBe('Order Service');
    expect(seen[0]?.[1]?.headers).toEqual({
      Accept: 'application/json',
      Authorization: 'Bearer t',
    });

    await expect(fetchManifest('https://x/a.json', { fetch: fake('nope', 404) })).rejects.toThrow(
      'https://x/a.json answered HTTP 404.',
    );
    await expect(fetchManifest('https://x/a.json', { fetch: fake('<html>') })).rejects.toThrow(
      'did not return JSON',
    );
    const failing = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    await expect(fetchManifest('https://x/a.json', { fetch: failing })).rejects.toThrow(
      'Cannot reach https://x/a.json: ECONNREFUSED',
    );
  });
});

describe('buildHubIndex', () => {
  const index = buildHubIndex(
    [
      { source: 'acme/payments', manifest: payments },
      {
        source: 'https://acme.github.io/orders/architecture.json',
        manifest: orders,
        site: 'https://acme.github.io/orders/',
      },
      { source: 'acme/ledger', manifest: ledger },
    ],
    { title: 'Acme' },
  );

  it('describes one system per repository', () => {
    expect(index.title).toBe('Acme');
    expect(index.systems.map((s) => [s.key, s.name, s.owners, s.domains, s.counts])).toEqual([
      ['ledger', 'ledger', [], [], { diagrams: 0, elements: 0, relations: 0, decisions: 0 }],
      [
        'order-service',
        'Order Service',
        ['orders-team'],
        ['commerce'],
        { diagrams: 1, elements: 3, relations: 1, decisions: 0 },
      ],
      [
        'payments',
        'Payments',
        ['payments-team', 'refunds-team'],
        ['commerce'],
        { diagrams: 2, elements: 3, relations: 2, decisions: 1 },
      ],
    ]);
  });

  it('links systems through drawn arrows in either repository, and declared dependencies', () => {
    expect(index.edges.map((e) => [e.from, e.to, e.evidence])).toEqual([
      [
        'order-service',
        'payments',
        [
          // Drawn in Payments, with Orders known there under another name.
          {
            kind: 'drawn',
            system: 'payments',
            diagram: 'context',
            line: 6,
            from: 'orders',
            to: 'payments-api',
            label: 'charges',
            technology: 'REST',
          },
          {
            kind: 'drawn',
            system: 'order-service',
            diagram: 'flow',
            line: 2,
            from: 'checkout',
            to: 'payments',
          },
        ],
      ],
      ['payments', 'ledger', [{ kind: 'declared', system: 'payments' }]],
    ]);
    expect(index.systems.find((s) => s.key === 'payments')?.unresolved).toEqual(['Fraud Check']);
    expect(neighbours(index, 'payments')).toEqual({
      dependsOn: [index.edges[1]],
      usedBy: [index.edges[0]],
    });
  });

  it('merges elements across repositories', () => {
    const stripe = index.elements.find((e) => e.key === 'stripe');
    expect(stripe).toEqual({
      key: 'stripe',
      label: 'Stripe',
      kind: 'system',
      technology: 'HTTPS',
      usedBy: [
        { system: 'order-service', diagrams: ['context'] },
        { system: 'payments', diagrams: ['context'] },
      ],
    });
    expect(index.elements.find((e) => e.key === 'orders')?.system).toBe('order-service');
  });

  it('does not count replies in sequence diagrams as dependencies', () => {
    const withReply = manifest({
      title: 'Shop',
      system: { name: 'Shop', key: 'shop' },
      elements: [element('Web'), element('Payments')],
      relations: [
        { from: 'web', to: 'payments', diagrams: [{ id: 'seq', line: 2 }] },
        { from: 'payments', to: 'web', diagrams: [{ id: 'seq', line: 3, reply: true }] },
      ],
    });
    const payments = manifest({ title: 'Payments', system: { name: 'Payments', key: 'payments' } });
    const replies = buildHubIndex([
      { source: 'a/shop', manifest: withReply },
      { source: 'a/payments', manifest: payments },
    ]);
    expect(replies.edges.map((e) => `${e.from}→${e.to}`)).toEqual(['shop→payments']);
  });

  it('keeps two repositories declaring the same system apart, with a warning', () => {
    const twice = buildHubIndex([
      { source: 'a/one', manifest: orders },
      { source: 'a/two', manifest: orders },
      { source: 'a/three', manifest: orders },
    ]);
    expect(twice.title).toBe('Architecture Hub');
    expect(twice.systems.map((s) => s.key)).toEqual([
      'order-service',
      'order-service-2',
      'order-service-3',
    ]);
    expect(twice.issues[0]).toMatchObject({ severity: 'warning', source: 'a/two' });
    expect(twice.issues[0]?.message).toContain('Kept as order-service-2');
  });

  it('falls back to the title for a manifest without a repository', () => {
    const only = buildHubIndex([{ source: 'x', manifest: manifest({ title: 'Lonely Docs' }) }], {
      issues: [{ severity: 'error', source: 'y', message: 'unreachable' }],
    });
    expect(only.systems[0]?.key).toBe('lonely-docs');
    expect(only.issues).toHaveLength(1);
  });

  it('links diagrams to the published site, else to the file at the commit', () => {
    const [ledgerSystem, orderSystem, paymentSystem] = index.systems as [
      HubSystem,
      HubSystem,
      HubSystem,
    ];
    expect(diagramLink(orderSystem, diagram('flow'))).toBe(
      'https://acme.github.io/orders/d/flow.html',
    );
    expect(diagramLink(paymentSystem, diagram('context'))).toBe(
      'https://github.com/acme/payments/blob/abc123/docs/arch/context.mmd',
    );
    expect(diagramLink(ledgerSystem, diagram('x', { path: 'a b/x.md' }))).toBe(
      'https://github.com/acme/ledger/blob/HEAD/a%20b/x.md',
    );
    expect(diagramLink({ ...ledgerSystem, repository: {} }, diagram('x'))).toBe(undefined);
  });

  it('groups systems by owner and by domain', () => {
    expect(catalog(index, 'owner')).toEqual([
      { name: 'orders-team', systems: ['order-service'], diagrams: 0 },
      { name: 'payments-team', systems: ['payments'], diagrams: 1 },
      { name: 'refunds-team', systems: ['payments'], diagrams: 1 },
    ]);
    expect(catalog(index, 'domain')).toEqual([
      { name: 'commerce', systems: ['order-service', 'payments'], diagrams: 2 },
    ]);
  });
});

describe('search', () => {
  const index = buildHubIndex([
    { source: 'acme/payments', manifest: payments },
    { source: 'acme/orders', manifest: orders },
  ]);
  const records = searchRecords(index);

  it('finds systems, diagrams, elements and decisions', () => {
    expect(searchHub(records, 'pay').map((r) => [r.kind, r.id, r.system])).toEqual([
      ['system', 'payments', 'payments'],
      ['element', 'payments', 'payments'],
      ['element', 'payments-api', 'payments'],
      ['diagram', 'context', 'payments'],
      ['diagram', 'refund', 'payments'],
      ['decision', '0001-use-stripe', 'payments'],
    ]);
  });

  it('needs every word, matches other names, and filters by kind', () => {
    expect(searchHub(records, 'stripe accepted').map((r) => r.id)).toEqual(['0001-use-stripe']);
    expect(searchHub(records, 'order service', { kind: 'element' }).map((r) => r.id)).toEqual([
      'orders',
    ]);
    expect(searchHub(records, 'pci').map((r) => r.id)).toEqual(['refund']);
    expect(searchHub(records, '   ')).toEqual([]);
    expect(searchHub(records, 'pay', { limit: 2 })).toHaveLength(2);
  });
});
