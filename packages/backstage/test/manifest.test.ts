import { describe, expect, it } from 'vitest';
import {
  entityArchitecture,
  findElement,
  isArchtrailAvailable,
  type Manifest,
  ManifestError,
  manifestUrl,
  pageUrl,
  readManifest,
  SITE_ANNOTATION,
  toKey,
} from '../src/manifest.js';

const MANIFEST = {
  $schema: 'https://example.com/schema.json',
  schemaVersion: 1,
  generator: { name: 'archtrail', version: '0.5.0' },
  title: 'Payments',
  future: { field: true },
  diagrams: [
    {
      id: 'payments',
      title: 'Payments',
      format: 'plantuml',
      path: 'p.puml',
      category: 'general',
      page: 'd/payments.html',
    },
    {
      id: 'checkout',
      title: 'Checkout',
      format: 'mermaid',
      path: 'c.mmd',
      category: 'general',
      page: 'd/checkout.html',
    },
    {
      id: 'edge',
      title: 'Edge',
      format: 'future-format',
      path: 'e.x',
      category: 'general',
      page: 'd/edge.html',
    },
  ],
  elements: [
    {
      key: 'payment-service',
      label: 'Payment Service',
      kind: 'container',
      technology: 'Go',
      names: ['Payments API'],
      diagrams: [
        { id: 'payments', line: 3 },
        { id: 'checkout', line: 2 },
      ],
    },
    { key: 'ledger', label: 'Ledger', kind: 'database', diagrams: [{ id: 'payments', line: 4 }] },
    { key: 'web', label: 'Web', kind: 'hologram', diagrams: [{ id: 'checkout', line: 1 }] },
    { key: 'cdn', label: 'CDN', kind: 'element', diagrams: [{ id: 'edge', line: 1 }] },
  ],
  relations: [
    {
      from: 'payment-service',
      to: 'ledger',
      diagrams: [{ id: 'payments', line: 5, label: 'writes', technology: 'SQL' }],
    },
    { from: 'web', to: 'payment-service', diagrams: [{ id: 'checkout', line: 3 }] },
    { from: 'web', to: 'cdn', diagrams: [{ id: 'edge', line: 2 }] },
  ],
  decisions: [
    {
      id: 'adr-0001',
      title: 'Use Go',
      page: 'adr/1.html',
      diagrams: [],
      elements: ['payment-service'],
    },
    { id: 'adr-0002', title: 'Edge', page: 'adr/2.html', diagrams: ['edge'] },
    { id: 'adr-0003', title: 'Checkout flow', page: 'adr/3.html', diagrams: ['checkout'] },
  ],
};

const read = (): Manifest => readManifest(structuredClone(MANIFEST));

describe('readManifest', () => {
  it('reads version 1, keeping unknown fields and treating unknown kinds as elements', () => {
    const manifest = read();
    expect(manifest.title).toBe('Payments');
    expect(manifest.elements.find((element) => element.key === 'web')?.kind).toBe('element');
    expect(manifest.diagrams[2]?.format).toBe('future-format');
  });

  it('fills in optional lists', () => {
    const manifest = readManifest({ schemaVersion: 1, title: 'x', diagrams: [] });
    expect(manifest).toMatchObject({ elements: [], relations: [], decisions: [] });
  });

  it('refuses other versions and other files', () => {
    expect(() => readManifest({ ...MANIFEST, schemaVersion: 2 })).toThrow(/schemaVersion 2/);
    expect(() => readManifest({ hello: 'world' })).toThrow(ManifestError);
    expect(() => readManifest(null)).toThrow(/not an architecture.json/);
    expect(() => readManifest([])).toThrow(ManifestError);
  });
});

describe('manifestUrl', () => {
  it('finds architecture.json at the root of a site', () => {
    expect(manifestUrl('https://acme.github.io/payments', '')).toBe(
      'https://acme.github.io/payments/architecture.json',
    );
    expect(manifestUrl(' https://acme.github.io/payments/ ', '')).toBe(
      'https://acme.github.io/payments/architecture.json',
    );
    expect(manifestUrl('https://x.dev/site/architecture.json', '')).toBe(
      'https://x.dev/site/architecture.json',
    );
  });

  it('goes through the Backstage proxy for paths', () => {
    expect(manifestUrl('/archtrail/payments/', 'http://backstage:7007/api/proxy/')).toBe(
      'http://backstage:7007/api/proxy/archtrail/payments/architecture.json',
    );
  });

  it('refuses what it cannot fetch', () => {
    expect(() => manifestUrl('', '')).toThrow(/empty/);
    expect(() => manifestUrl('acme.github.io', '')).toThrow(/site's URL/);
    expect(() => manifestUrl('file:///etc/passwd', '')).toThrow(/http\(s\)/);
    expect(() => manifestUrl('javascript:alert(1)', '')).toThrow(ManifestError);
  });

  it('resolves pages against the manifest', () => {
    expect(pageUrl('https://acme.github.io/p/architecture.json', 'd/x.html')).toBe(
      'https://acme.github.io/p/d/x.html',
    );
  });
});

describe('links from a manifest', () => {
  const base = 'https://acme.github.io/p/architecture.json';

  it('only links http(s) pages, so a manifest cannot run script in Backstage', () => {
    for (const page of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x']) {
      expect(pageUrl(base, page)).toBe('https://acme.github.io/p/');
    }
    expect(pageUrl(base, 'd/x.html')).toBe('https://acme.github.io/p/d/x.html');
  });

  it('drops pages that are not relative paths', () => {
    const manifest = readManifest({
      schemaVersion: 1,
      title: 'x',
      diagrams: [{ id: 'a', title: 'A', page: 'javascript:alert(1)' }],
      decisions: [{ id: 'b', title: 'B', page: '//evil.example/x' }],
    });
    expect(manifest.diagrams[0]?.page).toBe('./');
    expect(manifest.decisions[0]?.page).toBe('./');
  });

  it('keeps proxy paths inside the proxy', () => {
    for (const path of ['/archtrail/../../admin', '//evil.example/x', '/a/./b']) {
      expect(() => manifestUrl(path, 'https://backstage.example/api/proxy')).toThrow(ManifestError);
    }
  });
});

describe('findElement', () => {
  it('matches the entity by title, name, other names or annotation', () => {
    const manifest = read();
    expect(findElement(manifest, { name: 'payment-service' })?.label).toBe('Payment Service');
    expect(findElement(manifest, { name: 'svc-42', title: 'Payments API' })?.key).toBe(
      'payment-service',
    );
    expect(findElement(manifest, { name: 'whatever', element: 'Ledger' })?.key).toBe('ledger');
    expect(findElement(manifest, { name: 'LEDGER' })?.key).toBe('ledger');
    expect(findElement(manifest, { name: 'unknown' })).toBeUndefined();
    expect(findElement(manifest, { name: '---' })).toBeUndefined();
  });

  it('turns names into keys as archtrail does', () => {
    expect(toKey('Zahlungs-Dienst (Café)')).toBe('zahlungs-dienst-cafe');
  });
});

describe('entityArchitecture', () => {
  it('narrows diagrams, arrows and decisions to the entity', () => {
    const architecture = entityArchitecture(read(), { name: 'payment-service' });
    expect(architecture.element?.key).toBe('payment-service');
    expect(architecture.diagrams.map((diagram) => diagram.id)).toEqual(['checkout', 'payments']);
    expect(architecture.relations).toEqual([
      { direction: 'in', other: 'Web' },
      { direction: 'out', other: 'Ledger', label: 'writes', technology: 'SQL' },
    ]);
    expect(architecture.decisions.map((decision) => decision.id)).toEqual(['adr-0001', 'adr-0003']);
  });

  it('shows the whole repository when no element matches', () => {
    const architecture = entityArchitecture(read(), { name: 'payments-repo' });
    expect(architecture.element).toBeUndefined();
    expect(architecture.diagrams.map((diagram) => diagram.title)).toEqual([
      'Checkout',
      'Edge',
      'Payments',
    ]);
    expect(architecture.decisions).toHaveLength(3);
  });

  it('names an arrow end by its key when the element is missing', () => {
    const manifest = read();
    manifest.relations.push({ from: 'ghost', to: 'ledger', diagrams: [{ id: 'payments' }] });
    const architecture = entityArchitecture(manifest, { name: 'ledger' });
    expect(architecture.relations).toContainEqual({ direction: 'in', other: 'ghost' });
  });
});

describe('isArchtrailAvailable', () => {
  it('needs the site annotation', () => {
    expect(isArchtrailAvailable({ metadata: { annotations: { [SITE_ANNOTATION]: 'x' } } })).toBe(
      true,
    );
    expect(isArchtrailAvailable({ metadata: {} })).toBe(false);
  });
});
