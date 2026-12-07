# 5. Identify elements by their name

Date: 2026-12-01

## Status

Accepted

## Context

To answer "where does Payment Service appear?", archtrail has to know that an element in one diagram is the same as an element in another, even across PlantUML and Mermaid. Aliases differ from diagram to diagram (`PS`, `pay`, `Payments`), and asking for an id on every element would mean editing every diagram.

## Decision

An element's identity is its label, normalized: lowercased, accents removed, punctuation turned into `-`. Aliases do not matter. Names that mean the same element are declared as synonyms under `elements:` in any `architecture.yml`, and names that only look alike as distinct. `archtrail validate` warns about names in different diagrams that look like a typo of each other.

## Consequences

- Elements link up across diagrams and languages with no extra work.
- Renaming an element in one diagram splits it from the others until the other diagrams follow, or until a synonym is declared. The typo warning makes this visible.
- Systems in a hub link up the same way: by name.
