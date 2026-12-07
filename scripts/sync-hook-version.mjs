// Points the Docker pre-commit hook at the image of the version being released, so a
// project pinned to `rev: vX.Y.Z` runs archtrail X.Y.Z. Run by `pnpm version-packages`.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('packages/cli/package.json', 'utf8'));
const file = '.pre-commit-hooks.yaml';
const before = readFileSync(file, 'utf8');
const after = before.replace(/(ghcr\.io\/archtrail\/archtrail:)[^\s]+/g, `$1${version}`);
if (after === before && !before.includes(`archtrail:${version} `)) {
  throw new Error(`${file}: no ghcr.io/archtrail/archtrail image tag to update`);
}
writeFileSync(file, after);
