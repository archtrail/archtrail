<p align="center">
  <a href="https://archtrail.github.io/archtrail/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="brand/logo-wordmark-dark.svg">
      <img src="brand/logo-wordmark.svg" alt="archtrail" height="64">
    </picture>
  </a>
</p>

<p align="center">
  <strong>Architecture changes get reviewed like code: diagrams next to your code, visual diffs in every pull request, one catalog for your whole organization.</strong>
</p>

<p align="center">
  <a href="https://github.com/archtrail/archtrail/actions/workflows/ci.yml"><img src="https://github.com/archtrail/archtrail/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-1d2124.svg" alt="License: Apache-2.0"></a>
  <a href="https://archtrail.github.io/archtrail/"><img src="https://img.shields.io/badge/docs-archtrail-1d2124.svg" alt="Docs"></a>
  <a href="https://archtrail.github.io/archtrail/demo/"><img src="https://img.shields.io/badge/demo-live-d23a26.svg" alt="Live demo"></a>
</p>

<p align="center">
  <a href="https://archtrail.github.io/archtrail/">Docs</a> ·
  <a href="https://archtrail.github.io/archtrail/demo/">Live demo</a> ·
  <a href="#example">Example</a> ·
  <a href="#install">Install</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="https://github.com/archtrail/archtrail/discussions">Discussions</a>
</p>

## What is archtrail?

archtrail brings architecture into code review. Change a diagram in a pull request and everyone sees what changed in the architecture, who changed it and why, in the same place they review the code.

You keep writing diagrams the way you already do: PlantUML, Mermaid, D2, draw.io or Structurizr DSL, in files next to your code. archtrail finds them, renders them and publishes them as a website your whole team can browse, every diagram on its own page, searchable, with its complete history from git. Architecture documentation is reviewed and versioned like code instead of going stale in a wiki.

<p align="center">
  <a href="https://archtrail.github.io/archtrail/demo/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/site-index-dark.png">
      <img src="docs/guide/images/site-index.png" alt="The archtrail demo site: tabs for 6 diagrams, 21 elements and 5 decisions above a search box with owner, domain and tag filters, and the diagrams grouped into General, Payments and Platform sections, laid out like sheets of an architectural drawing set." width="840">
    </picture>
  </a>
</p>

> **Status: early development, before v1.0.** Everything under [What you get today](#what-you-get-today) is in the latest release, [v0.7.0](https://github.com/archtrail/archtrail/releases/latest), and runs the [live demo](https://archtrail.github.io/archtrail/demo/), unless it says otherwise. Commands and options may still change before v1.0; the [`architecture.json` format](https://archtrail.github.io/archtrail/p/reference-manifest.html#compatibility) will not. What comes next is on the [roadmap](ROADMAP.md).

## What you get today

**A static website from your diagrams**, built with one command, `archtrail build`, and checked with `archtrail validate`:

- **Diagrams, Elements and Decisions**, each a tab with its count, each searchable (press `/` on any page). Searches and filters live in the URL, so a result can be shared as a link.
- **Index with search.** All diagrams on one page, grouped by folder, with instant search and filters for owner, domain and tag. Search also finds diagrams by the elements they draw.
- **A page per element.** Every service, database and person your diagrams show gets a page: which diagrams it appears in (with the line), its owners, and what it talks to. The elements list has a search and a filter by kind. Search "Orders DB" to answer "where does it appear?".
- **Decisions next to the diagrams.** Architecture Decision Records (MADR or adr-tools) get their own pages and a searchable list, linked from the diagrams they explain and the elements they name, so a diagram answers "why does it look like this?".
- **A page per diagram.** Pan, zoom, fit to screen, fullscreen and a source view, plus panels for its elements (`e`), decisions (`d`) and revisions (`h`), all usable from the keyboard.
- **Revision history from git.** Every committed version of every diagram, plus uncommitted changes. Step through them with `[` and `]` to see how the architecture evolved, who changed it and why.
- **Light and dark themes** that follow the system setting.
- **Static files only.** Host it anywhere: GitHub Pages, S3, an internal web server. Links are relative, so it works under any sub-path.
- **Ownership.** Say who owns each diagram, its domain and tags in an `architecture.yml` per folder or in Markdown front matter. Search finds diagrams by team, and `validate` can require an owner on every diagram.
- **Docs pages.** A folder of Markdown (guides, runbooks, arc42) becomes a Docs tab next to the diagrams, with links between them. The [archtrail docs](https://archtrail.github.io/archtrail/) are built this way.
- **`architecture.json`**, a machine-readable manifest of every diagram, with its metadata, last change and the repository it comes from, plus the model: every element and relation, merged across diagrams. A [JSON Schema](packages/core/schema/architecture.schema.json) describes it, so any language can read it.

**Review of architecture changes**, like code review:

- **`archtrail diff`** shows what a branch changed in the architecture: elements and relations added, removed or changed, per diagram, with before/after images where only the changes stay at full strength.
- **One pull request comment**, updated on every push, by the [archtrail Action](https://github.com/archtrail/action): the diff, the images, the owners of each changed diagram (from `architecture.yml` or `CODEOWNERS`) and links to the tickets it names. Safe on pull requests from forks. On GitLab, a [CI template](https://archtrail.github.io/archtrail/p/guides-gitlab.html) writes the same as a merge request note, and on [Bitbucket](https://archtrail.github.io/archtrail/p/guides-bitbucket.html) as a comment.
- **Strict mode** fails a pull request that changes code your diagrams describe without updating them.
- **An audit trail**, `archtrail report`: every change to each diagram with its pull request, approvers, tickets and decisions, attached to every GitHub Release as evidence for ISO 27001, SOC 2, DORA or NIS2 audits.
- **Webhooks and connectors**, `archtrail notify`: `architecture.changed`, `architecture.merged` and `report.published` events, signed, with a JSON Schema, for n8n, Zapier, Power Automate or your own scripts. Built in: a Slack or Teams message that mentions the owners of what changed, and a comment on the Jira or Linear issue when the change is merged.

**One hub for many repositories**, `archtrail hub build`:

- **A site plan of the organization:** every repository's system in its domain's lane, with arrows between systems drawn in any repository's diagrams or declared with `dependsOn`.
- **A page per system** with the systems that use it, the ones it uses, and under each arrow the diagram and line that drew it.
- **Owners and search** across every system, element, diagram and decision.
- **Private repositories through a token:** the hub clones repositories itself, or downloads a published `architecture.json`. Backstage `catalog-info.yaml` files are read as they are.

**Architecture for AI coding agents**, `archtrail mcp`: an MCP server that tells Claude Code, Cursor or Copilot which systems exist, who owns them, what depends on what, where an element is drawn (file and line) and which decisions shaped it, and checks the agent's diagram edits before it commits. On one repository or a whole hub. `archtrail init --agents` adds the rules to `AGENTS.md`, `CLAUDE.md`, Cursor and Copilot, and the pull request comment marks the diagrams an agent changed.

**Not released yet**, built and tested in this repository: a [VS Code extension](packages/vscode) (preview, diff with the base branch, problems on save), a [Backstage plugin](packages/backstage) that shows an entity's diagrams, and [wrappers](wrappers) for pip, `dotnet tool`, Maven and Gradle.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/element-page-dark.png">
    <img src="docs/guide/images/element-page.png" alt="The page of the Order Service element in the archtrail demo: its owners, domains and tags, the three diagrams it appears in with file and line, and its relations to Fraud Service, Kafka, Order Events, Orders DB and Payment Service, each linking to the diagrams that draw it." width="840">
  </picture>
  <br>
  <sub>An element page: where <em>Order Service</em> appears, who owns it and what it talks to, merged across PlantUML and Mermaid diagrams.</sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/diagram-decisions-dark.png">
    <img src="docs/guide/images/diagram-decisions.png" alt="The Checkout sequence diagram in the archtrail demo with its Decisions panel open: two records linked to the diagram and two more that name its elements, each with its status (accepted, proposed, superseded) and date." width="840">
  </picture>
  <br>
  <sub>A diagram with its decisions panel open (<code>d</code>): the records that shaped it, and those naming its elements.</sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/diagram-revisions-dark.png">
    <img src="docs/guide/images/diagram-revisions.png" alt="A diagram page in the archtrail demo: the Platform Context diagram on the right and, on the left, its four revisions from git, each with commit message, hash, author and date. The current revision is marked with a red triangle." width="840">
  </picture>
  <br>
  <sub>A diagram page with its revision panel open (<code>h</code>): four commits changed this diagram; the current one is marked in red.</sub>
</p>

## Example

### 1. Write diagrams next to your code

Any folder works; `docs/architecture` is the default. Each subfolder becomes a section of the site. `archtrail init` sets this up for you, with an example diagram, a config file and a GitHub workflow that publishes the site to GitHub Pages.

````text
your-service/
├── src/
├── docs/architecture/
│   ├── payments/
│   │   ├── architecture.yml ← owner: payments-team (optional)
│   │   ├── checkout.md      ← Markdown with ```mermaid or ```plantuml blocks
│   │   └── refund.puml      ← PlantUML
│   └── platform/
│       └── deployment.mmd   ← Mermaid
├── docs/adr/
│   └── 0001-use-kafka.md    ← decision records, found automatically (optional)
└── archtrail.config.yml     ← optional
````

A Markdown file can hold several diagrams with prose around them. Each block becomes its own page, titled after the heading above it:

````markdown
# Checkout

How a customer order turns into a captured payment.

## Checkout sequence

```mermaid
sequenceDiagram
    actor Customer
    participant Orders as Order Service
    participant Payments as Payment Service
    Customer->>Orders: Place order
    Orders->>Payments: Authorize amount
    Payments-->>Orders: Authorization id
```
````

### 2. Preview it while you draw

```sh
archtrail serve
```

The site opens on <http://127.0.0.1:4000> and reloads whenever you save a diagram.

### 3. Build the site

```sh
archtrail build
```

```text
Built 3 diagram pages and 12 versions into /your-service/_site
```

`_site/` now holds the website: open `_site/index.html`, or publish the folder.

### 4. See what a branch changed

```sh
archtrail diff origin/main...HEAD
```

```text
~ Checkout sequence  payments/checkout.md
    + Fraud Service
    + Order Service → Fraud Service: "Screen order"
    + Fraud Service → Order Service: "Risk score: low"
~ Platform Context  platform/context.puml
    + Fraud Service (component)
    + Order Service → Fraud Service
```

Not a text diff of the sources: the elements and relations each diagram gained, lost or changed. `--format markdown` writes it for a pull request comment, `--format json` for scripts.

On GitHub, the [archtrail Action](https://github.com/archtrail/action) posts this as one comment on every pull request, with the owners of the changed diagrams and links to the tickets it names, and `archtrail init` sets it up. `archtrail report` turns the history into an audit trail (who changed what, in which pull request, approved by whom), attached to every release; `archtrail notify` sends the same events to n8n, Zapier or your own endpoint.

With `--images <dir>` it also draws each changed diagram before and after, marked like a revised drawing: what did not change fades back, new elements are framed `NEW`, changed ones `CHANGED`, removed ones `REMOVED` on the before image.

<p align="center">
  <img src="docs/guide/images/visual-diff.png" alt="The Platform Context diagram of the archtrail demo before and after a pull request. On the after image everything is faded except Fraud Service and Order Events, each framed in red and tagged NEW." width="840">
  <br>
  <sub>Before and after the pull request that added fraud screening and an event broker: only what changed stays at full strength.</sub>
</p>

### 5. Optional: a config file

Settings you would otherwise repeat on every call go in `archtrail.config.yml`:

```yaml
source: docs/architecture
out: _site
title: Payments Architecture
ignore: [drafts, "*.wip.puml"]
plantuml:
  jar: tools/plantuml.jar # or server: http://localhost:8080
# kroki: # or a Kroki server, instead of plantuml
#   server: http://localhost:8000
```

All options are in the [configuration reference](https://archtrail.github.io/archtrail/p/reference-configuration.html).

## Supported diagrams

| File                        | Format                                                                | Rendered                          |
| --------------------------- | --------------------------------------------------------------------- | --------------------------------- |
| `.mmd`, `.mermaid`          | Mermaid                                                               | in the browser                    |
| `.puml`, `.plantuml`, `.pu` | PlantUML                                                              | at build time, see below          |
| `.md`                       | every ` ```mermaid `, ` ```plantuml `, ` ```puml ` or ` ```d2 ` block | as the block's format             |
| `.drawio.svg`, `.drawio`    | draw.io                                                               | at build time, built in           |
| `.d2`                       | D2                                                                    | at build time, with `d2` or Kroki |
| `.dsl`                      | Structurizr DSL, one diagram per view                                 | at build time, as C4-PlantUML     |

Any diagram renders. archtrail also reads a subset of each language to know which elements and relations a diagram contains:

- Mermaid: flowcharts and sequence diagrams (`architecture-beta` diagrams too, from the next release);
- PlantUML: component, deployment and sequence diagrams, and C4-PlantUML;
- draw.io: labelled shapes and the arrows between them;
- Structurizr DSL: the model and views of a workspace;
- D2: shapes, containers and connections.

Diagrams outside the subset (a Gantt chart, a class diagram) still get a page, just without elements. The subset is specified in [supported syntax](https://archtrail.github.io/archtrail/p/reference-supported-syntax.html).

PlantUML is rendered by a `plantuml.jar` on your machine, or by a [Kroki](https://kroki.io) or PlantUML server **you** run. Kroki needs no Java where the site is built: `docker run -p 8000:8000 yuzutech/kroki`. archtrail has no default server and refuses the public ones (`kroki.io`, `plantuml.com`) unless you pass `--allow-public-server`, because your architecture would leave your network. Without a renderer, PlantUML pages show their source with a note that rendering is not configured, and `build` exits with an error. The [rendering guide](https://archtrail.github.io/archtrail/p/guides-rendering.html) has the details.

## Install

Pick whichever fits your project. Only npm needs Node.js; the others bring what they need:

```sh
# Linux, macOS: a standalone build with Node.js inside
curl -fsSL https://raw.githubusercontent.com/archtrail/archtrail/main/install.sh | sh

# Windows (PowerShell)
irm https://raw.githubusercontent.com/archtrail/archtrail/main/install.ps1 | iex

# Homebrew (macOS, Linux)
brew install archtrail/tap/archtrail

# Scoop (Windows)
scoop bucket add archtrail https://github.com/archtrail/scoop-bucket
scoop install archtrail/archtrail

# Docker, with Java, PlantUML and a browser for Mermaid included: any CI, any language
docker run --rm -v "$PWD:/work" -w /work ghcr.io/archtrail/archtrail build

# npm, in a Node.js project
npm install --save-dev @archtrail/cli
```

How releases are made: [RELEASING.md](RELEASING.md).

## Run from source

Run archtrail from source to use what is on `main` before it is released. You need Node.js 22+ and [pnpm](https://pnpm.io); for PlantUML, also Java, Graphviz and [`plantuml.jar`](https://plantuml.com/download), or a Kroki server.

```sh
git clone https://github.com/archtrail/archtrail.git
cd archtrail
pnpm install
pnpm build

# archtrail's own site, from docs/, into _site
PLANTUML_JAR=/path/to/plantuml.jar pnpm site

# the demo site, from examples/, into _site/demo
PLANTUML_JAR=/path/to/plantuml.jar pnpm demo

# or your own diagrams
node packages/cli/dist/bin.js build /path/to/your-repo/docs/architecture -o /path/to/site
```

Revision history needs the full git history. In CI, check out with `fetch-depth: 0`.

## Where it is going

archtrail is built in small, usable releases. The [roadmap](ROADMAP.md) has the full plan, with what "done" means for each step.

| Release  | What it added                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **v0.1** | The static site, revision history from git, the live demo                                                                              |
| **v0.2** | The CLI (`build`, `validate`, `init`, `serve`), the config file, standalone binaries, a Docker image and npm packages                  |
| **v0.3** | A model of each diagram, element pages, search by element; decision records linked to the diagrams                                     |
| **v0.4** | Review: `archtrail diff`, marked before/after images, the pull request comment, strict mode, the audit report, webhooks                |
| **v0.5** | The hub for many repositories, the MCP server for AI coding agents, `init --agents`                                                    |
| **v0.6** | draw.io, D2 and Structurizr DSL; Docs pages; GitLab and Bitbucket comments; Slack, Teams, Jira and Linear connectors; pre-commit hooks |
| **v0.7** | Page URLs that include the file extension, and fixes from testing end to end; Homebrew and Scoop                                       |
| **v1.0** | Next: the Action on the GitHub Marketplace, winget, and the VS Code extension, Backstage plugin and wrappers published                 |

archtrail works in any project, whatever its language. It reads diagrams, not code, and ships as a standalone binary and a Docker image, so Java, Python, Go or .NET teams never need Node.js.

## How it compares

The [full comparison](https://archtrail.github.io/archtrail/p/compared.html) covers Structurizr, Backstage, Kroki and wikis in more detail.

- **Wikis and drawing tools** (Confluence, Miro, draw.io files kept outside the repository): diagrams live far from the code and changes to them go unreviewed, so they drift. With archtrail they live in the repository and change in the same pull request as the code.
- **[Structurizr](https://structurizr.com)** asks you to model the architecture in its DSL first. archtrail starts from the diagrams teams already have, in whichever of the five languages, and reads Structurizr workspaces too.
- **[Kroki](https://kroki.io) and PlantUML servers** render one diagram to an image. archtrail builds the whole site around them: history, elements, decisions, reviewed diffs and a catalog. It can use your own Kroki server as its renderer.

## Packages

| Package                                                   | Version     | Purpose                                                                                                        |
| --------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| [`@archtrail/cli`](packages/cli)                          | 0.7.0       | The `archtrail` command, also as standalone binaries and the Docker image `ghcr.io/archtrail/archtrail`        |
| [`@archtrail/core`](packages/core)                        | 0.7.0       | Discover, parse and model diagrams; diff them; read decisions, CODEOWNERS and git history                      |
| [`@archtrail/viewer`](packages/viewer)                    | 0.7.0       | The static diagram site, the hub site and the marked diff images                                               |
| [`@archtrail/hub`](packages/hub)                          | 0.7.0       | Collect manifests of many repositories; catalog, search, cross-system dependency graph                         |
| [`archtrail/action`](https://github.com/archtrail/action) | v0.4.0      | GitHub Action: pull request comment, strict mode, release report, Pages, webhooks and connectors, hub dispatch |
| [VS Code extension](packages/vscode)                      | unpublished | Preview, diff with the base branch, problems on save                                                           |
| [Backstage plugin](packages/backstage)                    | unpublished | An entity's diagrams, arrows and decisions, from `architecture.json`                                           |
| [Wrappers](wrappers)                                      | unpublished | pip, `dotnet tool`, Maven and Gradle plugins that run the standalone release                                   |

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and look for issues labelled [`good first issue`](https://github.com/archtrail/archtrail/labels/good%20first%20issue). Questions and ideas go to the [discussions](https://github.com/archtrail/archtrail/discussions).

## License

[Apache-2.0](LICENSE)
