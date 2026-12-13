import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverProject,
  expandIncludes,
  extractModel,
  type IncludeFiles,
  sourceOf,
  validateDiagrams,
} from '../src/index.js';

const memory = (files: Record<string, string>): IncludeFiles => ({
  read: async (path) => files[path],
  list: async (dir) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`)),
});

describe('expandIncludes', () => {
  it('writes out relative PlantUML includes in place, nested, without their @start/@end', async () => {
    const files = memory({
      'arch/common/style.iuml':
        '@startuml\nskinparam shadowing false\n!include ./people.puml\n@enduml',
      'arch/common/people.puml': 'actor User',
    });
    const code = '@startuml\n!include common/style.iuml\nUser -> API\n@enduml';
    const expanded = await expandIncludes('arch/a.puml', code, 'plantuml', files);
    expect(expanded.text).toBe(
      '@startuml\nskinparam shadowing false\nactor User\nUser -> API\n@enduml',
    );
    expect([...expanded.included]).toEqual(['arch/common/style.iuml', 'arch/common/people.puml']);
    expect(expanded.origins).toEqual([
      { line: 1 },
      { path: 'arch/common/style.iuml', line: 2, via: 2 },
      { path: 'arch/common/people.puml', line: 1, via: 2 },
      { line: 3 },
      { line: 4 },
    ]);
    expect(expanded.problems).toEqual([]);
  });

  it('leaves the standard library, URLs, absolute paths, variables, macros and paths out of the root as written', async () => {
    const code = [
      '!include <C4/C4_Container>',
      '!include https://example.com/x.puml',
      '!include /etc/passwd',
      '!include $DIR/x.puml',
      '!include ../../outside.puml',
      '!include parts.puml!2',
      '!define ICONS https://example.com/icons',
      '!include ICONS/server.puml',
    ].join('\n');
    const expanded = await expandIncludes('a/b.puml', code, 'plantuml', memory({}));
    expect(expanded.text).toBe(code);
    expect(expanded.problems).toEqual([]);
  });

  it('reads a PlantUML path relative to the root when it is not relative to the file', async () => {
    const files = memory({ 'styles/c4.iuml': 'skinparam x y' });
    const expanded = await expandIncludes(
      'arch/a.puml',
      '!include styles/c4.iuml',
      'plantuml',
      files,
    );
    expect(expanded.text).toBe('skinparam x y');
    expect([...expanded.included]).toEqual(['styles/c4.iuml']);
  });

  it('includes a file once, unless !include_many asks again', async () => {
    const files = memory({ 'x.puml': 'A -> B' });
    const code = '!include x.puml\n!include_once x.puml\n!include_many x.puml';
    expect((await expandIncludes('d.puml', code, 'plantuml', files)).text).toBe('A -> B\nA -> B');
  });

  it('reports missing files and cycles, and leaves their line blank', async () => {
    const files = memory({ 'a.puml': '!include b.puml', 'b.puml': '!include a.puml' });
    const expanded = await expandIncludes(
      'd.puml',
      '!include missing.puml\n!include a.puml',
      'plantuml',
      files,
    );
    expect(expanded.text).toBe('\n');
    expect(expanded.problems).toEqual([
      { path: 'd.puml', line: 1, message: '!include "missing.puml": no such file.' },
      {
        path: 'b.puml',
        line: 1,
        message: '!include "a.puml" includes itself, through d.puml → a.puml → b.puml → a.puml.',
      },
    ]);
  });

  it('writes out every file of a Structurizr directory include, in path order', async () => {
    const files = memory({
      'ws/model/b.dsl': 'b = softwareSystem "B"',
      'ws/model/a.dsl': 'a = softwareSystem "A"',
    });
    const code = 'workspace {\n  model {\n    !include model\n  }\n}';
    const expanded = await expandIncludes('ws/workspace.dsl', code, 'structurizr', files);
    expect(expanded.text).toBe(
      'workspace {\n  model {\na = softwareSystem "A"\nb = softwareSystem "B"\n  }\n}',
    );
  });
});

describe('workspace extends', () => {
  it('writes out the base workspace without its closing brace, so the file adds to it', async () => {
    const files = memory({
      'ws/base.dsl': 'workspace "Shop" {\n  model {\n    s = softwareSystem "Shop"\n  }\n}',
    });
    const code = 'workspace extends base.dsl {\n  model {\n    u = person "User"\n  }\n}';
    const expanded = await expandIncludes('ws/ext.dsl', code, 'structurizr', files);
    expect(expanded.text).toBe(
      'workspace "Shop" {\n  model {\n    s = softwareSystem "Shop"\n  }\n  model {\n    u = person "User"\n  }\n}',
    );
    expect(expanded.origins[0]).toEqual({ path: 'ws/base.dsl', line: 1, via: 1, base: true });
  });

  it('leaves a missing base as written, and reports a base that extends itself', async () => {
    const missing = await expandIncludes(
      'a.dsl',
      'workspace extends nope.dsl {\n}',
      'structurizr',
      memory({}),
    );
    // Left as written: reading the workspace reports it once.
    expect(missing.text).toBe('workspace extends nope.dsl {\n}');
    expect(missing.problems).toEqual([]);
    const loop = await expandIncludes(
      'a.dsl',
      'workspace extends b.dsl {\n}',
      'structurizr',
      memory({ 'b.dsl': 'workspace extends a.dsl {\n}' }),
    );
    expect(loop.problems.map((p) => p.message)).toEqual([
      'workspace extends "a.dsl" extends itself, through a.dsl → b.dsl → a.dsl.',
    ]);
  });

  it('leaves a URL base as written', async () => {
    const code = 'workspace extends https://example.com/base.dsl {\n}';
    expect((await expandIncludes('a.dsl', code, 'structurizr', memory({}))).text).toBe(code);
  });
});

describe('D2 imports', () => {
  const files = memory({
    'arch/shared/db.d2': 'db: Orders DB {shape: cylinder}',
    'arch/people.d2': 'user: User {shape: person}',
  });

  it('writes out spread imports, and board imports as the block of their key', async () => {
    const code = '...@people\nstore: Store {\n  data: @shared/db.d2\n}\nuser -> store';
    const expanded = await expandIncludes('arch/a.d2', code, 'd2', files);
    expect(expanded.text).toBe(
      'user: User {shape: person}\nstore: Store {\n  data: {\ndb: Orders DB {shape: cylinder}\n  }\n}\nuser -> store',
    );
    expect(expanded.problems).toEqual([]);
  });

  it('leaves partial imports as written, and reports files that do not exist', async () => {
    const expanded = await expandIncludes('arch/a.d2', 'x: @people.user\n...@nope', 'd2', files);
    expect(expanded.text).toBe('x: @people.user\n');
    expect(expanded.problems.map((p) => p.message)).toEqual(['...@nope: no such file.']);
  });
});

let root: string;

async function write(relPath: string, content: string): Promise<void> {
  const file = join(root, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'archtrail-includes-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('discovery with includes', () => {
  it('reads a Structurizr workspace split into files, with one diagram per view', async () => {
    await write(
      'shop/workspace.dsl',
      'workspace {\n  model {\n    !include model.dsl\n  }\n  views {\n    !include views.dsl\n  }\n}',
    );
    await write(
      'shop/model.dsl',
      'customer = person "Customer"\nshop = softwareSystem "Shop" {\n  web = container "Web"\n}\ncustomer -> web "Buys"\nnot a statement',
    );
    await write(
      'shop/views.dsl',
      'systemContext shop "Context" {\n  include *\n}\ncontainer shop "Containers" {\n  include *\n}',
    );
    const { diagrams, issues } = await discoverProject(root);
    expect(issues).toEqual([]);
    expect(diagrams.map((d) => [d.id, d.title, d.line])).toEqual([
      ['shop-workspace-dsl', '[System Context] Shop', 1],
      ['shop-workspace-dsl-containers', '[Container] Shop', 1],
    ]);

    const containers = diagrams[1];
    if (!containers) throw new Error('no diagram');
    const result = extractModel(containers);
    if (!result.supported) throw new Error(result.reason);
    // Elements from an included file point at the `!include` that brings them in.
    expect(result.model.elements.map((e) => [e.label, e.line])).toEqual([
      ['Shop', 3],
      ['Customer', 3],
      ['Web', 3],
    ]);
    // A statement archtrail cannot read is reported where it is.
    expect(
      validateDiagrams(diagrams)
        .filter((issue) => issue.rule === 'model-skipped')
        .map((issue) => [issue.path, issue.line]),
    ).toEqual([['shop/model.dsl', 6]]);
    expect(sourceOf(containers, 1)).toEqual({ path: 'shop/workspace.dsl', line: 1 });
  });

  it('drops PlantUML files without @startuml that a diagram includes, and keeps their elements in it', async () => {
    await write('c4/context.puml', '@startuml\n!include shared/people.puml\nUser -> API\n@enduml');
    await write('c4/shared/people.puml', 'actor User\ncomponent API');
    await write('c4/orphan.puml', 'actor Nobody');
    const { diagrams } = await discoverProject(root);
    expect(diagrams.map((d) => d.path)).toEqual(['c4/context.puml', 'c4/orphan.puml']);
    const result = extractModel(diagrams[0] as (typeof diagrams)[number]);
    if (!result.supported) throw new Error(result.reason);
    expect(result.model.elements.map((e) => [e.label, e.line])).toEqual([
      ['User', 2],
      ['API', 2],
    ]);
  });

  it('writes out includes in Markdown PlantUML blocks, relative to the Markdown file', async () => {
    await write(
      'docs/flow.md',
      '# Flow\n\n```plantuml\n@startuml\n!include parts/a.puml\n@enduml\n```\n',
    );
    await write('docs/parts/a.puml', 'A -> B');
    const { diagrams } = await discoverProject(root);
    const flow = diagrams.find((d) => d.path === 'docs/flow.md');
    expect(flow?.code).toBe('@startuml\nA -> B\n@enduml');
    expect(flow?.line).toBe(4);
    expect(flow && sourceOf(flow, 2)).toEqual({ path: 'docs/parts/a.puml', line: 1, via: 5 });
  });

  it('reports a problem in a file several diagrams include once', async () => {
    await write('shared.puml', '@startuml\n!include https://example.com/x.puml\n@enduml');
    await write('a.puml', '@startuml\n!include shared.puml\n@enduml');
    await write('b.puml', '@startuml\n!include shared.puml\n@enduml');
    const { diagrams } = await discoverProject(root);
    expect(
      validateDiagrams(diagrams)
        .filter((issue) => issue.rule === 'plantuml-file-access')
        .map((issue) => [issue.path, issue.line]),
    ).toEqual([['shared.puml', 2]]);
  });

  it('reads a Structurizr workspace that extends another, with its own views only', async () => {
    await write(
      'ws/base.dsl',
      'workspace "Shop" {\n  model {\n    shop = softwareSystem "Shop"\n  }\n  views {\n    systemContext shop "Base" {\n      include *\n    }\n  }\n}',
    );
    await write(
      'ws/payments.dsl',
      [
        'workspace extends base.dsl {',
        '  model {',
        '    psp = softwareSystem "Payment Provider"',
        '    shop -> psp "Pays with"',
        '    !extend shop {',
        '      api = container "API"',
        '    }',
        '  }',
        '  views {',
        '    systemContext shop "Payments" {',
        '      include *',
        '      title "Payments"',
        '    }',
        '    container shop "Containers" {',
        '      include *',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    );
    const { diagrams, issues } = await discoverProject(root);
    expect(issues).toEqual([]);
    // The base's views are the base file's diagrams, not the extension's.
    expect(diagrams.map((d) => [d.id, d.title, d.line])).toEqual([
      ['ws-base-dsl', '[System Context] Shop', 1],
      ['ws-payments-dsl-payments', 'Payments', 1],
      ['ws-payments-dsl-containers', '[Container] Shop', 1],
    ]);
    const model = (index: number) => {
      const result = extractModel(diagrams[index] as (typeof diagrams)[number]);
      if (!result.supported) throw new Error(result.reason);
      return result.model.elements.map((e) => [e.label, e.line]);
    };
    expect(model(0)).toEqual([['Shop', 3]]);
    // Elements from the base point at the `workspace extends` line.
    expect(model(1)).toEqual([
      ['Shop', 1],
      ['Payment Provider', 3],
    ]);
    expect(model(2).map(([label]) => label)).toEqual(['Shop', 'API']);
    expect(validateDiagrams(diagrams).filter((i) => i.severity !== 'info')).toEqual([]);
  });

  it('reads D2 imports into the model', async () => {
    await write('d2/app.d2', '...@people\napi: API\nuser -> api');
    await write('d2/people.d2', 'user: Customer {shape: person}');
    const { diagrams } = await discoverProject(root);
    const app = diagrams.find((d) => d.path === 'd2/app.d2');
    if (!app) throw new Error('no diagram');
    const result = extractModel(app);
    if (!result.supported) throw new Error(result.reason);
    expect(result.model.elements.map((e) => [e.label, e.kind, e.line])).toEqual([
      ['Customer', 'person', 1],
      ['API', 'element', 2],
    ]);
    expect(result.model.skipped).toEqual([]);
  });

  it('reports includes it cannot follow', async () => {
    await write('a.puml', '@startuml\n!include nope.puml\n@enduml');
    const { issues } = await discoverProject(root);
    expect(issues).toEqual([
      {
        severity: 'warning',
        rule: 'include',
        path: 'a.puml',
        line: 2,
        message: '!include "nope.puml": no such file.',
      },
    ]);
  });
});
