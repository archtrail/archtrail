---

## domain: site

# Building a site

`archtrail build` and `archtrail serve` run the same pipeline. Core reads and models; the
viewer renders and writes. Nothing runs at view time except the browser: Mermaid renders
there, from the copy bundled with the site.

## Build pipeline

```mermaid
sequenceDiagram
    actor Developer
    participant CLI as archtrail CLI
    participant Core as Core Library
    participant Repo as Git Repository
    participant Viewer
    participant Cache as Render Cache
    participant Renderer as PlantUML Renderer

    Developer->>CLI: archtrail build
    CLI->>CLI: read archtrail.config.yml
    CLI->>Core: discover the project
    Core->>Repo: find diagrams, architecture.yml, CODEOWNERS, catalog-info.yaml
    Core-->>CLI: diagrams with metadata, system, element identity
    CLI->>Core: read the history of each diagram
    Core->>Repo: git log, one version per commit
    CLI->>Core: read decisions and pages
    Core-->>CLI: records and pages, with their links resolved
    CLI->>Viewer: build the site
    Viewer->>Core: model every version, merge elements across diagrams
    loop each PlantUML version
        Viewer->>Cache: rendered before?
        Viewer->>Renderer: render the ones that are not
    end
    Viewer-->>CLI: Static Site and architecture.json
```
