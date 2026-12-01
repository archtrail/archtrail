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
  <a href="https://archtrail.github.io/archtrail/"><img src="https://img.shields.io/badge/demo-live-d23a26.svg" alt="Live demo"></a>
</p>

<p align="center">
  <a href="https://archtrail.github.io/archtrail/">Live demo</a> ·
  <a href="#example">Example</a> ·
  <a href="#try-it">Try it</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="https://github.com/archtrail/archtrail/discussions">Discussions</a>
</p>

## What is archtrail?

archtrail brings architecture into code review. Change a diagram in a pull request and everyone sees what changed in the architecture, who changed it and why, in the same place they review the code.

You keep writing diagrams the way you already do: PlantUML and Mermaid, in plain text files next to your code. archtrail finds them, renders them and publishes them as a website your whole team can browse, every diagram on its own page, searchable, with its complete history from git. Architecture documentation is reviewed and versioned like code instead of going stale in a wiki.

<p align="center">
  <a href="https://archtrail.github.io/archtrail/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/site-index-dark.png">
      <img src="docs/images/site-index.png" alt="The archtrail demo site: a searchable index of six diagrams grouped into General, Payments and Platform sections, laid out like sheets of an architectural drawing set." width="840">
    </picture>
  </a>
</p>

> **Status: early development.** Everything under [What you get today](#what-you-get-today) works and runs the [live demo](https://archtrail.github.io/archtrail/). Nothing is published to npm yet: to use it now, run it [from source](#try-it). The rest is on the [roadmap](ROADMAP.md).

## What you get today

**A static website from your diagrams**, built with one command, `archtrail build`, and checked with `archtrail validate`:

- **Index with search.** All diagrams on one page, grouped by folder, with instant search (press `/`) and filters for owner, domain and tag.
- **Decisions next to the diagrams.** Architecture Decision Records (MADR or adr-tools) get their own pages, linked from the diagrams they explain and the services they name, so a diagram answers "why does it look like this?".
- **A page per element.** Every service, database and person your diagrams show gets a page: which diagrams it appears in, and what it talks to. Search "Orders DB" to answer "where does it appear?".
- **A page per diagram.** Pan, zoom, fit to screen, fullscreen and a source view, all usable from the keyboard.
- **Revision history from git.** Every committed version of every diagram, plus uncommitted changes. Step through them with `[` and `]` to see how the architecture evolved, who changed it and why.
- **Light and dark themes** that follow the system setting.
- **Static files only.** Host it anywhere: GitHub Pages, S3, an internal web server. Links are relative, so it works under any sub-path.
- **Ownership.** Say who owns each diagram, its domain and tags in an `architecture.yml` per folder or in Markdown front matter. Search finds diagrams by team, and `validate` can require an owner on every diagram.
- **`architecture.json`**, a machine-readable manifest of every diagram, with its metadata, last change and the repository it comes from, plus the model: every element and relation, merged across diagrams. A [JSON Schema](packages/core/schema/architecture.schema.json) describes it, so any language can read it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/diagram-revisions-dark.png">
    <img src="docs/images/diagram-revisions.png" alt="A diagram page in the archtrail demo: the Platform Context diagram on the right and, on the left, its four revisions from git, each with commit message, hash, author and date. The current revision is marked with a red triangle." width="840">
  </picture>
  <br>
  <sub>A diagram page with its revision panel open (<code>h</code>): four commits changed this diagram; the current one is marked in red.</sub>
</p>

## Example

### 1. Write diagrams next to your code

Any folder works; `docs/architecture` is the default. Each subfolder becomes a section of the site.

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

### 4. Optional: a config file

Settings you would otherwise repeat on every call go in `archtrail.config.yml`:

```yaml
source: docs/architecture
out: _site
title: Payments Architecture
ignore: [drafts, "*.wip.puml"]
plantuml:
  jar: tools/plantuml.jar # or server: http://localhost:8080
```

All options are in the [CLI reference](packages/cli#readme).

## Supported diagrams

| File                        | Format                                                     | Rendered                 |
| --------------------------- | ---------------------------------------------------------- | ------------------------ |
| `.mmd`, `.mermaid`          | Mermaid                                                    | in the browser           |
| `.puml`, `.plantuml`, `.pu` | PlantUML                                                   | at build time, see below |
| `.md`                       | every ` ```mermaid `, ` ```plantuml ` or ` ```puml ` block | as the block's format    |

Any diagram renders. archtrail also reads a subset of each language (Mermaid flowcharts and sequence diagrams; PlantUML component, deployment and sequence diagrams and C4-PlantUML) to know which elements and relations a diagram contains. The subset is specified in [docs/supported-syntax.md](docs/supported-syntax.md).

PlantUML is rendered by a `plantuml.jar` on your machine or by a PlantUML server **you** run. archtrail never sends diagrams to a public server, because your architecture would leave your network. Without either, PlantUML pages show their source with a note that rendering is not configured.

## Install

archtrail is not released yet. Once it is, pick whichever fits your project. Only npm needs Node.js; the others bring what they need:

```sh
# Linux, macOS: a standalone build with Node.js inside
curl -fsSL https://raw.githubusercontent.com/archtrail/archtrail/main/install.sh | sh

# Windows (PowerShell)
irm https://raw.githubusercontent.com/archtrail/archtrail/main/install.ps1 | iex

# Docker, with Java, PlantUML and a browser for Mermaid included: any CI, any language
docker run --rm -v "$PWD:/work" -w /work ghcr.io/archtrail/archtrail build

# npm, in a Node.js project
npm install --save-dev @archtrail/cli
```

How releases are made: [RELEASING.md](RELEASING.md).

## Try it

Until the first release, run archtrail from source. You need Node.js 22+ and [pnpm](https://pnpm.io); for PlantUML, also Java and [`plantuml.jar`](https://plantuml.com/download).

```sh
git clone https://github.com/archtrail/archtrail.git
cd archtrail
pnpm install
pnpm build

# the demo site, from examples/diagrams
pnpm demo

# or your own diagrams
node packages/cli/dist/bin.js build /path/to/your-repo/docs/architecture -o /tmp/site
```

Revision history needs the full git history. In CI, check out with `fetch-depth: 0`.

## Where it is going

archtrail is built in small, usable releases. The [roadmap](ROADMAP.md) has the full plan, with what "done" means for each step.

| Release  | What it adds                                                                                                                                                                       |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **v0.1** | ✅ The static site, revision history from git, the live demo                                                                                                                       |
| **v0.2** | 🚧 The CLI (`build` ✅, `validate` ✅, `init` ✅, `serve --watch` ✅), the config file ✅, standalone binaries and a Docker image: no Node.js or Java needed                       |
| **v0.3** | A model of each diagram: which components and relations it contains. Ask "where does `Auth Service` appear?" Decisions (ADRs) linked to the diagrams they shaped                   |
| **v0.4** | Review: a pull request comment showing what changed in the architecture, with before/after images and the changed components marked. An audit trail of who changed and approved it |
| **v0.5** | A hub that collects the diagrams of many repositories into one catalog and dependency graph, also available to AI coding agents over MCP                                           |

archtrail works in any project, whatever its language. It reads diagrams, not code, and will ship as a standalone binary and a Docker image, so Java, Python, Go or .NET teams never need Node.js.

## How it compares

- **Wikis and drawing tools** (Confluence, draw.io, Miro): diagrams live far from the code and changes to them go unreviewed, so they drift. With archtrail they live in the repository and change in the same pull request as the code.
- **[Structurizr](https://structurizr.com)** models architecture in its own DSL. archtrail starts from the PlantUML and Mermaid diagrams teams already have, with nothing new to learn.
- **[Kroki](https://kroki.io) and PlantUML servers** render one diagram to an image. archtrail builds the whole site around them: history today, diffs and a catalog next. It will be able to use Kroki as its renderer.

## Packages

| Package                                | Status         | Purpose                                            |
| -------------------------------------- | -------------- | -------------------------------------------------- |
| [`@archtrail/core`](packages/core)     | 🚧 in progress | Discover, parse and model diagrams                 |
| [`@archtrail/cli`](packages/cli)       | 🚧 in progress | `archtrail init / serve / build / validate / diff` |
| [`@archtrail/viewer`](packages/viewer) | 🚧 in progress | The static diagram site                            |
| `archtrail/action`                     | planned        | GitHub Action: build, deploy, PR comments          |
| `@archtrail/hub`                       | planned        | Multi-repository catalog                           |

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and look for issues labelled [`good first issue`](https://github.com/archtrail/archtrail/labels/good%20first%20issue). Questions and ideas go to the [discussions](https://github.com/archtrail/archtrail/discussions).

## License

[Apache-2.0](LICENSE)
