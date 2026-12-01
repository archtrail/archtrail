<p align="center">
  <a href="https://archtrail.github.io/archtrail/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="brand/logo-wordmark-dark.svg">
      <img src="brand/logo-wordmark.svg" alt="archtrail" height="64">
    </picture>
  </a>
</p>

<p align="center">
  <strong>Architecture as code: diagrams next to your code, visual diffs in every pull request, one catalog for your whole organization.</strong>
</p>

<p align="center">
  <a href="https://github.com/archtrail/archtrail/actions/workflows/ci.yml"><img src="https://github.com/archtrail/archtrail/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-1d2124.svg" alt="License: Apache-2.0"></a>
  <a href="https://archtrail.github.io/archtrail/"><img src="https://img.shields.io/badge/demo-live-d23a26.svg" alt="Live demo"></a>
</p>

<p align="center">
  <a href="https://archtrail.github.io/archtrail/">Demo</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://github.com/archtrail/archtrail/discussions">Discussions</a>
</p>

> **Status: early development.** Nothing is published yet. Follow the [roadmap](ROADMAP.md) or join the [discussions](https://github.com/archtrail/archtrail/discussions).

## Why

Architecture diagrams fall out of date because nobody reviews them. They live in wikis and proprietary tools, far from the code they describe.

archtrail treats diagrams the way Swagger treats API specs:

- **Write**: keep PlantUML and Mermaid diagrams in your repo, next to the code, with a live local preview.
- **Review**: every pull request shows _what changed in the architecture_, visually: added, removed and changed components.
- **Discover**: a hub collects the diagrams from all your repositories into one searchable catalog. Ask "who depends on `Auth Service`?"

## How it works

```text
your-service/
  src/
  docs/architecture/
    context.puml          ← diagrams live next to the code
    deployment.md         ← Markdown with mermaid/plantuml blocks works too
  .github/workflows/
    architecture.yml      ← one archtrail step
```

On every build archtrail:

1. finds and parses your diagrams,
2. renders an interactive site (pan, zoom, dark mode, full version history),
3. writes `architecture.json`, a manifest of components and relations, like `openapi.json` for your architecture,
4. on pull requests, comments with a visual diff against the base branch.

The hub reads the manifests of many repositories and builds the organization-wide catalog and dependency graph.

## Packages

| Package                                | Status         | Purpose                                            |
| -------------------------------------- | -------------- | -------------------------------------------------- |
| [`@archtrail/core`](packages/core)     | 🚧 in progress | Discover, parse and model diagrams                 |
| [`@archtrail/cli`](packages/cli)       | 🚧 in progress | `archtrail init / serve / build / validate / diff` |
| `archtrail/action`                     | planned        | GitHub Action: build, deploy, PR comments          |
| [`@archtrail/viewer`](packages/viewer) | 🚧 in progress | The static diagram site                            |
| `@archtrail/hub`                       | planned        | Multi-repository catalog                           |

archtrail works in any project, whatever its language: besides npm, the CLI will ship as a standalone binary and a Docker image, so you never need Node.js to use it.

## Supported sources

| File                        | Format                                                     |
| --------------------------- | ---------------------------------------------------------- |
| `.puml`, `.plantuml`, `.pu` | PlantUML                                                   |
| `.mmd`, `.mermaid`          | Mermaid                                                    |
| `.md`                       | every ` ```mermaid `, ` ```plantuml ` or ` ```puml ` block |

## Demo

The demo site is built from [`examples/diagrams`](examples/diagrams) on every push to `main`: https://archtrail.github.io/archtrail/

Build it locally with `pnpm demo`, which runs `archtrail build` with the repository's [`archtrail.config.yml`](archtrail.config.yml) (set `PLANTUML_JAR` to render PlantUML diagrams).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and look for issues labelled [`good first issue`](https://github.com/archtrail/archtrail/labels/good%20first%20issue).

## License

[Apache-2.0](LICENSE)
