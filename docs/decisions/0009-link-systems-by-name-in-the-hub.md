# 9. Link systems by name in the hub

Date: 2026-12-07

## Status

Accepted

## Context

The hub shows how the systems of many repositories depend on each other. Each repository draws its own diagrams, and nobody maintains a central list of dependencies.

## Decision

Each repository is one system: the one it declares under `system:` in its root `architecture.yml`, or in a Backstage `catalog-info.yaml`, else one named after the repository. A diagram arrow to an element named like another system (or a synonym of it) is a dependency between the two systems, with the diagram and line as evidence. A system can also list dependencies it does not draw under `dependsOn`. Elements that two repositories merely share do not make a dependency.

The hub reads a repository either by cloning it with a token, which works for private repositories without GitHub Pages, or by downloading its published `architecture.json`. See [hub and agents](../architecture/flows/hub.mmd).

## Consequences

- The dependency graph comes from the diagrams teams already draw, and every edge says where it came from.
- A system named differently in another repository is not linked until a synonym is declared, as for elements ([decision 5](0005-identify-elements-by-their-name.md)).
