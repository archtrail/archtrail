# 1. Record architecture decisions

Date: 2026-12-01

## Status

Accepted

## Context

archtrail asks teams to keep the reasons for their architecture next to its diagrams. It should do the same, and its site should show them the way any archtrail site would.

## Decision

We record architecture decisions as Architecture Decision Records, as [described by Michael Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions), in `docs/decisions`. archtrail's own site shows them and links them to the [diagrams](../architecture/overview/context.puml) they explain.

## Consequences

A change that alters a decision adds a new record that supersedes the old one, in the same pull request. The records also serve as the design notes of the project.
