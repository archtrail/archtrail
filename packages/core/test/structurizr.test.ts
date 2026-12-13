import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  extractModel,
  isDiagramFile,
  parseDiagramFile,
  parseStructurizr,
  StructurizrSyntaxError,
  structurizrToPlantuml,
  validateDiagrams,
} from '../src/index.js';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/model/structurizr/${name}`, import.meta.url), 'utf8').replace(
    /\r\n?/g,
    '\n',
  );

const bank = () => parseDiagramFile('arch/bank.dsl', fixture('views.dsl'));

function modelOf(diagram: { format: 'structurizr'; code: string; line?: number }) {
  const result = extractModel(diagram);
  if (!result.supported) throw new Error(result.reason);
  return result.model;
}

describe('Structurizr files', () => {
  it('are .dsl files', () => {
    expect(isDiagramFile('docs/workspace.dsl')).toBe(true);
    expect(isDiagramFile('docs/WORKSPACE.DSL')).toBe(true);
    expect(isDiagramFile('docs/workspace.json')).toBe(false);
  });

  it('give one diagram per view, titled like Structurizr, keyed by the view key', () => {
    expect(bank().map(({ id, title, format }) => ({ id, title, format }))).toEqual([
      { id: 'arch-bank-dsl', title: '[System Landscape]', format: 'structurizr' },
      {
        id: 'arch-bank-dsl-systemcontext',
        title: '[System Context] Internet Banking System',
        format: 'structurizr',
      },
      {
        id: 'arch-bank-dsl-containers',
        title: '[Container] Internet Banking System',
        format: 'structurizr',
      },
      {
        id: 'arch-bank-dsl-components',
        title: '[Component] API Application',
        format: 'structurizr',
      },
      { id: 'arch-bank-dsl-signin', title: '[Dynamic] API Application', format: 'structurizr' },
    ]);
  });

  it('keep the file lines in each diagram, with the other views left blank', () => {
    const diagrams = bank();
    const lines = fixture('views.dsl').split('\n');
    for (const diagram of diagrams) {
      const code = diagram.code.split('\n');
      expect(code.length).toBeLessThanOrEqual(lines.length);
      expect(code.filter((line, i) => line !== '' && line !== lines[i])).toEqual([]);
    }
    const containers = diagrams[2]?.code ?? '';
    expect(containers).toContain('container ibs "Containers"');
    expect(containers).not.toContain('component ibs.api "Components"');
    expect(parseStructurizr(containers).views.map((view) => view.key)).toEqual(['Containers']);
  });

  it('tell apart untitled views that Structurizr would title alike, by key or position', () => {
    const code = [
      'workspace {',
      '  model {',
      '    s = softwareSystem "S"',
      '  }',
      '  views {',
      '    dynamic s "SignIn" {',
      '    }',
      '    dynamic s {',
      '    }',
      '    dynamic s {',
      '      title "Payments"',
      '    }',
      '    systemContext s {',
      '    }',
      '  }',
      '}',
    ].join('\n');
    expect(parseDiagramFile('a.dsl', code).map((d) => d.title)).toEqual([
      '[Dynamic] S (SignIn)',
      '[Dynamic] S (2)',
      'Payments',
      '[System Context] S',
    ]);
  });

  it('read relationships with an archetype, `a --https-> b`, as relationships', () => {
    const code =
      'workspace {\n  model {\n    u = person "User"\n    s = softwareSystem "Shop"\n    u --https-> s "Buys"\n  }\n}';
    const model = modelOf({ format: 'structurizr', code });
    expect(model.relations.map((r) => [r.from, r.to, r.label])).toEqual([['user', 'shop', 'Buys']]);
    expect(model.skipped).toEqual([]);
  });

  it('leave out relationships a view excludes with `exclude "a -> b"`', () => {
    const code = [
      'workspace {',
      '  model {',
      '    u = person "User"',
      '    s = softwareSystem "Shop"',
      '    p = softwareSystem "PSP"',
      '    u -> s "Buys"',
      '    s -> p "Pays"',
      '    u -> p "Checks"',
      '  }',
      '  views {',
      '    systemLandscape {',
      '      include *',
      '      exclude "u -> p"',
      '      exclude s->*',
      '    }',
      '  }',
      '}',
    ].join('\n');
    const [view] = parseDiagramFile('a.dsl', code);
    const model = modelOf(view as { format: 'structurizr'; code: string });
    expect(model.relations.map((r) => `${r.from} -> ${r.to}`)).toEqual(['user -> shop']);
    expect(model.skipped).toEqual([]);
  });

  it('take a view title when the view has one', () => {
    const code =
      'workspace {\n  model {\n    s = softwareSystem "S"\n  }\n  views {\n    systemContext s {\n      include *\n      title "The big picture"\n    }\n  }\n}';
    expect(parseDiagramFile('a.dsl', code)[0]?.title).toBe('The big picture');
  });

  it('are kept whole when they cannot be read, or have no views', () => {
    expect(parseDiagramFile('a.dsl', 'workspace {\n  model {\n').map((d) => d.title)).toEqual([
      'a',
    ]);
    expect(parseDiagramFile('arch/b.dsl', fixture('no-views.dsl')).map((d) => d.id)).toEqual([
      'arch-b-dsl',
    ]);
  });

  it('are no diagrams when they are fragments to include, or empty placeholders', () => {
    expect(parseDiagramFile('model.dsl', 'u = person "User"\ns = softwareSystem "S"')).toEqual([]);
    expect(parseDiagramFile('views.dsl', 'views {\n}')).toEqual([]);
    expect(parseDiagramFile('constants.dsl', '')).toEqual([]);
  });
});

describe('Structurizr views', () => {
  it('show the scope, the people and systems connected to it, and nothing else (system context)', () => {
    const model = modelOf(bank()[1] as never);
    expect(model.elements.map((e) => e.key).sort()).toEqual([
      'e-mail-system',
      'internet-banking-system',
      'mainframe-banking-system',
      'personal-banking-customer',
    ]);
  });

  it('show containers inside their system, with relationships moved up to what is drawn', () => {
    const model = modelOf(bank()[2] as never);
    expect(model.elements.map((e) => [e.key, e.kind, e.parent])).toEqual([
      ['internet-banking-system', 'system', undefined],
      ['personal-banking-customer', 'person', undefined],
      ['mainframe-banking-system', 'system', undefined],
      ['single-page-application', 'container', 'internet-banking-system'],
      ['api-application', 'container', 'internet-banking-system'],
      ['database', 'database', 'internet-banking-system'],
    ]);
    // Component relationships become container relationships; the system's own are left out.
    expect(model.relations.map((r) => `${r.from} -> ${r.to}`)).toEqual([
      'personal-banking-customer -> single-page-application',
      'single-page-application -> api-application',
      'api-application -> database',
      'api-application -> mainframe-banking-system',
    ]);
  });

  it('show components with the containers of the same system they talk to', () => {
    const model = modelOf(bank()[3] as never);
    expect(model.elements.filter((e) => e.kind !== 'component').map((e) => e.key)).toEqual([
      'api-application',
      'mainframe-banking-system',
      'single-page-application',
      'database',
    ]);
  });

  it('show the steps of a dynamic view in order, with the lines of the steps', () => {
    const model = modelOf(bank()[4] as never);
    expect(model.relations.map((r) => [r.from, r.to, r.label, r.technology, r.line])).toEqual([
      ['single-page-application', 'sign-in-controller', 'Submits credentials to', 'JSON/HTTPS', 68],
      ['sign-in-controller', 'security-component', 'Validates credentials using', undefined, 69],
      ['security-component', 'database', 'select * from users where username = ?', 'SQL/TCP', 70],
    ]);
  });

  it('show the whole landscape when the workspace has no views', () => {
    const model = modelOf({ format: 'structurizr', code: fixture('no-views.dsl') });
    expect(model.relations).toMatchObject([{ from: 'user', to: 'system', label: 'Uses' }]);
  });

  it('report lines of the file, not of the diagram code', () => {
    const model = modelOf({ format: 'structurizr', code: fixture('no-views.dsl'), line: 11 });
    expect(model.elements[0]).toMatchObject({ key: 'user', line: 13 });
  });
});

describe('structurizrToPlantuml', () => {
  it('draws a view as C4-PlantUML, with the scope as a boundary', () => {
    expect(structurizrToPlantuml(bank()[2]?.code ?? '')).toBe(
      [
        '@startuml',
        '!include <C4/C4_Container>',
        'LAYOUT_LEFT_RIGHT()',
        'title [Container] Internet Banking System',
        '',
        'Person(customer, "Personal Banking Customer", "A customer of the bank.")',
        'System(mainframe, "Mainframe Banking System", "Stores core banking information.")',
        'System_Boundary(ibs, "Internet Banking System") {',
        '  Container(ibs_spa, "Single-Page Application", "JavaScript and Angular", "Banking in the browser.")',
        '  Container(ibs_api, "API Application", "Java and Spring MVC", "Banking over JSON/HTTPS.")',
        '  ContainerDb(ibs_db, "Database", "Oracle Database Schema", "Stores credentials.")',
        '}',
        '',
        'Rel(customer, ibs_spa, "Views account balances, and makes payments using")',
        'Rel(ibs_spa, ibs_api, "Makes API calls to", "JSON/HTTPS")',
        'Rel(ibs_api, ibs_db, "Reads from and writes to", "SQL/TCP")',
        'Rel(ibs_api, mainframe, "Makes API calls to", "XML/HTTPS")',
        '@enduml',
      ].join('\n'),
    );
  });

  it('uses the dynamic library for dynamic views, and external macros for External tags', () => {
    expect(structurizrToPlantuml(bank()[4]?.code ?? '')).toContain('!include <C4/C4_Dynamic>');
    expect(structurizrToPlantuml(fixture('elements.dsl'))).toContain(
      'System_Ext(payments, "Payment Provider", "Takes payments.")',
    );
  });

  it('cannot put double quotes inside a macro argument, so it turns them into single ones', () => {
    const code = 'workspace {\n  model {\n    softwareSystem "The \\"Core\\""\n  }\n}';
    expect(structurizrToPlantuml(code)).toContain(`"The 'Core'"`);
  });
});

describe('validating Structurizr workspaces', () => {
  it('reports what cannot be read, at its line', () => {
    const issues = validateDiagrams(
      parseDiagramFile('a.dsl', 'workspace {\n  model {\n    softwareSystem "S"\n'),
    );
    expect(issues).toMatchObject([{ severity: 'error', rule: 'structurizr', line: 3 }]);
    expect(issues[0]?.message).toMatch(/not closed/);
  });

  it('reports a statement left out of the model once, not once per view', () => {
    const code = fixture('views.dsl').replace('    model {', '    model {\n        mystery "x"');
    const issues = validateDiagrams(parseDiagramFile('arch/bank.dsl', code));
    expect(issues.filter((issue) => issue.rule === 'model-skipped')).toHaveLength(1);
  });

  it('reads `tag` like `tags`, and text blocks as one value without their indentation', () => {
    const workspace = parseStructurizr(fixture('elements.dsl'));
    expect(workspace.elements.find((element) => element.name === 'Event Bus')).toMatchObject({
      tags: ['Messaging'],
      description: 'Carries events\nbetween systems.',
    });
  });

  it('reads constants and PlantUML views written as text blocks without skipping lines', () => {
    const code = [
      'workspace {',
      '  model {',
      '    s = softwareSystem "S"',
      '  }',
      '  views {',
      '    !const STYLE """',
      '      <style>',
      '      root {',
      '      }',
      '    """',
      '    systemContext s {',
      '      include *',
      '    }',
      '  }',
      '}',
    ].join('\n');
    expect(parseStructurizr(code).skipped).toEqual([]);
  });

  it('throws a syntax error with the line', () => {
    expect(() => parseStructurizr('model {\n}')).toThrow(StructurizrSyntaxError);
    expect(() => parseStructurizr('workspace extends other.dsl {\n}')).toThrow(/extends/);
  });
});
