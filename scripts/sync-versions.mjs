// Gives everything versioned outside npm the version being released. Run by
// `pnpm version-packages`, after `changeset version`:
// - the Docker pre-commit hook names the image of that version, so a project pinned to
//   `rev: vX.Y.Z` runs archtrail X.Y.Z;
// - each native wrapper (wrappers/) runs the archtrail version it carries.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('packages/cli/package.json', 'utf8'));

/** Replaces every match of `pattern` (whose first group is kept) with that group and the version. */
function update(file, pattern) {
  const before = readFileSync(file, 'utf8');
  const after = before.replace(pattern, `$1${version}`);
  if (!before.match(pattern)) throw new Error(`${file}: no version to update (${pattern})`);
  if (after !== before) writeFileSync(file, after);
}

update('.pre-commit-hooks.yaml', /(ghcr\.io\/archtrail\/archtrail:)[^\s]+/g);
update('wrappers/python/src/archtrail/__init__.py', /(__version__ = ")[^"]+(?=")/g);
update('wrappers/dotnet/Archtrail.Tool.csproj', /(<Version>)[^<]+(?=<\/Version>)/g);
// The parent POM's own version and each module's reference to it.
for (const pom of [
  'wrappers/jvm/pom.xml',
  'wrappers/jvm/launcher/pom.xml',
  'wrappers/jvm/maven-plugin/pom.xml',
]) {
  update(pom, /(<artifactId>archtrail-parent<\/artifactId>\s*<version>)[^<]+(?=<\/version>)/g);
}
update('wrappers/jvm/gradle-plugin/build.gradle.kts', /(^version = ")[^"]+(?=")/gm);
update(
  'wrappers/jvm/README.md',
  /(<artifactId>archtrail-maven-plugin<\/artifactId>\s*<version>)[^<]+(?=<\/version>)/g,
);
update('wrappers/jvm/README.md', /(id\("io\.github\.archtrail"\) version ")[^"]+(?=")/g);
