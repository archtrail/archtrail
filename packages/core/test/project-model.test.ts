import { describe, expect, it } from 'vitest';
import { createIdentity } from '../src/identity.js';
import { buildProjectModel, type DiagramSource } from '../src/index.js';

const mermaid = (id: string, code: string): DiagramSource => ({
  id,
  title: id,
  format: 'mermaid',
  path: `${id}.mmd`,
  category: 'general',
  code,
});

describe('buildProjectModel', () => {
  it('merges elements and relations by key across diagrams', () => {
    const model = buildProjectModel([
      mermaid(
        'a',
        'flowchart LR\n  web[Web App] -->|pays| pay[Payment Service]\n  pay --> db[(Orders DB)]',
      ),
      mermaid(
        'b',
        'flowchart LR\n  x[payment service] --> y[(Orders DB)]\n  w[Web App] -->|HTTPS| x',
      ),
      mermaid('c', 'gantt\n  title Plan'),
    ]);

    expect(model.elements.map((e) => [e.key, e.label, e.kind, e.names])).toEqual([
      ['orders-db', 'Orders DB', 'database', []],
      ['payment-service', 'Payment Service', 'element', ['payment service']],
      ['web-app', 'Web App', 'element', []],
    ]);
    expect(model.elements[1]?.occurrences).toEqual([
      { diagram: 'a', line: 2, label: 'Payment Service' },
      { diagram: 'b', line: 2, label: 'payment service' },
    ]);
    expect(model.relations).toEqual([
      {
        from: 'payment-service',
        to: 'orders-db',
        occurrences: [
          { diagram: 'a', line: 3 },
          { diagram: 'b', line: 2 },
        ],
      },
      {
        from: 'web-app',
        to: 'payment-service',
        occurrences: [
          { diagram: 'a', line: 2, label: 'pays' },
          { diagram: 'b', line: 3, label: 'HTTPS' },
        ],
      },
    ]);
    expect(model.diagrams.get('a')).toEqual({
      supported: true,
      elements: ['web-app', 'payment-service', 'orders-db'],
      skipped: 0,
    });
    expect(model.diagrams.get('c')).toMatchObject({ supported: false });
  });

  it('uses the most common name, and the declared one for synonyms', () => {
    const identity = createIdentity(
      [
        {
          path: 'architecture.yml',
          elements: { synonyms: [{ name: 'Orders DB', synonyms: ['PostgreSQL'] }], distinct: [] },
        },
      ],
      () => {},
    );
    const model = buildProjectModel(
      [
        mermaid('a', 'flowchart LR\n  A[Ledger] --> B[(PostgreSQL)]'),
        mermaid('b', 'flowchart LR\n  A[ledger] --> B[(PostgreSQL)]'),
        mermaid('c', 'flowchart LR\n  A[ledger] --> B[Orders DB]\n  A --> C[PostgreSQL]'),
      ],
      identity,
    );

    expect(model.elements.map((e) => [e.key, e.label, e.kind, e.names])).toEqual([
      ['ledger', 'ledger', 'element', ['Ledger']],
      ['orders-db', 'Orders DB', 'database', ['PostgreSQL']],
    ]);
    // Synonyms in one diagram are one element there.
    expect(model.elements[1]?.occurrences.map((o) => o.diagram)).toEqual(['a', 'b', 'c']);
    expect(model.diagrams.get('c')).toMatchObject({ elements: ['ledger', 'orders-db'] });
    expect(model.relations).toHaveLength(1);
    expect(model.relations[0]?.occurrences).toHaveLength(4);
  });

  it('keeps the first technology and description, and counts skipped statements', () => {
    const model = buildProjectModel([
      {
        ...mermaid('ctx', ''),
        format: 'plantuml',
        path: 'ctx.puml',
        code: '@startuml\n!include <C4/C4_Container>\nContainer(api, "API", "Go", "Serves orders")\nfoo bar baz\n@enduml',
      },
    ]);
    expect(model.elements[0]).toMatchObject({
      key: 'api',
      kind: 'container',
      technology: 'Go',
      description: 'Serves orders',
    });
    expect(model.diagrams.get('ctx')).toMatchObject({ skipped: 1 });
  });
});
