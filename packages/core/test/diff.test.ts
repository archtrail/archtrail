import { describe, expect, it } from 'vitest';
import { createIdentity } from '../src/identity.js';
import {
  type DiagramDiff,
  diagramMarks,
  diffArchitecture,
  isEmptyModelDiff,
} from '../src/index.js';
import type { DiagramSource } from '../src/types.js';

function mermaid(id: string, code: string, title = id): DiagramSource {
  return { id, title, format: 'mermaid', path: `${id}.mmd`, category: 'general', code };
}

const checkout = mermaid(
  'checkout',
  `flowchart LR
  web[Web App] -->|places order| api[Orders API]
  api --> db[(Orders DB)]`,
);

describe('diffArchitecture', () => {
  it('finds nothing when nothing changed', () => {
    const diff = diffArchitecture([checkout], [checkout]);
    expect(diff).toEqual({
      diagrams: [],
      elements: { added: [], removed: [] },
      relations: { added: [], removed: [] },
    });
  });

  it('lists added and removed diagrams with their whole model', () => {
    const other = mermaid('billing', 'flowchart LR\n  a[Billing] --> b[Ledger]');
    const diff = diffArchitecture([other], [checkout]);

    expect(diff.diagrams.map((d) => [d.id, d.status])).toEqual([
      ['billing', 'removed'],
      ['checkout', 'added'],
    ]);
    const added = diff.diagrams[1]?.model;
    expect(added?.elements.added.map((e) => e.label)).toEqual([
      'Web App',
      'Orders API',
      'Orders DB',
    ]);
    expect(added?.relations.added).toHaveLength(2);
    expect(diff.diagrams[0]?.model?.elements.removed.map((e) => e.label)).toEqual([
      'Billing',
      'Ledger',
    ]);
    expect(diff.elements.added.map((e) => e.label).sort()).toEqual([
      'Orders API',
      'Orders DB',
      'Web App',
    ]);
    expect(diff.relations.removed).toEqual([
      { from: 'billing', to: 'ledger', fromLabel: 'Billing', toLabel: 'Ledger' },
    ]);
  });

  it('lists elements and relations added, removed and changed in a modified diagram', () => {
    const after = mermaid(
      'checkout',
      `flowchart LR
  web[Web App] -->|submits order| api[Orders API]
  api --> fraud[Fraud Check]
  subgraph Data
    db[(Orders DB)]
  end`,
    );
    const diff = diffArchitecture([checkout], [after]);
    const [diagram] = diff.diagrams;

    expect(diagram?.status).toBe('modified');
    expect(diagram?.model?.elements.added.map((e) => e.label)).toEqual(['Fraud Check', 'Data']);
    expect(diagram?.model?.elements.changed).toEqual([
      {
        element: expect.objectContaining({ key: 'orders-db' }),
        changes: [{ field: 'parent', after: 'data' }],
      },
    ]);
    expect(diagram?.model?.relations).toEqual({
      added: [
        { from: 'orders-api', to: 'fraud-check', fromLabel: 'Orders API', toLabel: 'Fraud Check' },
      ],
      removed: [
        { from: 'orders-api', to: 'orders-db', fromLabel: 'Orders API', toLabel: 'Orders DB' },
      ],
      changed: [
        {
          relation: expect.objectContaining({ from: 'web-app', to: 'orders-api' }),
          changes: [{ field: 'label', before: 'places order', after: 'submits order' }],
        },
      ],
    });
    expect(diff.elements.added.map((e) => e.label)).toEqual(['Data', 'Fraud Check']);
    expect(diff.relations.removed.map((r) => `${r.from}>${r.to}`)).toEqual([
      'orders-api>orders-db',
    ]);
  });

  it('reports a modified diagram with an empty model diff when only layout changed', () => {
    const after = mermaid('checkout', `${checkout.code}\n  %% a comment\n  style web fill:#fff`);
    const [diagram] = diffArchitecture([checkout], [after]).diagrams;
    expect(diagram?.status).toBe('modified');
    expect(diagram?.model && isEmptyModelDiff(diagram.model)).toBe(true);
  });

  it('notes a title change', () => {
    const after = { ...checkout, title: 'Checkout flow' };
    const [diagram] = diffArchitecture([checkout], [after]).diagrams;
    expect(diagram).toMatchObject({ title: 'Checkout flow', previousTitle: 'checkout' });
  });

  it('matches repeated messages one for one', () => {
    const before = mermaid('seq', 'sequenceDiagram\n  A->>B: ping\n  A->>B: ping');
    const after = mermaid('seq', 'sequenceDiagram\n  A->>B: ping\n  A->>B: ping\n  A->>B: ping');
    const model = diffArchitecture([before], [after]).diagrams[0]?.model;
    expect(model?.relations.added).toHaveLength(1);
    expect(model?.relations.removed).toHaveLength(0);
    expect(model?.relations.changed).toHaveLength(0);
  });

  it('reads both sides with the same identity, so a new synonym is no rename', () => {
    const before = mermaid('a', 'flowchart LR\n  x[PostgreSQL] --> y[Reports]');
    const after = mermaid('a', 'flowchart LR\n  x[Orders DB] --> y[Reports]');
    const identity = createIdentity(
      [
        {
          path: 'architecture.yml',
          elements: { synonyms: [{ name: 'Orders DB', synonyms: ['PostgreSQL'] }], distinct: [] },
        },
      ],
      () => {},
    );
    const diff = diffArchitecture([before], [after], { identity });
    expect(diff.diagrams[0]?.model?.elements).toEqual({
      added: [],
      removed: [],
      changed: [
        {
          element: expect.objectContaining({ key: 'orders-db', label: 'Orders DB' }),
          changes: [{ field: 'label', before: 'PostgreSQL', after: 'Orders DB' }],
        },
      ],
    });
    expect(diff.elements).toEqual({ added: [], removed: [] });
  });

  it('says why a diagram outside the supported syntax has no model diff', () => {
    const before = mermaid('plan', 'gantt\n  title Plan');
    const after = mermaid('plan', 'gantt\n  title Plan v2');
    const [diagram] = diffArchitecture([before], [after]).diagrams;
    expect(diagram?.model).toBeUndefined();
    expect(diagram?.unsupported).toMatch(/gantt/i);
  });

  it('compares against an empty model when a diagram enters the supported syntax', () => {
    const before = mermaid('a', 'gantt\n  title Plan');
    const after = mermaid('a', 'flowchart LR\n  x[One] --> y[Two]');
    const [diagram] = diffArchitecture([before], [after]).diagrams;
    expect(diagram?.model?.elements.added.map((e) => e.label)).toEqual(['One', 'Two']);
  });
});

describe('diagramMarks', () => {
  it('marks removals on the base and additions and changes on the head, by source id', () => {
    const before = mermaid(
      'seq',
      'sequenceDiagram\n  participant C as Customer\n  participant O as Orders\n  participant L as Legacy\n  C->>O: ping\n  C->>O: order\n  O->>L: sync',
    );
    const after = mermaid(
      'seq',
      'sequenceDiagram\n  participant C as Customer\n  participant O as Orders\n  participant F as Fraud\n  C->>O: ping\n  C->>O: place order\n  O->>F: check',
    );
    const [diagram] = diffArchitecture([before], [after]).diagrams;
    const marks = diagramMarks(diagram as DiagramDiff, before, after);
    expect(marks.before).toEqual({
      elements: [{ kind: 'removed', id: 'L', label: 'Legacy' }],
      relations: [{ kind: 'removed', from: 'O', to: 'L', occurrence: 0 }],
    });
    expect(marks.after).toEqual({
      elements: [{ kind: 'added', id: 'F', label: 'Fraud' }],
      relations: [
        { kind: 'added', from: 'O', to: 'F', occurrence: 0 },
        // The second message from C to O.
        { kind: 'changed', from: 'C', to: 'O', occurrence: 1 },
      ],
    });
  });

  it('marks nothing on a diagram that is new, gone or has no model', () => {
    const empty = { elements: [], relations: [] };
    const added = diffArchitecture([], [checkout]).diagrams[0] as DiagramDiff;
    expect(diagramMarks(added, undefined, checkout)).toEqual({ before: empty, after: empty });
    const gantt = mermaid('plan', 'gantt\n  title A');
    const changed = diffArchitecture([gantt], [{ ...gantt, code: 'gantt\n  title B' }]).diagrams[0];
    expect(diagramMarks(changed as DiagramDiff, gantt, gantt)).toEqual({
      before: empty,
      after: empty,
    });
  });
});
