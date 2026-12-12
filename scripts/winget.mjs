#!/usr/bin/env node
// Writes the winget manifests of a release, for a pull request to microsoft/winget-pkgs:
//   <out>/manifests/a/archtrail/archtrail/<version>/archtrail.archtrail*.yaml
//
// Usage: node scripts/winget.mjs [--version 0.8.0] [--sums release/SHA256SUMS] [--out release/winget]
// The checksum comes from --sums, else from the SHA256SUMS of the GitHub release.
// The Release workflow sends later versions with Komac; this script is for the first
// submission and for checking manifests with `winget validate`.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const ID = 'archtrail.archtrail';
const SCHEMA = '1.28.0';

const { values } = parseArgs({
  options: {
    version: { type: 'string' },
    sums: { type: 'string' },
    out: { type: 'string', default: 'release/winget' },
  },
});
const version =
  values.version?.replace(/^v/, '') ??
  JSON.parse(await readFile(join(ROOT, 'packages/cli/package.json'), 'utf8')).version;
const base = `https://github.com/archtrail/archtrail/releases/download/v${version}`;
const archive = `archtrail-${version}-win-x64`;

const sums = values.sums
  ? await readFile(resolve(values.sums), 'utf8')
  : await download(`${base}/SHA256SUMS`);
const sha256 = sums
  .split('\n')
  .find((line) => line.trim().endsWith(` ${archive}.zip`))
  ?.split(' ')[0];
if (!sha256) throw new Error(`No checksum for ${archive}.zip`);

const header = (type) =>
  `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${SCHEMA}.schema.json\n\n` +
  `PackageIdentifier: ${ID}\nPackageVersion: ${version}\n`;
const footer = (type) => `ManifestType: ${type}\nManifestVersion: ${SCHEMA}\n`;

const manifests = {
  [`${ID}.yaml`]: `${header('version')}DefaultLocale: en-US\n${footer('version')}`,
  [`${ID}.installer.yaml`]: `${header('installer')}InstallerType: zip
NestedInstallerType: portable
Commands:
- archtrail
Installers:
- Architecture: x64
  NestedInstallerFiles:
  - RelativeFilePath: ${archive}\\bin\\archtrail.exe
    PortableCommandAlias: archtrail
  InstallerUrl: ${base}/${archive}.zip
  InstallerSha256: ${sha256.toUpperCase()}
${footer('installer')}`,
  [`${ID}.locale.en-US.yaml`]: `${header('defaultLocale')}PackageLocale: en-US
Publisher: archtrail
PublisherUrl: https://github.com/archtrail
PublisherSupportUrl: https://github.com/archtrail/archtrail/issues
PackageName: archtrail
PackageUrl: https://archtrail.github.io/archtrail/
License: Apache-2.0
LicenseUrl: https://github.com/archtrail/archtrail/blob/main/LICENSE
ShortDescription: Review architecture changes like code, with diagrams kept next to the code.
Description: |-
  archtrail reads the architecture diagrams a repository already has (PlantUML, Mermaid,
  Structurizr, D2, draw.io) and builds a browsable site from them, checks them on every
  pull request and shows what changed as a visual diff. A hub gathers many repositories
  into one catalog. This build includes Node.js; rendering PlantUML locally also needs
  Java and plantuml.jar, or a Kroki server.
Moniker: archtrail
Tags:
- architecture
- c4
- diagrams
- documentation
- mermaid
- plantuml
ReleaseNotesUrl: https://github.com/archtrail/archtrail/releases/tag/v${version}
Documentations:
- DocumentLabel: Documentation
  DocumentUrl: https://archtrail.github.io/archtrail/
${footer('defaultLocale')}`,
};

const dir = resolve(ROOT, values.out, 'manifests/a/archtrail/archtrail', version);
await mkdir(dir, { recursive: true });
for (const [name, content] of Object.entries(manifests)) {
  await writeFile(join(dir, name), content);
}
console.log(dir);

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}
