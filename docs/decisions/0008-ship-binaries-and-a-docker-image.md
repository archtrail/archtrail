# 8. Ship binaries and a Docker image

Date: 2026-12-01

## Status

Accepted

## Context

archtrail is written in TypeScript, but most teams it serves write Java, Go, Python or .NET. Asking them to install Node.js, Java and Graphviz to render their diagrams would stop most of them.

## Decision

Every release ships on every channel from one version: standalone binaries with Node.js inside, with install scripts, for Linux, macOS and Windows; a Docker image (`ghcr.io/archtrail/archtrail`) with Java, PlantUML and a headless browser for Mermaid; and the npm packages. The config file is YAML or JSON, never JavaScript. See the [packages](../architecture/overview/packages.md).

## Consequences

- Any project, in any CI, runs archtrail with one command.
- The Action runs the Docker image, so it needs nothing on the runner.
- Releases are bigger, and built and tested in CI on every platform.
