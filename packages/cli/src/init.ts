import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { CliIo } from './io.js';
import { DEFAULT_CACHE_DIR, DEFAULT_SOURCE_DIR, parseCommandArgs } from './options.js';

export const INIT_HELP = `Usage: archtrail init [options]

Sets up archtrail in the current directory:
  ${DEFAULT_SOURCE_DIR}/overview.md   an example diagram to start from
  archtrail.config.yml                the settings for build and validate
  .github/workflows/architecture.yml  validates on pull requests, publishes to GitHub Pages
and adds _site/ and ${DEFAULT_CACHE_DIR}/ to .gitignore. Existing files are left alone.

Options:
      --source <dir>         Diagrams directory (default: ${DEFAULT_SOURCE_DIR})
  -t, --title <text>         Site title (default: the directory name + " Architecture")
      --no-workflow          Do not create the GitHub Actions workflow
  -f, --force                Overwrite files that already exist
  -h, --help                 Show this help`;

const INIT_OPTIONS = {
  source: { type: 'string' },
  title: { type: 'string', short: 't' },
  workflow: { type: 'boolean', default: true },
  force: { type: 'boolean', short: 'f' },
  help: { type: 'boolean', short: 'h' },
} as const;

/** Docker image the generated workflow runs. It carries Java, PlantUML and git. */
export const DOCKER_IMAGE = 'ghcr.io/archtrail/archtrail:0';

export async function initCommand(args: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseCommandArgs(args, INIT_OPTIONS);
  if (values.help) {
    io.stdout(INIT_HELP);
    return 0;
  }
  if (positionals.length > 0) {
    io.stderr(`archtrail init takes no arguments, got: ${positionals.join(' ')}`);
    return 2;
  }

  const source = toPosix(values.source ?? DEFAULT_SOURCE_DIR).replace(/\/+$/, '');
  const title = values.title ?? `${basename(io.cwd)} Architecture`;
  const files: [string, string][] = [
    [join(source, 'overview.md'), overviewDiagram()],
    ['archtrail.config.yml', configFile(source, title)],
  ];
  if (values.workflow) files.push(['.github/workflows/architecture.yml', workflowFile(source)]);

  for (const [path, content] of files) {
    const target = resolve(io.cwd, path);
    const existed = await exists(target);
    if (existed && !values.force) {
      io.stdout(`  skip    ${toPosix(path)} (exists; --force overwrites it)`);
      continue;
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
    io.stdout(`  ${existed ? 'replace' : 'create '} ${toPosix(path)}`);
  }
  const ignored = await addToGitignore(io.cwd, ['_site/', `${DEFAULT_CACHE_DIR}/`]);
  if (ignored.length > 0) io.stdout(`  update  .gitignore (${ignored.join(', ')})`);

  io.stdout(`
Next:
  archtrail validate   check the diagrams
  archtrail build      write the site to _site/`);
  if (values.workflow) {
    io.stdout(`
To publish on every push to main: in the repository settings, under
Pages > Build and deployment, set Source to "GitHub Actions".`);
  }
  return 0;
}

async function exists(path: string): Promise<boolean> {
  try {
    await readFile(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Adds directories (written as `name/`) to `.gitignore`, creating it if needed, unless
 * an equivalent entry is there already. Returns the entries it added.
 */
async function addToGitignore(cwd: string, dirs: readonly string[]): Promise<string[]> {
  const path = join(cwd, '.gitignore');
  const current = (await exists(path)) ? await readFile(path, 'utf8') : '';
  const lines = new Set(current.split(/\r?\n/).map((line) => line.trim()));
  const missing = dirs.filter((dir) => {
    const name = dir.replace(/\/$/, '');
    return ![name, `${name}/`, `/${name}`, `/${name}/`].some((entry) => lines.has(entry));
  });
  if (missing.length === 0) return [];
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  await writeFile(path, `${current}${separator}${missing.map((dir) => `${dir}\n`).join('')}`);
  return missing;
}

function toPosix(path: string): string {
  return path.replaceAll('\\', '/');
}

function overviewDiagram(): string {
  return `# Overview

Start here: this is an example diagram, replace it with your own. Every Mermaid
or PlantUML code block in a Markdown file becomes a page on the site, titled
after the heading above it. Plain .mmd and .puml files work too. Each subfolder
of this directory becomes a section of the site.

## System context

\`\`\`mermaid
flowchart LR
    user([Customer])
    subgraph system [Our system]
        web[Web App]
        api[API]
        db[(Database)]
    end
    payments[Payment Provider]

    user -->|uses| web
    web -->|calls| api
    api -->|reads and writes| db
    api -->|charges cards via| payments
\`\`\`
`;
}

function configFile(source: string, title: string): string {
  return `# archtrail settings, used by \`archtrail build\` and \`archtrail validate\`.
# Every key is optional. Reference: https://github.com/archtrail/archtrail/tree/main/packages/cli#configuration

source: ${source}
out: _site
title: ${JSON.stringify(title)}

# Skip drafts and work in progress (glob patterns, relative to source):
# ignore:
#   - drafts
#   - "*.wip.puml"

# PlantUML is rendered by a plantuml.jar or a PlantUML server you run.
# The Docker image used in CI already includes PlantUML.
# plantuml:
#   jar: tools/plantuml.jar
#   # server: http://localhost:8080
`;
}

function workflowFile(source: string): string {
  return `# Validates architecture diagrams on every pull request and publishes them to
# GitHub Pages on every push to main. Created by \`archtrail init\`.
name: Architecture

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: architecture-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # full history, for each diagram's revisions

      # Rendered diagrams, so unchanged ones are not rendered again on the next run.
      - uses: actions/cache@v6
        with:
          path: ${DEFAULT_CACHE_DIR}
          key: archtrail-\${{ hashFiles('${source}/**') }}
          restore-keys: archtrail-

      - name: Validate diagrams
        uses: docker://${DOCKER_IMAGE}
        with:
          args: validate --format github

      - name: Build site
        uses: docker://${DOCKER_IMAGE}
        with:
          args: build

      - uses: actions/upload-pages-artifact@v5
        if: github.event_name != 'pull_request'
        with:
          path: _site

  deploy:
    if: github.event_name != 'pull_request'
    needs: build
    runs-on: ubuntu-latest
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v5
`;
}
