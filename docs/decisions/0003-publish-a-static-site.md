# 3. Publish a static site

Date: 2026-12-01

## Status

Accepted

## Context

Architecture documentation has to be easy to host inside a company: on GitHub Pages, in a bucket, behind an internal web server. A server with a database is one more thing to run, secure and keep up to date.

## Decision

`archtrail build` writes static files only: HTML, CSS, JavaScript, rendered SVGs and `architecture.json`. Links are relative, so a site works under any path. Search runs in the browser, from an index written at build time. Mermaid is bundled with the site instead of loaded from a CDN, so sites work offline and under a strict Content Security Policy. See the [build pipeline](../architecture/flows/build.md).

## Consequences

- Hosting is copying a folder.
- Everything is computed at build time: a build reads the whole git history of every diagram. The render cache keeps rebuilds fast.
- The hub, which spans many repositories, is a static site as well. A self-hosted hub server with incremental updates is left for later.
