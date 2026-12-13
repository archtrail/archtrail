---
title: Writing diagrams
description: Formats, files, Markdown diagrams, and how diagrams link up
order: 10
---

## Formats

| File                        | Format                                                   | Rendered                                                                                                                                                      |
| --------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.mmd`, `.mermaid`          | Mermaid                                                  | in the browser                                                                                                                                                |
| `.puml`, `.plantuml`, `.pu` | PlantUML                                                 | at build time, see [rendering](rendering.md)                                                                                                                  |
| `.md`                       | every `mermaid`, `plantuml`, `puml` or `d2` fenced block | as the block's format                                                                                                                                         |
| `.drawio.svg`, `.drawio`    | draw.io, one diagram per page of a `.drawio`             | at build time, with nothing to install: a `.drawio.svg` as drawn, a `.drawio` as a schematic; see [supported syntax](../reference/supported-syntax.md#drawio) |
| `.d2`                       | D2                                                       | at build time, see [rendering](rendering.md#d2) and [supported syntax](../reference/supported-syntax.md#d2)                                                   |
| `.dsl`                      | Structurizr DSL, one diagram per view                    | at build time, as C4-PlantUML, see [rendering](rendering.md) and [supported syntax](../reference/supported-syntax.md#structurizr-dsl)                         |

archtrail finds every such file under the diagrams directory (`docs/architecture` by default, `source` in the [config file](../reference/configuration.md)). Each subfolder becomes a section of the site. Files and folders matching `ignore` patterns are skipped:

```yaml
ignore:
  - drafts # a name, at any depth
  - "*.wip.puml"
  - legacy/** # a pattern with a slash starts at source
```

## Diagrams in Markdown

A Markdown file can hold several diagrams with prose around them. Each block becomes its own page, titled after the heading above it, and the prose stays readable on GitHub:

````markdown
# Checkout

How a customer order turns into a captured payment.

## Checkout sequence

```mermaid
sequenceDiagram
    actor Customer
    participant Orders as Order Service
    participant Payments as Payment Service
    Customer->>Orders: Place order
    Orders->>Payments: Authorize amount
    Payments-->>Orders: Authorization id
```
````

Front matter at the top of the file can set its [metadata](ownership.md). The [build pipeline](../../architecture/flows/build.md) of archtrail itself is drawn this way.

## Titles

A diagram's title is, in order: the heading above it in Markdown, the title written in the diagram (`title` in Mermaid front matter, a Mermaid or PlantUML `title` line, a Structurizr view's `title`), else the file name. A page of a `.drawio` file is titled with the page name, unless it is draw.io's default (`Page-1`); a Structurizr view without a title gets Structurizr's default, such as `[Container] Online Shop`. Two diagrams with the same title are a `duplicate-title` warning, because search results would be ambiguous.

## Elements and relations

Every diagram renders, whatever its type. archtrail also reads a subset of each language to know which elements (services, databases, people, queues) and relations a diagram contains: Mermaid flowcharts, sequence and architecture diagrams; PlantUML component, deployment and sequence diagrams and C4-PlantUML; draw.io shapes and arrows; the model and views of Structurizr workspaces; D2 shapes and connections. A diagram outside the subset, such as a Gantt chart, still renders, without elements. The [supported syntax](../reference/supported-syntax.md) is the specification.

The model is what gives every element its own page, finds diagrams by the elements they draw, and lets [`archtrail diff`](review.md) say "Fraud Service was added" instead of showing a text diff. Lines archtrail cannot read are reported by `validate` as `model-skipped`, never dropped silently.

## How diagrams link up

An element is known by its **name**. "Payment Service" in a Mermaid flowchart and in a PlantUML sequence diagram are the same element, whatever alias each diagram uses (`PS`, `pay`). Case, accents and punctuation do not matter.

So:

- **Give elements labels.** A Mermaid node written only as `a --> b` is called `a`.
- **Use the same name everywhere.** `validate` warns when two diagrams use names that look like a typo of each other, such as "Payment Service" and "Payment Servce".
- **Declare synonyms** when two names really mean one element, such as `Orders DB` and `PostgreSQL`. See [element names](ownership.md#element-names).

Why names and not ids: [decision 5](../../decisions/0005-identify-elements-by-their-name.md).

## Tips

- Keep one diagram per concern: a context diagram, a deployment diagram, a sequence per important flow. The site and the diff work best with diagrams that each say one thing.
- PlantUML's built-in Smetana layout (`!pragma layout smetana`) renders component and deployment diagrams without Graphviz.
- PlantUML and Structurizr diagrams may be split into files with `!include`: archtrail reads them as one, see [files split with `!include`](../reference/supported-syntax.md#files-split-with-include). PlantUML may only include files inside the project, and the standard library (`!include <C4/C4_Container>`). See [includes](rendering.md#includes).
