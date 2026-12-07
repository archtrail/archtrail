import { describe, expect, it } from 'vitest';
import {
  describeFileAccess,
  plantUmlFileAccess,
  useStandardLibrary,
  validateDiagrams,
} from '../src/index.js';

const refused = (code: string, allow: string[] = []) =>
  plantUmlFileAccess(code, { allow }).map(({ line, directive, target, reason }) => ({
    line,
    directive,
    target,
    reason,
  }));

describe('plantUmlFileAccess', () => {
  it('allows the official C4-PlantUML URLs, rendered from the standard library', () => {
    expect(
      refused(
        [
          '!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Container.puml',
          '!includeurl https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/v2.10.0/C4_Context.puml',
          '!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/../evil.puml',
          '!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML.evil/master/C4.puml',
        ].join('\n'),
      ).map(({ line }) => line),
    ).toEqual([3, 4]);
  });

  it('checks themes read from a directory or URL', () => {
    expect(
      refused(
        [
          '!theme C4_united from https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/themes',
          '!theme spacelab',
          '!theme mine from <C4/themes>',
          '!theme mine from ./themes',
          '!theme evil from https://example.com/themes',
          '!theme evil from ../outside',
        ].join('\n'),
      ),
    ).toEqual([
      {
        line: 5,
        directive: '!theme',
        target: 'https://example.com/themes',
        reason: 'url',
      },
      { line: 6, directive: '!theme', target: '../outside', reason: 'outside' },
    ]);
  });

  it('refuses targets that use a !define macro, which hides the real target', () => {
    expect(
      refused(
        [
          '!define ICONS https://example.com/icons',
          '!include ICONS/angular.puml',
          '!include icons/local.puml',
        ].join('\n'),
      ),
    ).toEqual([
      { line: 2, directive: '!include', target: 'ICONS/angular.puml', reason: 'computed' },
    ]);
  });

  it('allows the standard library and relative paths inside the project', () => {
    expect(
      refused(
        [
          '@startuml',
          '!include <C4/C4_Container>',
          '!include common/style.puml',
          '!include_once "shared/actors.iuml"',
          '!includesub parts.puml!BASIC',
          '!include ./a/../b.puml',
          "!include style.puml ' a comment",
          '@enduml',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('refuses URLs, absolute paths, climbing out and computed targets', () => {
    expect(
      refused(
        [
          '@startuml',
          '!include https://example.com/evil.puml',
          '!includeurl example.com/x.puml',
          '!include /etc/passwd',
          '!INCLUDE C:Usersmesecret.puml',
          '!include_many ../../outside.puml',
          '!include $path',
          '!import /tmp/lib.zip',
          '!$data = %load_json("https://example.com/data.json")',
          'Alice -> Bob : <img:file:///etc/hosts>',
          'Alice -> Bob : <img:http://example.com/x.png> and <img:logo.png>',
          '@enduml',
        ].join('\n'),
      ),
    ).toEqual([
      { line: 2, directive: '!include', target: 'https://example.com/evil.puml', reason: 'url' },
      { line: 3, directive: '!includeurl', target: 'example.com/x.puml', reason: 'url' },
      { line: 4, directive: '!include', target: '/etc/passwd', reason: 'absolute' },
      { line: 5, directive: '!include', target: 'C:Usersmesecret.puml', reason: 'absolute' },
      { line: 6, directive: '!include_many', target: '../../outside.puml', reason: 'outside' },
      { line: 7, directive: '!include', target: '$path', reason: 'computed' },
      { line: 8, directive: '!import', target: '/tmp/lib.zip', reason: 'absolute' },
      {
        line: 9,
        directive: '%load_json',
        target: 'https://example.com/data.json',
        reason: 'url',
      },
      { line: 10, directive: '<img>', target: 'file:///etc/hosts', reason: 'url' },
      { line: 11, directive: '<img>', target: 'http://example.com/x.png', reason: 'url' },
    ]);
  });

  it('allows URLs and absolute paths that start with an allowed prefix', () => {
    const code = [
      '!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4.puml',
      '!include https://raw.githubusercontent.com/someone-else/x.puml',
      '!include /opt/shared/style.puml',
    ].join('\n');
    expect(
      refused(code, ['https://raw.githubusercontent.com/plantuml-stdlib/', '/opt/shared/']),
    ).toEqual([
      {
        line: 2,
        directive: '!include',
        target: 'https://raw.githubusercontent.com/someone-else/x.puml',
        reason: 'url',
      },
    ]);
  });

  it('explains how to allow a URL', () => {
    const [access] = plantUmlFileAccess('!include https://example.com/x.puml');
    expect(describeFileAccess(access ?? expect.fail())).toMatch(/--allow-include <prefix>/);
  });
});

describe('validateDiagrams', () => {
  it('reports refused includes at their line in the file', () => {
    const issues = validateDiagrams(
      [
        {
          id: 'doc-ctx',
          title: 'Context',
          path: 'doc.md',
          format: 'plantuml',
          category: 'general',
          line: 5,
          code: '@startuml\n!include https://example.com/x.puml\nA -> B\n@enduml',
        },
      ],
      {},
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ rule: 'plantuml-file-access', severity: 'error', line: 6 }),
    );
    expect(
      validateDiagrams(
        [
          {
            id: 'ctx',
            title: 'Context',
            path: 'ctx.puml',
            format: 'plantuml',
            category: 'general',
            code: '@startuml\n!include https://example.com/x.puml\nA -> B\n@enduml',
          },
        ],
        { allowIncludes: ['https://example.com/'] },
      ).filter((issue) => issue.rule === 'plantuml-file-access'),
    ).toEqual([]);
  });
});

describe('useStandardLibrary', () => {
  it('rewrites official C4-PlantUML URLs to the bundled copy and leaves the rest', () => {
    expect(
      useStandardLibrary(
        [
          '@startuml',
          '  !include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Container.puml',
          '!includeurl "https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/v2.10.0/C4_Dynamic.puml"',
          '!theme C4_united from https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/themes',
          '!include https://example.com/x.puml',
          '!include common/style.puml',
          '@enduml',
        ].join('\n'),
      ),
    ).toBe(
      [
        '@startuml',
        '  !include <C4/C4_Container>',
        '!include <C4/C4_Dynamic>',
        '!theme C4_united from <C4/themes>',
        '!include https://example.com/x.puml',
        '!include common/style.puml',
        '@enduml',
      ].join('\n'),
    );
  });
});
