# 2. Read the diagrams teams already write

Date: 2026-12-01

## Status

Accepted

## Context

Teams that keep diagrams as code mostly write PlantUML and Mermaid, in their own files or inside Markdown. A tool with its own modelling language, such as Structurizr's DSL, asks them to rewrite what they have and to learn something new before they see any value.

## Decision

archtrail reads PlantUML (`.puml`, `.plantuml`, `.pu`), Mermaid (`.mmd`, `.mermaid`) and diagram blocks in Markdown, as they are. Any diagram renders. To know what a diagram contains, archtrail reads a documented subset of each language: Mermaid flowcharts and sequence diagrams, PlantUML component, deployment and sequence diagrams, and C4-PlantUML. Every rule of the subset has a fixture checked by the tests.

## Consequences

- Adopting archtrail is pointing it at a directory. Nothing has to be rewritten.
- The model is only as good as the subset. Lines archtrail cannot read are reported (`model-skipped`), never dropped silently, and diagram types outside the subset render without a model.
- More sources (Structurizr DSL, D2, draw.io) can be added later as readers of the same model.
