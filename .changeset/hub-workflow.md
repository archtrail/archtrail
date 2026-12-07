---
"@archtrail/cli": minor
---

`archtrail init --hub` sets up a hub repository: `archtrail.hub.yml` and a workflow that builds the hub every night, on demand and when a repository publishes (`repository_dispatch` of type `archtrail-published`, which the `architecture.yml` workflow from `archtrail init` now sends when `ARCHTRAIL_HUB` is set). `archtrail hub build --previous <hub.json> --notify` compares every cloned repository that changed since the last build and sends `architecture.merged` for each, so one webhook covers the whole organization.
