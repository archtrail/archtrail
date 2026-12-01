# @archtrail/cli

Command-line interface for archtrail. Builds a static, interactive site from architecture diagrams kept as code.

> Early development. Commands and options may change before v1.0.

```sh
archtrail build                       # docs/architecture → _site
archtrail build diagrams -o public --title "Payments Architecture"
archtrail build --plantuml-jar ./plantuml.jar
```

## `archtrail build [dir]`

Finds every diagram under `dir` (default `docs/architecture`) and writes the site with [`@archtrail/viewer`](../viewer).

| Option                    | Default                 | Description                                         |
| ------------------------- | ----------------------- | --------------------------------------------------- |
| `-o`, `--out <dir>`       | `_site`                 | Output directory                                    |
| `-t`, `--title <text>`    | `Architecture Diagrams` | Site title                                          |
| `--plantuml-jar <path>`   | `$PLANTUML_JAR`         | Render PlantUML with a local `plantuml.jar`         |
| `--plantuml-server <url>` | `$PLANTUML_SERVER`      | Render PlantUML with your own PlantUML server       |
| `--no-history`            |                         | Skip the per-diagram version history read from git  |

Flags win over environment variables. Without a jar or server, PlantUML pages show their source and an error; Mermaid always renders in the browser.

Version history needs the full git history. In CI, check out with `fetch-depth: 0`, otherwise archtrail warns that the clone is shallow.

## Exit codes

| Code | Meaning                                                      |
| ---- | ------------------------------------------------------------ |
| `0`  | Site built                                                   |
| `1`  | Site built, but some diagrams failed to render; or a failure |
| `2`  | Wrong usage: unknown command or option                       |

License: Apache-2.0
