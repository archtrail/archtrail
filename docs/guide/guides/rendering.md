---

title: Rendering
description: Renderers for PlantUML, Mermaid and D2, includes, and the render cache
order: 14
---

The site always renders **Mermaid** in the browser, from a copy of Mermaid bundled with the site: no CDN, so it works offline and under a strict Content Security Policy.

**PlantUML** is rendered at build time. Pick one renderer:

| Renderer          | Option, environment, config                               | Needs                                     | Diagrams leave the machine?      |
| ----------------- | --------------------------------------------------------- | ----------------------------------------- | -------------------------------- |
| a local jar       | `--plantuml-jar`, `PLANTUML_JAR`, `plantuml.jar`          | Java, and Graphviz for most diagram types | No                               |
| a Kroki server    | `--kroki`, `KROKI_URL`, `kroki.server`                    | A [Kroki](https://kroki.io) server        | Only to the Kroki server you run |
| a PlantUML server | `--plantuml-server`, `PLANTUML_SERVER`, `plantuml.server` | A PlantUML server                         | Only to the server you run       |

Without a renderer, PlantUML pages show their source and a note that rendering is not configured, and `build` exits with 1. The [Docker image](../getting-started.md#install) includes Java, PlantUML and Graphviz, so it needs no setting.

Kroki needs no Java or Graphviz where the site is built: run `docker run -p 8000:8000 yuzutech/kroki`, or a `yuzutech/kroki` service container in CI, and pass `--kroki http://localhost:8000`.

PlantUML's built-in Smetana layout (`!pragma layout smetana` in a diagram) needs no Graphviz either. archtrail's own diagrams use it.

## No default server

There is no default server, and the public servers at `kroki.io` and `plantuml.com` are refused unless you pass `--allow-public-server` (or set `allowPublicServer: true`): they would receive the full source of every diagram. Why: [decision 4](../../decisions/0004-no-default-rendering-server.md).

## Mermaid at build time

`validate` also renders Mermaid at build time, to find syntax errors (`mermaid-render`), and `diff --images` renders it for before and after images. Both use the same choice of renderer:

- next to `--kroki`, the Kroki server;
- next to a jar, a headless browser: `$ARCHTRAIL_BROWSER`, else Chrome or Edge installed on the machine, else Chrome Headless Shell, downloaded once to `~/.cache/archtrail/browsers`.

A PlantUML server cannot render Mermaid; `--no-mermaid` skips the check.

## D2

**D2** is rendered at build time too, next to whichever renderer PlantUML uses:

- next to `--kroki`, the Kroki server;
- otherwise the local [`d2`](https://d2lang.com) executable: `$ARCHTRAIL_D2`, else `d2` on the PATH. Icons stay links (`--bundle=false`), so rendering makes no network request.

Without `d2`, D2 pages show their source and an error, `build` exits with 1, and `validate` warns once that D2 syntax was not checked. The Docker image includes D2.

## Includes

A pull request can change any diagram, and CI renders it. So PlantUML may only read what is in the project:

- **allowed**: the standard library (`!include <C4/C4_Container>`) and relative paths that stay inside the directory archtrail runs from; relative includes resolve against it;
- **read from the standard library**: the official C4-PlantUML URLs the C4-PlantUML README suggests (`!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Container.puml`). archtrail renders them as `!include <C4/C4_Container>`, the copy bundled with PlantUML, so nothing is downloaded. The bundled copy follows the PlantUML version, not the tip of the C4-PlantUML repository;
- **refused**: URLs (`!include https://…`, `!includeurl`, `%load_json`, `<img:http…>`) and absolute paths, unless you allow their prefix;
- **always refused**: paths that climb out with `..`, and targets built from variables (`!include $path`) or `!define` macros (`!define ICONS https://…` then `!include ICONS/x.puml`), which cannot be checked before rendering.

Relative includes of files in the diagrams directory never reach the renderer: archtrail [writes them out](../reference/supported-syntax.md#files-split-with-include) first, so they render the same through a jar, a PlantUML server or Kroki.

Themes read with `!theme name from <dir or URL>` follow the same rules; the official C4-PlantUML themes URL is read from the standard library (`from <C4/themes>`).

A refused include is a `plantuml-file-access` error in `validate`, and the diagram is not sent to any renderer. Allow what you trust by prefix:

```yaml
allowIncludes:
  - https://raw.githubusercontent.com/my-org/plantuml-themes/
```

or `--allow-include <prefix>`, repeated for more. The jar also runs in PlantUML's own `ALLOWLIST` security profile, with the same directory and URLs, so even a computed path cannot read other files or environment variables. A PlantUML or Kroki server follows its own settings; Kroki's default refuses every include.

If you bring your own jar, use PlantUML 1.2025.10, the version in the Docker image. From 1.2026.0, the `ALLOWLIST` profile lets `!include ../file` read files outside the allowed directory. archtrail still refuses written-out `..` paths before rendering, but a computed path would get through.

## Render cache

Rendered diagrams are kept in `.archtrail-cache/`, keyed by the diagram code and the renderer (the jar's content, the `d2` version, or the server's URL), so a build only renders what changed. With version history, that saves rendering every past version again on every build. `build` prints, for PlantUML and D2, how many diagrams came from the cache, and removes entries unused for 30 days. Failed renders are never cached.

`cache: <dir>` in the config file or `--cache-dir <dir>` moves it; `cache: false` or `--no-cache` turns it off. In CI, keep it between runs; see [CI](ci.md#render-cache).
