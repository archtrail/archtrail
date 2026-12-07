# 4. No default rendering server

Date: 2026-12-01

## Status

Accepted

## Context

PlantUML needs Java and Graphviz, or a server. The public servers at `kroki.io` and `plantuml.com` work with no setup at all, but they would receive the full source of every diagram: the architecture of a company, sent to a third party by default.

## Decision

archtrail has no default renderer. PlantUML is rendered by a local `plantuml.jar`, or by a Kroki or PlantUML server you run. The public servers are refused unless you pass `--allow-public-server` or set `allowPublicServer: true`. PlantUML may only include files inside the project, unless a prefix is allowed explicitly, and the jar runs in PlantUML's `ALLOWLIST` security profile.

## Consequences

- Getting started needs one more step. The Docker image includes Java, PlantUML and a browser, so CI needs none.
- A pull request cannot make CI read files or call URLs through a diagram.
