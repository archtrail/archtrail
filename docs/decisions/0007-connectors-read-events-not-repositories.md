# 7. Connectors read events, not repositories

Date: 2026-12-02

## Status

Accepted

## Context

Teams want architecture changes to reach the tools they already use: chat, tickets, wikis, automation. A connector for each tool that reads git repositories itself would repeat archtrail's own work, with its own access to every repository.

## Decision

archtrail publishes versioned events, `architecture.changed`, `architecture.merged` and `report.published`, as signed webhooks with a JSON Schema, and the `architecture.json` manifest. Connectors consume those. The same events come from the Action for one repository and from the hub for a whole organization.

## Consequences

- Any automation tool (n8n, Zapier, Power Automate, a script) works today, with no connector at all.
- A native connector is a thin adapter over an event, and never needs access to the repositories.
- The event payloads are a public interface: changing them follows the schema's versioning.
