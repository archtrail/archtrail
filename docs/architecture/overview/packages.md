# Packages

archtrail is a pnpm monorepo of four npm packages, plus the GitHub Action in its own
repository. The CLI is what users run; it ships three ways from one version
([decision 8](../../decisions/0008-ship-binaries-and-a-docker-image.md)).

| Element          | Package                                                       |
| ---------------- | ------------------------------------------------------------- |
| archtrail CLI    | `@archtrail/cli`                                              |
| Core Library     | `@archtrail/core`: discover, parse, model, diff, history      |
| Viewer           | `@archtrail/viewer`: the site, rendering, diff images         |
| Hub Library      | `@archtrail/hub`: collect manifests, index, link systems      |
| archtrail Action | `archtrail/action`, a separate repository                     |
| Docker Image     | `ghcr.io/archtrail/archtrail`, with Java, PlantUML, a browser |

## Packages

```mermaid
flowchart LR
    cli[archtrail CLI]
    core[Core Library]
    viewer[Viewer]
    hublib[Hub Library]
    action[archtrail Action]
    docker[Docker Image]
    binary[Standalone Binary]
    site[(Static Site)]
    manifest[(architecture.json)]
    schema[(JSON Schema)]

    cli --> core
    cli --> viewer
    cli --> hublib
    viewer --> core
    viewer --> hublib
    hublib --> core
    viewer -- writes --> site
    core -- creates --> manifest
    manifest -. described by .-> schema
    docker -- contains --> cli
    binary -- contains --> cli
    action -- runs --> docker
```
