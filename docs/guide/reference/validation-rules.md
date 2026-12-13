---
title: Validation rules
description: What archtrail validate checks, and how severe each issue is
order: 32
---

`archtrail validate` reports each issue with its rule, its severity and the line it is about. Errors fail the command; warnings fail it with `--strict`; notes (`info`) never fail, not even with `--strict`.

| Rule                   | Severity | Finds                                                                                                                                                                                    |
| ---------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata`             | error    | An invalid `architecture.yml` or front matter, see [ownership](../guides/ownership.md)                                                                                                   |
| `backstage`            | warning  | A `catalog-info.yaml` that cannot be read, or whose entity has no name, see [Backstage](../guides/ownership.md#backstage)                                                                |
| `missing-metadata`     | error    | A diagram without a field listed in `metadata.required`                                                                                                                                  |
| `empty`                | error    | A diagram with no content, or only front matter and comments                                                                                                                             |
| `plantuml-markers`     | error    | `@startuml` without `@enduml`, or mismatched markers                                                                                                                                     |
| `plantuml-markers`     | warning  | No `@startuml`/`@enduml` at all (some renderers need them)                                                                                                                               |
| `plantuml-file-access` | error    | An `!include` or other file or URL access that is not allowed, see [includes](../guides/rendering.md#includes)                                                                           |
| `include`              | warning  | An `!include` or D2 import that names no file, or a file that includes or extends itself, see [files split with `!include`](supported-syntax.md#files-split-with-include)                  |
| `plantuml-render`      | error    | A PlantUML syntax error. Only with a renderer configured                                                                                                                                 |
| `mermaid-render`       | error    | A Mermaid syntax error. Only with Kroki or a jar (headless browser)                                                                                                                      |
| `structurizr-render`   | error    | A Structurizr view that PlantUML cannot draw. Only with a PlantUML renderer configured                                                                                                   |
| `d2-render`            | error    | A D2 syntax error. Only when `d2` or Kroki is available                                                                                                                                  |
| `structurizr`          | error    | A Structurizr workspace that cannot be read, such as unbalanced braces                                                                                                                   |
| `drawio`               | error    | A `.drawio` file that cannot be read; a warning for a `.drawio.svg`, which still shows its picture                                                                                       |
| `mermaid-type`         | warning  | A first line that is not a known Mermaid diagram type, often a typo                                                                                                                      |
| `duplicate-title`      | warning  | A title written in a diagram that another diagram also has, which makes search results ambiguous. Titles taken from the file name, and Structurizr's default view titles (`[Container] Shop`), are not reported                                       |
| `similar-elements`     | warning  | Element names in different diagrams that look like a typo of each other, see [element names](../guides/ownership.md#element-names)                                                       |
| `model-skipped`        | warning  | A line in a diagram that archtrail could not read as elements or relations, see [supported syntax](supported-syntax.md). For a draw.io arrow with an end on no labelled shape, an `info` |
| `elements`             | error    | Contradicting `elements:` entries, such as a name that is a synonym of two others                                                                                                        |
| `unused-elements`      | warning  | An `elements:` entry that no diagram uses                                                                                                                                                |
| `decision`             | warning  | A decision record whose front matter cannot be read, or lists a diagram that does not exist, see [decisions](../guides/decisions.md)                                                     |
| `page`                 | warning  | A Docs page whose front matter cannot be read, or that shows an image that is missing or outside the pages directory                                                                     |
| `model-unsupported`    | info     | A diagram type outside the supported syntax, such as a Gantt chart: it renders, but has no elements or relations                                                                         |

## Where issues point

Issues about a line (`model-skipped`, `similar-elements`) point at that line. Other issues about a diagram point at the line where the diagram starts, inside the Markdown fence for diagrams in Markdown files. Paths are relative to the diagrams directory; with `--format github`, to the repository root.

## Output

```console
$ archtrail validate
payments/flow.mmd:1: warning [mermaid-type] Unknown Mermaid diagram type "flowchat". The first line should name the type, such as flowchart or sequenceDiagram.
payments/refund.puml:1: error [plantuml-markers] @startuml has no @enduml.
✗ 1 error, 1 warning in 6 diagrams
```

With `--format json`, the result is `{ valid, diagrams, rendered, errors, warnings, notes, issues }`, each issue with `severity`, `rule`, `path`, `line` and `message`. With `--format github`, issues are workflow annotations; see [CI](../guides/ci.md#annotations-and-job-summaries).
