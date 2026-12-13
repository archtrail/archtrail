---
title: Supported syntax
description: What archtrail reads from PlantUML, Mermaid, draw.io, Structurizr DSL and D2 to build its model
order: 33
---

archtrail renders any diagram that Mermaid or PlantUML can render, draw.io diagrams, Structurizr DSL views and D2 diagrams. On top of that, it reads a **subset** of each language to build a model: the elements in a diagram (services, databases, people) and the relations between them. The model is what lets archtrail answer "where does `Payment Service` appear?" across all your diagrams.

This page is the specification of that subset. Every rule links to a fixture: a diagram and the model archtrail extracts from it, checked by the test suite. If the code and this page disagree, the fixture is right and this page is a bug.

- [What the model contains](#what-the-model-contains)
- [Identity: how diagrams link up](#identity-how-diagrams-link-up)
- [Mermaid](#mermaid): [flowchart](#flowchart), [sequence diagram](#sequence-diagram), [architecture diagram](#architecture-diagram)
- [PlantUML](#plantuml): [component and deployment](#component-and-deployment), [sequence](#sequence), [C4-PlantUML](#c4-plantuml)
- [draw.io](#drawio): [files](#files), [shapes](#shapes), [arrows](#arrows), [containers](#containers)
- [Structurizr DSL](#structurizr-dsl): [views](#views), [elements](#elements), [relationships](#relationships)
- [D2](#d2): [shapes](#shapes-1), [connections](#connections), [containers](#containers-1)
- [Known limitations](#known-limitations)

## What the model contains

For each diagram, the model holds:

- **Elements**: a key, the label as written, the alias used inside the diagram (when it differs from the label), a kind, the enclosing boundary, a technology and a description when the diagram states them, and the line where the element first appears.
- **Relations**: from, to, a label and a technology when present, and the line of the arrow.
- **Skipped statements**: lines inside a supported diagram that archtrail did not understand, with their line number. They are reported, never silently dropped.

The kind of an element is one of `person`, `system`, `container`, `component`, `database`, `queue`, `node`, `boundary` or `element` (when the diagram says nothing more specific).

Line numbers point into the source file. For a diagram in a Markdown file, they count from the top of the `.md` file, not from the start of the fenced block.

### Files split with `!include`

PlantUML and Structurizr diagrams can be split into files with `!include`, Structurizr workspaces can extend another with `workspace extends`, and D2 diagrams can import files. archtrail writes out every relative include, base workspace and import in place before reading, rendering or comparing the diagram, so it is one text: elements declared in an included file are part of the model, a change to an included file shows in the diff of every diagram that includes it, and the diagram renders the same through a local jar, a PlantUML server or Kroki, which cannot read your files.

- **Paths** are relative to the including file. In PlantUML, a path that is not found there is also tried from the diagrams directory, where archtrail renders from. Includes nest.
- **Left as written:** the standard library (`!include <C4/C4_Container>`), URLs, absolute paths, paths that climb out of the diagrams directory, paths built from variables or `!define` macros (`!include ICONS/server.puml`), and PlantUML's `!include file!2` and `!includesub`. PlantUML still applies its [include rules](../guides/rendering.md#includes) to them.
- **PlantUML:** the included file's `@startuml` and `@enduml` lines are dropped, as PlantUML does. A file is included once, unless `!include_many` asks again. A `.puml` file without `@startuml` that a diagram includes (styles, macros, shared elements) is part of that diagram, not a diagram of its own. Includes in PlantUML blocks of Markdown files are relative to the Markdown file.
- **Structurizr:** `!include model.dsl` writes out a file, `!include model` every file in a directory, in path order. A file that does not start with `workspace` is a fragment, not a diagram of its own. `workspace extends base.dsl {` writes out the base workspace, so the file adds elements, relationships and views to it; its diagrams are its own views, since the base's are the base file's diagrams (all views when it adds none). Elements from the base point at the `workspace extends` line. A base given as a URL, or that is not there, is a `structurizr` error.
- **D2:** `...@people` writes out `people.d2` in place, and `customers: @people` writes it out as the block of `customers`, relative to the importing file. A partial import of one object (`x: @people.user`) is left as written and reported as skipped.
- **Where issues point:** a line archtrail cannot read in an included file is reported in that file. Elements and relations from an included file point at the `!include` line that brings them in.
- An include that names no file, or a file that includes itself, is an `include` warning; its line is left out.

Included files are read even when `ignore` skips them as diagrams. The history of a diagram follows its own file.

Tests: [includes](https://github.com/archtrail/archtrail/blob/main/packages/core/test/includes.test.ts).

**Outside the subset, diagrams still render.** A Gantt chart or a class diagram shows up in the site as usual; it just has no model, and archtrail says why (for example `Mermaid "gantt" diagrams are outside the supported syntax subset`).

## Identity: how diagrams link up

An element's key is its **label, normalized**: lowercased, accents removed, and every run of characters other than letters and digits turned into a single `-`. `Payment Service`, `payment service` and `Payment-Service` all have the key `payment-service`, so they are the same element, whichever diagram or language they appear in.

The alias does not matter. `participant "Payment Service" as PS` in a PlantUML sequence and `pay[Payment Service]` in a Mermaid flowchart are the same element.

Consequences worth knowing:

- **Give elements labels.** A Mermaid node written only as `a --> b` has the label `a`. It links to other diagrams only through an element also labelled `a`.
- **Inside one diagram, elements with the same key merge.** The first declaration wins for the label, the kind and the line.
- **Different names stay different.** `PostgreSQL` in one diagram and `Orders DB` in another are two elements, unless `architecture.yml` lists one as a synonym of the other.
- **Typos are caught.** `archtrail validate` warns when names in different diagrams look like a typo of each other ("Payment Service" and "Payment Servce"). See [element names](../guides/ownership.md#element-names) for synonyms and for names that only look alike.

## Mermaid

The diagram type is the first line after optional frontmatter (`---` … `---`), `%%` comments and `%%{ … }%%` directives, which may span several lines (`%%{init: {'theme': 'dark',` … `}}%%`). `flowchart`, `graph` and `flowchart-elk` are flowcharts; `sequenceDiagram` is a sequence diagram; `architecture-beta` is an architecture diagram. Every other type is outside the subset, and so is a diagram with no type at all.

Fixtures: [unsupported-gantt](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/unsupported-gantt.mmd), [unsupported-empty](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/unsupported-empty.mmd), [directive-multiline](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/directive-multiline.mmd).

### Flowchart

**Nodes and shapes.** A node is an id, optionally followed by a shape with a label. All shapes are read; the database shape `[(…)]` makes the element a `database`, and the others leave it an `element`. Labels can be plain, quoted (`["With (parens)"]`), Markdown strings (``["`**Bold** label`"]``) or contain `<br>`: the label in the model is plain text on one line. A trailing `:::class` is ignored.

Fixture: [flowchart-shapes](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-shapes.mmd).

```mermaid
flowchart LR
    api[Orders API] --> db[(Orders DB)]
```

**Shape objects** (Mermaid 11): `id@{ shape: cyl, label: "Orders DB" }`. The label is read; the shapes `cyl`, `cylinder`, `database`, `db`, `das`, `h-cyl` and `lin-cyl` make the element a `database`.

Fixture: [flowchart-shape-object](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-shape-object.mmd).

**Links.** Every link type is a relation, whatever its style: `-->`, `---`, `-.->`, `==>`, `<-->`, `--o`, `--x`, `~~~`, and longer forms such as `--->`. Labels are read from both forms, `-- text -->` and `-->|text|`. Edge ids (`e1@-->`) are ignored.

Fixture: [flowchart-links](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-links.mmd).

**Chains and groups.** `a --> b --> c` gives two relations. `a & b --> c` gives one relation from each of `a` and `b`.

Fixture: [flowchart-chains](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-chains.mmd).

**Several statements per line.** Statements can be separated by `;`, including on the header line (`graph LR; a --> b`).

Fixture: [flowchart-header-statements](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-header-statements.mmd).

**Statements over several lines.** A label can span lines, quoted or not, until its quote or bracket closes (`await(("Awaiting` on one line, `RB header"))` on the next), and so can a Markdown string (``run("`**Collector.Run**`` … ``Starts the collector`")``). A line that ends with a link (`a -->`, `a -- writes -->`) continues on the next one. The statement keeps the line where it starts. A bracket still open twelve lines on is a typo: those lines are read one by one.

Fixture: [flowchart-multiline](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-multiline.mmd).

**Subgraphs.** A subgraph is a `boundary` element; the nodes declared inside it get it as their parent, and subgraphs nest. The label is read from `subgraph id [Label]`, or the whole title for `subgraph On Premises`. A subgraph can be the end of a link.

Fixture: [flowchart-subgraphs](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-subgraphs.mmd).

**Ignored.** Frontmatter, `%%` comments and directives, and the styling and interaction statements `classDef`, `class`, `style`, `linkStyle`, `click`, `direction`, `accTitle` and `accDescr` carry no model and are not reported.

Fixture: [flowchart-ignored](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-ignored.mmd).

**Skipped.** Any other statement that does not parse as nodes and links, and an `end` without a subgraph, is reported as skipped. The rest of the diagram is still read.

Fixture: [flowchart-skipped](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/flowchart-skipped.mmd).

### Sequence diagram

**Participants.** `participant` and `actor` declare elements, with `as` for a display label. `actor` is a `person`. The type in `participant Db@{ "type": "database" }` sets the kind for `database`, `queue` and `boundary` (and `actor`, which is a `person`); other types leave an `element`. `create participant` is read like `participant`.

Fixture: [sequence-participants](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/sequence-participants.mmd).

**Messages.** Every arrow is a relation, with the message text as its label: `->`, `-->`, `->>`, `-->>`, `<<->>`, `<<-->>`, `-x`, `--x`, `-)`, `--)`. Activation markers (`->>+`, `-->>-`) are ignored. A participant used in a message without being declared is declared implicitly, with its id as the label. Dotted arrows (`-->`, `-->>`, `--x`, `--)`) are marked as **replies**: they stay in the model, but the hub does not count a reply as a dependency of the replier on the caller.

Fixture: [sequence-messages](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/sequence-messages.mmd).

**Blocks.** Messages inside `loop`, `alt`/`else`, `opt`, `par`/`and`, `critical`/`option`, `break`, `rect` and `box` are read as if the block were not there. Notes, `title`, `autonumber`, `activate`, `deactivate` and `destroy` are ignored. Any other line that is not a participant or a message is reported as skipped.

Fixture: [sequence-blocks](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/sequence-blocks.mmd).

### Architecture diagram

**Groups and services.** `group id(icon)[Title]` is a `boundary`; `service id(icon)[Title]` is an element, labelled with its title, else its id. The icons `database` and `disk` make it a `database`; other icons, including `logos:` icons, leave an `element`. `in group` puts a group or a service inside another group.

**Edges.** Every edge is a relation: `a:R -- L:b` and `a:R --> L:b` go from `a` to `b`, `a:R <-- L:b` from `b` to `a`, and `a:R <--> L:b` both ways. A label written as `-[label]-` is the relation's label. `a{group}:R -- L:b` starts the edge at the group around `a`.

**Junctions.** A `junction` is not an element. Through junctions joined by edges, each service an edge comes from is related to each service an edge goes to, in the direction written. `title`, `accTitle` and `accDescr` are ignored; any other line is reported as skipped.

Fixture: [architecture](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/mermaid/architecture.mmd).

## PlantUML

A diagram between `@startuml` and `@enduml` is read with one grammar for component, deployment and sequence diagrams: declarations, nesting with `{ }`, and arrows. C4-PlantUML macros are read on top of it.

**Outside the subset.** A different start tag (`@startgantt`, `@startmindmap`, …) or a statement that belongs to another diagram type makes the whole diagram unsupported: `class`, `enum` and friends (class diagram), `state` or `[*]` (state), `start`, `stop`, `if (…)` and `:action;`, and the legacy `(*) -->` (activity), `object` and `map` (object), `robust` and `concise` (timing).

Fixtures: [unsupported-class](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/unsupported-class.puml), [unsupported-state](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/unsupported-state.puml), [unsupported-activity](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/unsupported-activity.puml), [unsupported-activity-legacy](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/unsupported-activity-legacy.puml), [unsupported-gantt](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/unsupported-gantt.puml).

### Component and deployment

**Declarations.** An element keyword followed by a name declares an element. The kind follows from the keyword:

| Keyword                                                                                                                                                      | Kind                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `actor`, `person`                                                                                                                                            | `person`                                                               |
| `component`, `[Name]`                                                                                                                                        | `component`                                                            |
| `database`, `storage`                                                                                                                                        | `database`                                                             |
| `queue`                                                                                                                                                      | `queue`                                                                |
| `node`                                                                                                                                                       | `node`                                                                 |
| `package`, `folder`, `frame`, `together`                                                                                                                     | `boundary`                                                             |
| `rectangle`, `cloud`, `card`                                                                                                                                 | `boundary` when they enclose `{ }` other elements, `element` otherwise |
| `participant`, `boundary`, `control`, `entity`, `collections`, `interface`, `() Name`, `artifact`, `file`, `agent`, `stack`, `usecase`, `hexagon`, `process` | `element`                                                              |

The label is the quoted part: `component "Order Service" as Orders` and `component Orders as "Order Service"` both give the label `Order Service`. With two bare names, `component Gateway as GW`, the first is the label and the second the alias. Stereotypes (`<<edge>>`, `<<$docker>>`), colors (`#lightblue`), tags and links are ignored, after the name or between the label and `as` (`frame "Test Center" <<$docker>> as center #Azure {`).

Fixtures: [component-declarations](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/component-declarations.puml), [component-stereotype-alias](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/component-stereotype-alias.puml).

**Descriptions.** Text in brackets after the name is the element's description: `database db [PostgreSQL]`, or over several lines, from `node miners [` to a line `]`. Separator lines (`===`, `---`, `...`) are left out.

Fixture: [component-descriptions](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/component-descriptions.puml).

**Nesting.** Elements declared inside a `{ }` block get the enclosing element as their parent, at any depth. Anonymous groups (`together {`, `rectangle {`, `cloud #Azure {`) do not become elements, and their content keeps the parent from outside.

Fixture: [deployment-nesting](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/deployment-nesting.puml).

**Arrows.** Every arrow is a relation, whatever its line style (`-`, `--`, `.`, `..`, `=`, `~`), head (`>`, `>>`, `|>`, `o`, `*`, `#`, `+`, …), color (`-[#red]->`) or direction hint (`-up->`, `-l->`). The text after `:` is the label. An arrow pointing left (`A <-- B`, `A <|-- B`) is a relation from `B` to `A`. The ends of an arrow can be aliases, `[Bracketed components]`, `() "Interfaces"`, `:Actors:` or `"Quoted names"`; the last four declare the element if it is new.

Fixture: [component-relations](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/component-relations.puml).

### Sequence

**Participants and messages.** Participants use the same declarations as above (`actor`, `participant`, `database`, `queue`, …; `order 10` is ignored). Messages are arrows: `->`, `-->`, `->>`, `->x`, and arrows pointing left. Activation shortcuts after the target (`++`, `--`, `**`, `!!`) are ignored. A participant used in a message without being declared is declared implicitly. In a diagram with a sequence-only statement (`participant`, `boundary`, `control`, `entity`, `collections`, `autonumber`, `activate`, `deactivate`, `return`), dashed arrows (`-->`, `<--`) are marked as **replies**, as in Mermaid. In component and deployment diagrams a dashed arrow is only a style.

Aliases can contain dots: `Center.Client -> Storage.Endpoint: upload()`.

Fixtures: [sequence](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/sequence.puml), [sequence-dotted](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/sequence-dotted.puml).

**Blocks.** Messages inside `alt`/`else`, `opt`, `loop`, `par`, `break`, `critical`, `group` and `box` are read as if the block were not there. Separators (`== Phase ==`, `...`, `|||`), `activate`, `deactivate`, `destroy`, `return`, `autonumber`, `ref over` and notes (one-line and multi-line, `note`, `hnote`, `rnote`) are ignored. Messages from or to outside the diagram (`[-> A`, `A ->]`) have no second element and are ignored.

Fixture: [sequence-blocks](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/sequence-blocks.puml).

### C4-PlantUML

**Elements.** The element macros are read with their alias, label, technology and description:

| Macros                                                                                  | Kind        |
| --------------------------------------------------------------------------------------- | ----------- |
| `Person`, `Person_Ext`                                                                  | `person`    |
| `System`, `System_Ext`                                                                  | `system`    |
| `Container`, `Container_Ext`                                                            | `container` |
| `Component`, `Component_Ext`                                                            | `component` |
| `SystemDb`, `ContainerDb`, `ComponentDb` and their `_Ext`                               | `database`  |
| `SystemQueue`, `ContainerQueue`, `ComponentQueue` and their `_Ext`                      | `queue`     |
| `Deployment_Node`, `Deployment_Node_L`, `Deployment_Node_R`, `Node`, `Node_L`, `Node_R` | `node`      |
| `Boundary`, `Enterprise_Boundary`, `System_Boundary`, `Container_Boundary`              | `boundary`  |

For `Person` and `System`, the third argument is the description. For containers, components and nodes, the third is the technology and the fourth the description. Named arguments (`$techn=`, `$descr=`, `$type=`) override the positions.

Fixtures: [c4-context](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/c4-context.puml), [c4-container](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/c4-container.puml).

**Nesting.** A boundary or a node followed by `{` is the parent of what it encloses, at any depth.

Fixture: [c4-deployment](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/c4-deployment.puml).

**Relations.** `Rel` and `BiRel`, with or without a direction suffix (`Rel_D`, `Rel_Up`, `Rel_Neighbor`, …), are relations with a label and a technology (third and fourth argument, or `$techn=`). `Rel_Back` and `Rel_Back_Neighbor` point from the second argument to the first. `BiRel` is one relation, from the first argument to the second.

Fixtures: [c4-context](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/c4-context.puml), [c4-container](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/c4-container.puml).

### Ignored and skipped

**Ignored.** Other diagrams in the same file (`@startmindmap` … `@endmindmap` after the `@startuml` one), comments (`'` and `/' … '/`), preprocessor lines (`!include` that archtrail leaves as written, `!define`, `!pragma`) and the bodies of `!procedure` and `!function` definitions, `skinparam` (including blocks), `sprite` definitions (including their pixel blocks), `<style>` blocks, `title`, `header`, `footer`, `legend` and `caption` (one-line and multi-line), notes, `hide`, `show`, `scale`, commands that list PlantUML's own resources (`listsprites`, `listfonts`, `colors`, …), layout directions, and the C4 layout and style macros (`LAYOUT_*`, `SHOW_LEGEND`, `Lay_*`, `AddElementTag`, `UpdateRelStyle`, …) carry no model and are not reported.

Fixture: [ignored](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/ignored.puml).

**Skipped.** Any other line, and a `}` that closes nothing, is reported as skipped. The rest of the diagram is still read.

Fixture: [skipped](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/plantuml/skipped.puml).

## draw.io

draw.io (diagrams.net) diagrams are drawings, not code: archtrail reads the shapes and arrows on the page, and where they are.

### Files

| File          | Diagrams                                                                                   | Picture on the site                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.drawio.svg` | One                                                                                        | The SVG itself, as draw.io drew it                                                                                                                                                                  |
| `.drawio`     | One per page, titled with the page name (or the file name, for draw.io's default `Page-1`) | A schematic drawn by archtrail from the positions in the file: boxes, ellipses, cylinders, actors, labels, colours and straight arrows through their waypoints. Icons and fine styling are left out |

Pages may be compressed (the draw.io default) or plain XML. A `.drawio.svg` holds the diagram only when it was exported with "Include a copy of my diagram", which draw.io and the VS Code extension do by default; without it the picture still shows, with a warning and no model. The model of a `.drawio.svg` comes from its first page. To get the exact picture on the site, save diagrams as `.drawio.svg`.

`.drawio.png` files are not read: they are binary, and archtrail reads diagrams as text.

Fixtures: [compressed](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/drawio/compressed.drawio), [picture](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/drawio/picture.drawio.svg), [unsupported-plain-svg](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/drawio/unsupported-plain-svg.drawio.svg).

### Shapes

Every shape with a label is an element, with the label as text (HTML labels lose their markup; line breaks become spaces) and the draw.io cell id as its alias. Labels on custom properties (`Edit Data`) are read too. The kind comes from the shape:

| Shape                                                                                         | Kind                                    |
| --------------------------------------------------------------------------------------------- | --------------------------------------- |
| Cylinder, data store, or a shape named for a database (`mxgraph.aws4.rds`, `dynamodb`, `sql`) | `database`                              |
| UML actor, or a shape named `user`, `users`, `person` or `actor`                              | `person`                                |
| A shape named for a queue or a topic (`queue`, `sqs`, `sns`)                                  | `queue`                                 |
| Cube, or a shape named `server` or `node`                                                     | `node`                                  |
| UML lifeline                                                                                  | `element` (`person` with an actor head) |
| A shape with other labelled shapes inside it                                                  | `boundary`                              |
| Any other shape                                                                               | `element`                               |

Text (`text` style), labels on arrows, and shapes without a label (icons, decorations) are drawing only: they are not part of the model and are not reported.

Fixture: [shapes](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/drawio/shapes.drawio).

### Arrows

An arrow between two labelled shapes is a relation, labelled with the arrow's text (its own label, or the labels placed on it). An arrow end is on a shape when the arrow is connected to it in draw.io, or, for an arrow drawn loose, when its end lies on or within 8 px of the shape (the smallest one, when several). An end connected to a shape without a label, such as an icon, belongs to the labelled shape around it.

An arrow with one end on a shape and the other on none, or with a label but on no shape at all, is left out of the model and noted (an `info`, not a warning): it may be a relation archtrail cannot finish, or an arrow to an icon. To make it a relation, connect it in draw.io, or label the shape it points to. A loose line without a label is a drawing and is not reported, and so is an arrow from a shape back to itself.

Fixture: [arrows](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/drawio/arrows.drawio).

### Containers

A shape inside another labelled shape is part of it: inside it in draw.io (a container, a swimlane, or a group within one), or simply drawn within its bounds. The smallest enclosing shape wins. The outer shape becomes a `boundary`.

Fixture: [containers](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/drawio/containers.drawio).

## Structurizr DSL

A [Structurizr DSL](https://docs.structurizr.com/dsl) workspace (`.dsl`) describes a model once and shows parts of it in views. archtrail reads the model and the views, draws each view as C4-PlantUML with the PlantUML renderer you already configured (a local jar or Kroki, see [rendering](../guides/rendering.md)), and gives each view the model of what it shows.

### Views

Each view is a diagram:

| View                                 | Shows, with `include *`                                                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `systemLandscape`                    | every person and software system                                                                                                               |
| `systemContext <system>`             | the system, and the people and software systems connected to it                                                                                |
| `container <system>`                 | the system's containers, framed by the system, and the people and software systems connected to them                                           |
| `component <container>`              | the container's components, framed by the container, and what they connect to: containers of the same system, else people and software systems |
| `dynamic <system or container or *>` | the steps written in the view (`a -> b "Does"`), numbered in order                                                                             |

A relationship between elements a view does not show is drawn between their nearest shown parents, as Structurizr does: in a container view, a component's call to another system becomes its container's. `include <id>` adds an element, `exclude <id>` removes one, `exclude "a -> b"` removes the relationships from `a` to `b` (`*` for any element), `autoLayout lr` lays the view out left to right, `title` sets its title. Without a title, a view is titled like in Structurizr: `[Container] Online Shop`. When two untitled views of one file would get the same title (two dynamic views of a system), each adds its key, or its position when it has none: `[Dynamic] Online Shop (SignIn)`.

The first view keeps the file's id (`arch/shop.dsl` → `arch-shop-dsl`); the others add their key (`arch-shop-dsl-containers`), or their position when they have none. A workspace without views is one diagram, the system landscape. `deployment`, `filtered`, `custom` and `image` views are not drawn.

Fixture: [views](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/views.dsl), [no-views](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/no-views.dsl).

### Elements

| Keyword                          | Kind                                                        |
| -------------------------------- | ----------------------------------------------------------- |
| `person`                         | `person`                                                    |
| `softwareSystem`                 | `system`                                                    |
| `container` (inside a system)    | `container`                                                 |
| `component` (inside a container) | `component`                                                 |
| any, styled `shape Cylinder`     | `database`; also with the tag `Database`                    |
| any, styled `shape Pipe`         | `queue`; also with the tags `Queue`, `Message Bus`, `Topic` |

An element's identifier is its alias, its name the label. The arguments after the name are the description, then, for containers and components, the technology, then the tags; `description`, `technology` and `tags` (or `tag`) inside the element's block say the same. Text blocks (`"""` … `"""`) are one value, without their indentation. A container's parent is its software system, a component's its container, when the view shows them. Elements tagged `External` are drawn with the `_Ext` macros. Groups and `enterprise` blocks are read through: their elements count, the groups are not drawn. `!element <id> {` adds to an element declared before; `!extend` and `!ref` are its older names.

Fixtures: [elements](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/elements.dsl), [shapes](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/shapes.dsl).

### Relationships

`a -> b "Description" "Technology"` is a relation, with the description as its label. It may be named (`r = a -> b`), written inside the source's or the target's block (`-> b`, `this -> b`, `a -> this`) and refer to elements declared later. A relationship with an archetype (`a --https-> b`) is read like `->`; the archetype's technology is not. With `!identifiers hierarchical`, elements are named after their parents (`shop.api`); inside an element's block, a short identifier is looked up among its children, then its parents'.

Fixtures: [relationships](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/relationships.dsl), [hierarchical](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/hierarchical.dsl).

### Ignored and skipped

Styles other than shapes, properties, perspectives, URLs, documentation, decisions, deployment environments and themes are ignored. `!const` values are substituted. Relative `!include`s are [written out in place](#files-split-with-include); an `!include` of a URL is reported as skipped. Also reported as skipped: `include`/`exclude` expressions (`element.tag==X`, `include a->b`), relationships to identifiers that do not exist, and statements archtrail does not know. A file that does not start with `workspace` is a fragment for a workspace to `!include` (a model, views, styles, or an empty placeholder): it is no diagram of its own. A workspace that cannot be read (unbalanced braces, `workspace extends` of a URL) is an error.

Fixture: [skipped](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/structurizr/skipped.dsl).

## D2

[D2](https://d2lang.com) diagrams are `.d2` files and ` ```d2 ` blocks in Markdown. archtrail renders them at build time (see [rendering](../guides/rendering.md#d2)) and reads their shapes and connections.

### Shapes

Every shape is an element: `api`, `api: Orders API`, `"my service"`, and a key path (`cloud.api`) declares the containers on the way. Its label is the label written after `:` or in `label:`, else its key; its id in the diagram is the key path, its alias. Several statements may share a line, separated by `;`. The kind comes from `shape`, set inline (`db.shape: cylinder`) or in the shape's block (`db: { shape: cylinder }`):

| `shape`                                | Kind       |
| -------------------------------------- | ---------- |
| `person`, `c4_person`                  | `person`   |
| `cylinder`, `stored_data`, `sql_table` | `database` |
| `queue`                                | `queue`    |
| `cloud`                                | `system`   |
| `package`                              | `boundary` |
| any other                              | `element`  |

A block string label (`|md # Orders|`) counts by its first line, without the Markdown heading marks.

Fixture: [shapes](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/d2/shapes.d2).

### Connections

`a -> b: label` is a relation from `a` to `b`, and so are `a -- b` and `a <-> b`; `a <- b` points from `b` to `a`. A chain (`a -> b -> c: label`) is a relation per arrow, each with the label. A `label` in the connection's block sets the label; `style` and arrowheads are ignored, and so are references to connections (`(a -> b)[0].style.stroke: red`).

Fixture: [connections](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/d2/connections.d2).

### Containers

A shape with shapes inside (`shop: { web; api }`, or `shop.web`) is their parent and becomes a `boundary`, unless its `shape` gives another kind. Inside a container, keys are relative to it and `_` is its parent: `api -> _.psp` connects to `psp` outside. The columns of a `sql_table` and the members of a `class` are fields, not shapes: a connection to a column belongs to its table.

Fixtures: [containers](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/d2/containers.d2), [tables](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/d2/tables.d2).

### Ignored and skipped

Styles, `vars`, `classes`, globs (`*.style…`), `direction`, icons, tooltips, links and the boards in `layers`, `scenarios` and `steps` are ignored: the model is the root board's. Comments (`#`) and block comments (`"""`) are skipped. Imports of a file (`...@file`, `x: @file`) are [written out in place](#files-split-with-include); partial imports (`x: @file.y`) are reported as skipped.

Fixture: [skipped](https://github.com/archtrail/archtrail/blob/main/packages/core/test/fixtures/model/d2/skipped.d2).

## Known limitations

- **Mermaid labels with nested brackets must be quoted.** `a(Foo (bar))` is cut at the first `)`; write `a("Foo (bar)")`.
- **One element per line in PlantUML.** Statements are read line by line; a declaration or an arrow split over several lines is reported as skipped. Only `[ … ]` descriptions may span lines.
- **`!include` of a URL is not read.** Only files in the diagrams directory are [written out](#files-split-with-include). Elements declared in a URL include are not part of the model; relations to them still create the elements, with their alias as the label.
- **No procedures or variables.** PlantUML `!procedure`, `!function` and `$variables` are not expanded.
- **Visual diffs of `.drawio.svg` files frame shapes, not arrows.** The SVG draw.io writes does not say which shapes an arrow joins; changed arrows are listed in the diff and drawn in the `.drawio` schematic.
- **One Structurizr statement per line.** As in Structurizr itself; a text block (`"""`) is one statement however many lines it spans.
- **draw.io lines have no line numbers.** Compressed pages and `.drawio.svg` files hold the diagram in one line, so validation points at the start of the page.

The subset grows over time. If a diagram you rely on is reported as skipped or unsupported, open an issue with the snippet.
