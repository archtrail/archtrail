---

title: architecture.json
description: The machine-readable manifest written next to every site
order: 34
---

`archtrail build` writes `architecture.json` at the root of the site: every diagram with its metadata and last change, the repository it comes from, the system it describes, and the model, every element and relation merged across diagrams, plus the decision records. The [hub](../guides/hub.md) reads it, and so can any tool, in any language.

The [JSON Schema](https://raw.githubusercontent.com/archtrail/archtrail/main/packages/core/schema/architecture.schema.json) describes it; each file names it in `$schema`. This site's own manifest is at [architecture.json](https://archtrail.github.io/archtrail/architecture.json).

## Top level

| Field           | Description                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `schemaVersion` | `1`. Raised only for changes that break readers                                                                   |
| `generator`     | `name` and `version` of archtrail                                                                                 |
| `generatedAt`   | When the file was written, ISO 8601                                                                               |
| `title`         | The site title                                                                                                    |
| `repository`    | `url` (never with credentials), `commit`, `branch`, `directory`: fields git cannot tell are left out              |
| `system`        | `name`, `key`, `description`, `owner`, `domain`, `tags`, `dependsOn`: see [system](../guides/ownership.md#system) |
| `diagrams`      | Every diagram, below                                                                                              |
| `elements`      | Every element of the model, merged across diagrams by key, sorted by label                                        |
| `relations`     | Every arrow between two elements, merged across diagrams                                                          |
| `decisions`     | Decision records, sorted by number                                                                                |

## Diagrams

| Field                     | Description                                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `id`                      | Stable id, from the path: `payments/checkout.md` → `payments-checkout-md`                                 |
| `title`                   | The diagram's title                                                                                       |
| `format`                  | `plantuml`, `mermaid`, `drawio`, `structurizr` or `d2`; an open list, see [compatibility](#compatibility) |
| `path`                    | Source file, relative to the diagrams directory                                                           |
| `category`                | First directory under the diagrams directory, or `general`                                                |
| `page`                    | The diagram's page, relative to the manifest                                                              |
| `owner`, `domain`, `tags` | [Metadata](../guides/ownership.md)                                                                        |
| `history`                 | `revisions` and `lastChanged` (`commit`, `date`, `author`, `subject`), when the git history was read      |
| `model`                   | `supported`, the keys of its `elements`, and how many statements were `skipped`; or why it is unsupported |

## Elements and relations

An element has a `key` (its normalized name, see [how diagrams link up](../guides/writing-diagrams.md#how-diagrams-link-up)), a `label`, a `kind` (`person`, `system`, `container`, `component`, `database`, `queue`, `node`, `boundary` or `element`), its `technology` and `description` when a diagram gives them, its other `names`, and the `diagrams` it appears in with the line. A relation has `from`, `to` and the `diagrams` that draw it, each with its label and line.

## Decisions

`id` (`adr-0001` for numbered records), `number`, `title`, `status` (a known one in lower case, `accepted` or `superseded by ADR-0005`; any other as written), `date`, `deciders`, `path`, `page`, and the ids of the `diagrams` it links to and the keys of the `elements` it names.

## Compatibility

`architecture.json` and the [webhook events](webhook-events.md) are frozen at `schemaVersion` 1. A reader written today keeps working with every archtrail release that writes version 1.

**What a release may change without raising `schemaVersion`:**

- add an optional field, anywhere;
- add a value to an open list: `format`, element `kind`, and the webhook `event` name.

**What it never does within version 1:** remove or rename a field, change its type or meaning, make an optional field required, add a value to a closed list (a model's `supported`, a diagram's change `status` in events), or refuse fields it does not know.

**What a reader should do:**

- ignore fields it does not know;
- accept values it does not know in open lists: show an unknown `format` as written, and treat an unknown `kind` as `element`;
- reject a `schemaVersion` it does not know, with a message, instead of guessing.

**When version 2 comes:** only with a major release of archtrail, announced in the release before it. The version 1 schema stays published at its URL. The hub reads both versions for at least one major release, so repositories can upgrade one at a time.

The published JSON Schemas say the same: open lists accept any string, and `additionalProperties` is never `false`. A test compares them with a copy frozen at version 1 and fails on any change that would break a reader.
