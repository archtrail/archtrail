---

title: Getting started
description: Install archtrail, set up a repository, preview and publish its site
order: 1
---

## Install

Pick whichever fits your project. Only npm needs Node.js; the others bring what they need.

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

`archtrail --version` checks the install. To render PlantUML on your machine you also need Java and a [`plantuml.jar`](https://plantuml.com/download), or a Kroki server; Mermaid needs nothing. See [rendering](guides/rendering.md).

## Set up a repository

In the root of your repository:

```console
$ archtrail init
  create  docs/architecture/overview.md
  create  archtrail.config.yml
  create  .github/workflows/architecture.yml
  create  .github/workflows/architecture-diff.yml
  create  .github/workflows/architecture-comment.yml
  create  .github/workflows/architecture-cleanup.yml
  create  .github/workflows/architecture-report.yml
  update  .gitignore (_site/, .archtrail-cache/)
```

That is an example diagram, a config file, and GitHub workflows that publish the site, comment on pull requests and attach an audit report to releases. Existing files are left alone. [`archtrail init`](reference/cli.md#archtrail-init) lists the options, such as `--no-workflow` and `--agents`.

## Write diagrams

Any folder works; `docs/architecture` is the default. Each subfolder becomes a section of the site.

```text
your-service/
├── src/
├── docs/architecture/
│   ├── payments/
│   │   ├── architecture.yml ← owner: payments-team (optional)
│   │   ├── checkout.md      ← Markdown with mermaid or plantuml blocks
│   │   └── refund.puml      ← PlantUML
│   └── platform/
│       └── deployment.mmd   ← Mermaid
├── docs/adr/
│   └── 0001-use-kafka.md    ← decision records, found automatically (optional)
└── archtrail.config.yml     ← optional
```

A Markdown file can hold several diagrams with prose around them; each block becomes its own page, titled after the heading above it. More in [writing diagrams](guides/writing-diagrams.md).

## Preview while you draw

```console
$ archtrail serve
Built 6 diagram pages in 412 ms
Serving /repo/_site on http://127.0.0.1:4000/
Watching /repo/docs/architecture for changes. Press Ctrl+C to stop.
```

Open <http://127.0.0.1:4000>. The page reloads whenever you save a diagram.

## Check and build

```sh
archtrail validate   # syntax errors, look-alike names, missing owners
archtrail build      # the site, into _site
```

`_site/` holds static files: open `_site/index.html`, or publish the folder anywhere.

## Publish on GitHub Pages

Set **Settings > Pages > Source** to **GitHub Actions** and push. The `architecture.yml` workflow from `archtrail init` validates the diagrams on every pull request, and builds and publishes the site on every push to `main`. It runs archtrail from its Docker image, so it works in a repository of any language. Other CI systems: see [CI](guides/ci.md).

## Review pull requests

The other workflows from `archtrail init` run the [archtrail Action](https://github.com/archtrail/action): one comment on every pull request that changes a diagram, with what changed in the architecture, before and after images, the owners of each changed diagram and links to tickets. See [reviewing architecture changes](guides/review.md).

## Next

- [Ownership and metadata](guides/ownership.md): who owns each diagram, and how elements are named
- [Decisions](guides/decisions.md): link Architecture Decision Records to the diagrams
- [AI coding agents](guides/ai-agents.md): `archtrail init --agents` and the MCP server
