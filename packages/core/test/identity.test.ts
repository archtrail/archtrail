import { describe, expect, it } from 'vitest';
import {
  checkElementNames,
  createIdentity,
  type ElementsConfig,
  EMPTY_IDENTITY,
  looksAlike,
  parseElementsConfig,
} from '../src/identity.js';
import type { DiagramModel, ModelElement } from '../src/model.js';
import { toId } from '../src/parse.js';
import type { DiagramSource } from '../src/types.js';

const diagram = (path: string): DiagramSource => ({
  id: toId(path),
  title: path,
  format: 'mermaid',
  path,
  category: 'general',
  code: '',
});

const element = (label: string, line = 1): ModelElement => ({
  key: toId(label),
  label,
  kind: 'element',
  line,
});

/** One diagram per entry: path → labels of its elements. */
const project = (diagrams: Record<string, string[]>) =>
  Object.entries(diagrams).map(([path, labels]) => ({
    diagram: diagram(path),
    model: {
      elements: labels.map((label, i) => element(label, i + 1)),
      relations: [],
      skipped: [],
    } satisfies DiagramModel,
  }));

const identity = (...files: [string, ElementsConfig][]) => {
  const errors: string[] = [];
  const result = createIdentity(
    files.map(([path, elements]) => ({ path, elements })),
    (path, message) => errors.push(`${path}: ${message}`),
  );
  return { identity: result, errors };
};

describe('looksAlike', () => {
  it.each([
    ['payment-service', 'payment-servce'],
    ['payment-service', 'payments-service'],
    ['order-service', 'orderservice'],
    ['notification-service', 'notifcation-servcie'],
    ['ledger', 'ledegr'],
    ['ab', 'a-b'],
    ['address', 'adress'],
  ])('%s ~ %s', (a, b) => expect(looksAlike(a, b)).toBe(true));

  it.each([
    ['api', 'apis'],
    ['user', 'users'],
    // A one-word name and its plural: a thing and a group of them.
    ['plugin', 'plugins'],
    ['service', 'services'],
    ['address', 'addresses'],
    ['policy', 'policies'],
    ['api-v1', 'api-v2'],
    ['node-1', 'node-12'],
    ['order-service', 'order-database'],
    ['payment-service', 'payment-provider'],
    ['notification-service', 'notification-sender'],
    // A different word, even a short one, is a different element.
    ['zwallet-lock', 'zwallet-unlock'],
    ['zwallet-lock', 'zwallet-mn-lock'],
    ['zwallet-mn-info', 'zwallet-vp-info'],
  ])('%s ≁ %s', (a, b) => expect(looksAlike(a, b)).toBe(false));
});

describe('parseElementsConfig', () => {
  const parse = (value: unknown) => {
    const errors: string[] = [];
    const config = parseElementsConfig(value, (message) => errors.push(message));
    return { config, errors };
  };

  it('reads synonyms and distinct groups', () => {
    expect(
      parse({
        synonyms: { 'Orders DB': ['PostgreSQL', ' orders-db '], Cache: 'Redis' },
        distinct: [['Web App', 'Web API']],
      }),
    ).toEqual({
      config: {
        synonyms: [
          { name: 'Orders DB', synonyms: ['PostgreSQL', 'orders-db'] },
          { name: 'Cache', synonyms: ['Redis'] },
        ],
        distinct: [['Web App', 'Web API']],
      },
      errors: [],
    });
  });

  it('reports invalid values and keeps the valid ones', () => {
    const { config, errors } = parse({
      synonyms: { Good: ['Fine'], Bad: [], Worse: [1] },
      distinct: [['Only one']],
      synonym: {},
    });
    expect(config).toEqual({ synonyms: [{ name: 'Good', synonyms: ['Fine'] }], distinct: [] });
    expect(errors).toEqual([
      '"elements.synonyms.Bad" must be a list of names.',
      '"elements.synonyms.Worse" must be a list of names.',
      '"elements.distinct" must be a list of groups of two or more names, such as [[Web App, Web API]].',
      'Unknown key "elements.synonym". Known keys: synonyms, distinct.',
    ]);
    expect(parse('x').errors).toEqual(['"elements" must be a mapping with synonyms and distinct.']);
    expect(parse({ synonyms: [] }).errors).toEqual([
      '"elements.synonyms" must map a name to its other names.',
    ]);
  });
});

describe('createIdentity', () => {
  it('maps synonyms to the key of their canonical name, across files', () => {
    const { identity: result, errors } = identity(
      [
        'a/architecture.yml',
        { synonyms: [{ name: 'Orders DB', synonyms: ['PostgreSQL'] }], distinct: [] },
      ],
      ['b/architecture.yml', { synonyms: [], distinct: [['Web App', 'Web API']] }],
    );
    expect(errors).toEqual([]);
    expect(result.synonyms).toEqual(new Map([['postgresql', 'orders-db']]));
    expect(result.labels).toEqual(new Map([['orders-db', 'Orders DB']]));
    expect(result.distinct).toEqual(new Set(['web-api web-app']));
  });

  it('reports contradictions and leaves the entry out', () => {
    const { identity: result, errors } = identity([
      'architecture.yml',
      {
        synonyms: [
          { name: 'Orders DB', synonyms: ['PostgreSQL', 'orders db'] },
          { name: 'Ledger DB', synonyms: ['PostgreSQL', 'Orders DB'] },
          { name: 'PostgreSQL', synonyms: ['PG'] },
        ],
        distinct: [['Orders DB', 'PostgreSQL', 'Web App']],
      },
    ]);
    expect(errors).toEqual([
      'architecture.yml: "PostgreSQL" is listed as a synonym of both "Orders DB" and "Ledger DB".',
      'architecture.yml: "Orders DB" has synonyms of its own, so it cannot be a synonym of "Ledger DB". List all the names under one of them.',
      'architecture.yml: "PostgreSQL" is listed as a synonym of "Orders DB", so it cannot have synonyms of its own. List all the names under one of them.',
      'architecture.yml: "Orders DB" and "PostgreSQL" are listed as distinct, but they are the same element: the same name, or synonyms.',
    ]);
    expect(result.synonyms).toEqual(new Map([['postgresql', 'orders-db']]));
    expect(result.distinct).toEqual(new Set(['orders-db web-app']));
  });
});

describe('checkElementNames', () => {
  const messages = (models: ReturnType<typeof project>, id = EMPTY_IDENTITY) =>
    checkElementNames(models, id).map(
      (issue) =>
        `${issue.path}${issue.line ? `:${issue.line}` : ''} ${issue.rule}: ${issue.message}`,
    );

  it('reports a look-alike name at the rarer of the two', () => {
    expect(
      messages(
        project({
          'a.mmd': ['Payment Service'],
          'b.mmd': ['Customer', 'Payment Servce'],
          'c.mmd': ['Payment Service'],
        }),
      ),
    ).toEqual([
      'b.mmd:2 similar-elements: "Payment Servce" looks like "Payment Service" (a.mmd, c.mmd). If they are the same element, use one name, or list one as a synonym of the other under elements.synonyms in architecture.yml. If they are different, list them under elements.distinct.',
    ]);
  });

  it('reports the later diagram when both names are used as often', () => {
    const [issue] = checkElementNames(
      project({ 'a.mmd': ['Order Service'], 'b.mmd': ['OrderService'] }),
      EMPTY_IDENTITY,
    );
    expect(issue).toMatchObject({ path: 'b.mmd', id: 'b-mmd', line: 1 });
  });

  it('lists at most three other diagrams', () => {
    const [issue] = checkElementNames(
      project({
        'a.mmd': ['Ledger'],
        'b.mmd': ['Ledger'],
        'c.mmd': ['Ledger'],
        'd.mmd': ['Ledger'],
        'e.mmd': ['Ledgre'],
      }),
      EMPTY_IDENTITY,
    );
    expect(issue?.message).toContain('(a.mmd, b.mmd, c.mmd and 1 more)');
  });

  it('does not compare names used together in one diagram', () => {
    expect(
      messages(
        project({ 'a.mmd': ['Order Service', 'Orders Service'], 'b.mmd': ['Order Service'] }),
      ),
    ).toEqual([]);
  });

  it('does not report names declared distinct', () => {
    const { identity: id } = identity([
      'architecture.yml',
      { synonyms: [], distinct: [['Payment Service', 'Payments Service']] },
    ]);
    expect(
      messages(project({ 'a.mmd': ['Payment Service'], 'b.mmd': ['Payments Service'] }), id),
    ).toEqual([]);
  });

  it('merges synonyms before comparing, under the canonical label', () => {
    const { identity: id } = identity([
      'architecture.yml',
      { synonyms: [{ name: 'Orders DB', synonyms: ['PostgreSQL'] }], distinct: [] },
    ]);
    expect(messages(project({ 'a.mmd': ['PostgreSQL'], 'b.mmd': ['Order DB'] }), id)).toEqual([
      expect.stringContaining(
        'b.mmd:1 similar-elements: "Order DB" looks like "Orders DB" (a.mmd).',
      ),
    ]);
  });

  it('reports elements entries no diagram uses', () => {
    const { identity: id } = identity([
      'x/architecture.yml',
      {
        synonyms: [
          { name: 'Orders DB', synonyms: ['PostgreSQL'] },
          { name: 'Ghost', synonyms: ['Phantom'] },
        ],
        distinct: [['Web App', 'Web API']],
      },
    ]);
    expect(messages(project({ 'a.mmd': ['PostgreSQL', 'Web App'] }), id)).toEqual([
      'x/architecture.yml unused-elements: No diagram uses "Ghost" or its synonyms (Phantom).',
      'x/architecture.yml unused-elements: No diagram uses "Web API", listed under elements.distinct.',
    ]);
  });
});
