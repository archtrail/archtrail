import { readFileSync } from 'node:fs';
import { isDiagramFile, METADATA_FILES } from '@archtrail/core';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { CONFIG_FILES } from '../src/config.js';

interface Hook {
  id: string;
  entry: string;
  language: string;
  files: string;
  pass_filenames: boolean;
}

const root = new URL('../../../', import.meta.url);
const hooks = parseYaml(readFileSync(new URL('.pre-commit-hooks.yaml', root), 'utf8')) as Hook[];
const { version } = JSON.parse(readFileSync(new URL('packages/cli/package.json', root), 'utf8'));

describe('.pre-commit-hooks.yaml', () => {
  it('offers the command on the PATH and the Docker image', () => {
    expect(hooks.map(({ id, language }) => [id, language])).toEqual([
      ['archtrail-validate', 'system'],
      ['archtrail-validate-docker', 'docker_image'],
    ]);
    for (const hook of hooks) {
      expect(hook.entry).toMatch(/ validate$/);
      expect(hook.pass_filenames).toBe(false);
    }
  });

  it('runs the image of this version, so `rev: vX.Y.Z` runs X.Y.Z', () => {
    const docker = hooks.find((hook) => hook.language === 'docker_image');
    expect(docker?.entry).toBe(`ghcr.io/archtrail/archtrail:${version} validate`);
  });

  it('runs when a file archtrail reads changes, and only then', () => {
    const paths = [
      'docs/architecture/context.puml',
      'a/b.plantuml',
      'c.pu',
      'flows/order.mmd',
      'x.mermaid',
      'arch/system.drawio',
      'arch/workspace.dsl',
      'arch/edge.d2',
      'arch/flow.drawio.svg',
      'images/logo.svg',
      'arch/old.drawio.png',
      'README.md',
      'src/index.ts',
      'package.json',
      'docs/a.puml.bak',
      'notes.txt',
    ];
    const watched = [...METADATA_FILES, ...CONFIG_FILES].map((name) => `docs/sub/${name}`);
    for (const hook of hooks) {
      // pre-commit matches with Python's re.search; this pattern means the same in JS.
      const files = new RegExp(hook.files);
      for (const path of paths) expect(files.test(path), path).toBe(isDiagramFile(path));
      for (const path of watched) expect(files.test(path), path).toBe(true);
      expect(files.test('docs/myarchitecture.yml')).toBe(false);
    }
  });
});
