# 11. Docs pages are a product feature

Date: 2026-12-07

## Status

Accepted

## Context

archtrail needs a documentation site. A separate static site generator would work, but archtrail already builds sites from a repository, and teams using it also have guides, runbooks and arc42 documents that belong next to their diagrams.

## Decision

Markdown pages are a feature of every archtrail site: `pages:` in the config file turns a directory into a Docs tab, with links to diagrams, decisions and other pages resolved, and `home: docs` opens the site on its Docs home page. archtrail's own site is `archtrail build` on this repository: guides and reference in `docs/guide`, its architecture in `docs/architecture`, these decisions in `docs/decisions`. The demo from `examples/` is published under `/demo/`.

## Consequences

- Every improvement to the docs site is an improvement users get.
- The reference lives in one place, the pages, and the package READMEs link to it.
- archtrail's own site is a real test of the feature on every push to `main`.
