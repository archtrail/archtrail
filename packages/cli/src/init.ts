import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { initAgents } from './init-agents.js';
import type { CliIo } from './io.js';
import { DEFAULT_CACHE_DIR, DEFAULT_SOURCE_DIR, parseCommandArgs } from './options.js';

export const INIT_HELP = `Usage: archtrail init [options]

Sets up archtrail in the current directory:
  ${DEFAULT_SOURCE_DIR}/overview.md   an example diagram to start from
  archtrail.config.yml                the settings for build and validate
  .github/workflows/architecture.yml  validates on pull requests, publishes to GitHub Pages
  .github/workflows/architecture-diff.yml, -comment.yml, -cleanup.yml
                                      comment each pull request's architecture changes,
                                      with before/after images (archtrail/action)
  .github/workflows/architecture-report.yml
                                      attach an audit report to every release
and adds _site/ and ${DEFAULT_CACHE_DIR}/ to .gitignore. Existing files are left alone.

With --hub, sets up a hub repository instead, which gathers many repositories:
  archtrail.hub.yml                       the repositories to gather
  .github/workflows/architecture-hub.yml  builds the hub every night, on demand and
                                          when a repository publishes; GitHub Pages

Options:
      --source <dir>         Diagrams directory (default: ${DEFAULT_SOURCE_DIR})
  -t, --title <text>         Site title (default: the directory name + " Architecture")
      --no-workflow          Do not create any GitHub Actions workflow
      --no-review            Only the validate-and-publish workflow, without the pull
                             request comment and the release report
      --hub                  Set up a hub repository (see above)
      --agents               Tell AI coding agents to keep the diagrams current: adds
                             the rules to AGENTS.md, CLAUDE.md, Cursor rules and Copilot
                             instructions, and the archtrail MCP server to .mcp.json.
                             Run again to update them; the rest of each file stays
  -f, --force                Overwrite files that already exist
  -h, --help                 Show this help`;

const INIT_OPTIONS = {
  source: { type: 'string' },
  title: { type: 'string', short: 't' },
  workflow: { type: 'boolean', default: true },
  review: { type: 'boolean', default: true },
  force: { type: 'boolean', short: 'f' },
  hub: { type: 'boolean' },
  agents: { type: 'boolean' },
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

  if (values.hub && values.agents) {
    io.stderr('Pass --hub or --agents, not both: run init once for each.');
    return 2;
  }
  if (values.hub) return initHub(io, values);
  if (values.agents) return initAgents(io, values);

  const source = toPosix(values.source ?? DEFAULT_SOURCE_DIR).replace(/\/+$/, '');
  const title = values.title ?? `${basename(io.cwd)} Architecture`;
  const files: [string, string][] = [
    [join(source, 'overview.md'), overviewDiagram()],
    ['archtrail.config.yml', configFile(source, title)],
  ];
  if (values.workflow) {
    files.push(['.github/workflows/architecture.yml', workflowFile(source)]);
    if (values.review) files.push(...reviewWorkflows());
  }

  await writeFiles(io, files, values.force);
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

async function writeFiles(
  io: CliIo,
  files: readonly [string, string][],
  force: boolean | undefined,
): Promise<void> {
  for (const [path, content] of files) {
    const target = resolve(io.cwd, path);
    const existed = await exists(target);
    if (existed && !force) {
      io.stdout(`  skip    ${toPosix(path)} (exists; --force overwrites it)`);
      continue;
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
    io.stdout(`  ${existed ? 'replace' : 'create '} ${toPosix(path)}`);
  }
}

async function initHub(
  io: CliIo,
  values: {
    title?: string | undefined;
    workflow?: boolean | undefined;
    force?: boolean | undefined;
  },
): Promise<number> {
  const title = values.title ?? `${basename(io.cwd)} Architecture`;
  const files: [string, string][] = [['archtrail.hub.yml', hubFile(title)]];
  if (values.workflow) files.push(['.github/workflows/architecture-hub.yml', hubWorkflow()]);
  await writeFiles(io, files, values.force);
  const ignored = await addToGitignore(io.cwd, ['_hub/', '.archtrail-hub/']);
  if (ignored.length > 0) io.stdout(`  update  .gitignore (${ignored.join(', ')})`);
  io.stdout(`
Next:
  1. List your repositories in archtrail.hub.yml.
  2. archtrail hub build   writes the hub to _hub/ (private repositories need
                           ARCHTRAIL_HUB_TOKEN: a token that can read them)`);
  if (values.workflow) {
    io.stdout(`  3. Add that token as the secret ARCHTRAIL_HUB_TOKEN, and under Pages > Build
     and deployment, set Source to "GitHub Actions".
  4. To update the hub as soon as a repository publishes, set the variable
     ARCHTRAIL_HUB=<this repository> and the secret ARCHTRAIL_HUB_DISPATCH_TOKEN in
     each repository (its architecture.yml workflow then notifies the hub).`);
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

      # Tells the architecture hub to gather this repository now, not at its next nightly
      # build. Set the variable ARCHTRAIL_HUB to the hub repository (owner/name) and the
      # secret ARCHTRAIL_HUB_DISPATCH_TOKEN to a token allowed to dispatch to it.
      - name: Update the architecture hub
        if: vars.ARCHTRAIL_HUB != ''
        env:
          GH_TOKEN: \${{ secrets.ARCHTRAIL_HUB_DISPATCH_TOKEN }}
          HUB: \${{ vars.ARCHTRAIL_HUB }}
          REPOSITORY: \${{ github.repository }}
        run: gh api "repos/$HUB/dispatches" -f event_type=archtrail-published -f "client_payload[repository]=$REPOSITORY"
`;
}

function hubFile(title: string): string {
  return `# The repositories this hub gathers. Reference:
# https://github.com/archtrail/archtrail/tree/main/packages/cli#archtrail-hub-build

title: ${JSON.stringify(title)}
repositories:
  # A repository the hub clones and reads (private ones need ARCHTRAIL_HUB_TOKEN):
  - archtrail/archtrail
  # With options:
  # - repository: acme/orders
  #   ref: main                    # branch or tag
  #   source: docs/architecture    # default: its archtrail.config.yml, else docs/architecture
  #   site: https://acme.github.io/orders/   # link diagrams to its published site
  # A manifest a repository publishes with its site:
  # - url: https://acme.github.io/shop/architecture.json
`;
}

function hubWorkflow(): string {
  return `# Builds the architecture hub from the repositories in archtrail.hub.yml and publishes it
# to GitHub Pages: every night, on demand, and when a repository publishes its diagrams.
# Created by \`archtrail init --hub\`.
name: Architecture hub

on:
  schedule:
    - cron: "23 4 * * *"
  workflow_dispatch:
  repository_dispatch:
    types: [archtrail-published]

permissions:
  contents: read

concurrency:
  group: architecture-hub
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      # The previous build's index: repositories that changed since are compared with it.
      - uses: actions/cache@v6
        with:
          path: .archtrail-hub
          key: archtrail-hub-\${{ github.run_id }}
          restore-keys: archtrail-hub-

      - name: Build hub
        uses: docker://${DOCKER_IMAGE}
        env:
          # A token that can read every listed repository (Contents: read).
          ARCHTRAIL_HUB_TOKEN: \${{ secrets.ARCHTRAIL_HUB_TOKEN }}
          # Optional: architecture.merged events for every repository, to n8n, Zapier, ...
          ARCHTRAIL_WEBHOOK_URL: \${{ secrets.ARCHTRAIL_WEBHOOK_URL }}
          ARCHTRAIL_WEBHOOK_SECRET: \${{ secrets.ARCHTRAIL_WEBHOOK_SECRET }}
        with:
          args: hub build --previous .archtrail-hub/hub.json --notify

      - name: Keep the index for the next build
        run: mkdir -p .archtrail-hub && cp _hub/hub.json .archtrail-hub/hub.json

      - uses: actions/upload-pages-artifact@v5
        with:
          path: _hub

  deploy:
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

/** The archtrail/action workflows: the pull request comment, split for fork safety, and the release report. */
function reviewWorkflows(): [string, string][] {
  return [
    [
      '.github/workflows/architecture-diff.yml',
      `# Compares the diagrams of every pull request with its base. Read-only: safe for pull
# requests from forks. The result is posted by architecture-comment.yml. Created by
# \`archtrail init\`.
name: Architecture diff

on:
  pull_request:

permissions:
  contents: read

jobs:
  diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: archtrail/action@v0
        # with:
        #   strict: true # fail when code marked in archtrail.config.yml changes without its diagrams
`,
    ],
    [
      '.github/workflows/architecture-comment.yml',
      `# Posts the result of "Architecture diff" as one comment on the pull request. Runs with
# write access, so it never runs code from the pull request. Created by \`archtrail init\`.
name: Architecture comment

on:
  workflow_run:
    workflows: [Architecture diff]
    types: [completed]

permissions:
  actions: read # download the diff artifact
  contents: write # preview images on the archtrail-previews branch
  pull-requests: write # the comment

concurrency:
  group: archtrail-comment-\${{ github.event.workflow_run.head_repository.full_name }}-\${{ github.event.workflow_run.head_branch }}

jobs:
  comment:
    runs-on: ubuntu-latest
    steps:
      # The default branch: its CODEOWNERS and config name owners and link tickets.
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: archtrail/action/comment@v0
`,
    ],
    [
      '.github/workflows/architecture-cleanup.yml',
      `# Removes a pull request's preview images when it is closed or merged. Runs no code from
# the pull request. Created by \`archtrail init\`.
name: Architecture cleanup

on:
  pull_request_target:
    types: [closed]

permissions:
  contents: write
  pull-requests: write

jobs:
  cleanup:
    runs-on: ubuntu-latest
    steps:
      - uses: archtrail/action/cleanup@v0
`,
    ],
    [
      '.github/workflows/architecture-report.yml',
      `# Attaches the architecture audit report to every release: each change to each diagram
# since the previous release, with pull requests, approvals and decisions. Created by
# \`archtrail init\`.
name: Architecture report

on:
  release:
    types: [published]

permissions:
  contents: write # upload the report to the release
  pull-requests: read # approvals

jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: archtrail/action/report@v0
`,
    ],
  ];
}
