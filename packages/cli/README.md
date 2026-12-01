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

| Option                    | Default                 | Description                                        |
| ------------------------- | ----------------------- | -------------------------------------------------- |
| `-o`, `--out <dir>`       | `_site`                 | Output directory                                   |
| `-t`, `--title <text>`    | `Architecture Diagrams` | Site title                                         |
| `--plantuml-jar <path>`   | `$PLANTUML_JAR`         | Render PlantUML with a local `plantuml.jar`        |
| `--plantuml-server <url>` | `$PLANTUML_SERVER`      | Render PlantUML with your own PlantUML server      |
| `--no-history`            |                         | Skip the per-diagram version history read from git |
| `-c`, `--config <file>`   | see below               | Config file to use                                 |

Without a jar or server, PlantUML pages show their source and an error; Mermaid always renders in the browser.

Version history needs the full git history. In CI, check out with `fetch-depth: 0`, otherwise archtrail warns that the clone is shallow.

## Configuration

Put the settings you would otherwise repeat on every call in `archtrail.config.yml` (or `.yaml`, or `.json`) in the directory you run archtrail from. Every key is optional:

```yaml
source: docs/architecture # diagrams directory
out: _site # output directory
title: Payments Architecture
theme:
  color: "#d23a26" # redline accent, hex (the default)
ignore: # glob patterns, relative to source
  - drafts # a name, at any depth
  - "*.wip.puml"
  - legacy/** # a pattern with a slash starts at source
history: true # version history from git
plantuml: # one of:
  jar: tools/plantuml.jar
  # server: http://localhost:8080
```

- Paths in the file are relative to the file itself, so the result does not depend on where you run the command from.
- Command-line options win over environment variables (`PLANTUML_JAR`, `PLANTUML_SERVER`), which win over the config file. A CI job can override one setting without editing the file.
- Unknown keys are errors, so a typo never goes unnoticed.
- `--config <file>` reads another file. Without it, archtrail looks for one config file in the current directory and stops if it finds more than one.

The config file is YAML or JSON on purpose: any project can use it, whatever its language.

## Exit codes

| Code | Meaning                                                      |
| ---- | ------------------------------------------------------------ |
| `0`  | Site built                                                   |
| `1`  | Site built, but some diagrams failed to render; or a failure |
| `2`  | Wrong usage: unknown command or option                       |

License: Apache-2.0
