---

title: Ownership and metadata
description: Owners, domains and tags; element names and synonyms; the system a repository describes
order: 11
---

Each diagram can say who owns it, which domain it belongs to and how it is tagged. Metadata goes into the site's [`architecture.json`](../reference/manifest.md) and is searchable, so typing a team name finds its diagrams. Owners are also who the [pull request comment](review.md#owners-and-tickets) names.

## Where metadata comes from

Put an `architecture.yml` (or `.yaml`) in any folder of the diagrams directory. It applies to that folder and everything below it:

```yaml
# docs/architecture/payments/architecture.yml
owner: payments-team
domain: payments
tags: [pci]

diagrams: # optional: single files, relative to this folder
  refund.puml:
    owner: refunds-team
```

A Markdown file can set its own metadata in front matter. Other front matter keys are ignored, so settings for other tools can stay:

```markdown
---

owner: checkout-team
tags: [web]
---

# Checkout
```

When several sources set the same field, the most specific wins, field by field: folders from the top down, then `diagrams:` entries, then front matter.

Without metadata, owners still come from what the repository already says:

- **`CODEOWNERS`** (in `.github/`, the root or `docs/`): diagrams without an `owner` take the owners of their file. A team that already owns `docs/architecture/payments/` owns its diagrams too.
- **Backstage `catalog-info.yaml`** at the repository root: its owner and domain apply to every diagram that does not set its own. See [system](#system).

Mistakes in metadata (an unknown key, a wrong type, a file under `diagrams:` that does not exist) are warnings in `build` and `serve`, and errors in `validate`.

## Required fields

To require a field on every diagram, list it in the [config file](../reference/configuration.md):

```yaml
metadata:
  required: [owner]
```

`archtrail validate` then fails on diagrams without it (`missing-metadata`).

## Element names

archtrail knows an element by its name: "Payment Service" in a Mermaid flowchart and in a PlantUML sequence diagram are the same element (see [how diagrams link up](writing-diagrams.md#how-diagrams-link-up)). `validate` warns when two diagrams use names that look like a typo of each other (`similar-elements`). A one-word name and its plural ("Plugin" and "Plugins") are not reported: they usually name a thing and a group of them. To settle a warning, fix the name, or say what the names mean under `elements:` in any `architecture.yml`:

```yaml
elements:
  synonyms: # the same element under other names
    Orders DB: [PostgreSQL, orders-db]
  distinct: # different elements, even though the names look alike
    - [Web App, Web API]
```

- `elements:` applies to the whole project, whichever folder the file is in, since an element has one identity across all diagrams.
- Names are compared ignoring case, accents and punctuation.
- Two names used together in one diagram are never reported: the author clearly meant two elements.
- Entries that no diagram uses are reported (`unused-elements`), so the list does not go stale.

## System

Say which system the repository describes, in the `architecture.yml` at the root of the diagrams directory:

```yaml
# docs/architecture/architecture.yml
owner: payments-team
domain: payments
system:
  name: Payments # or just: system: Payments
  description: Takes card payments and refunds
  dependsOn: [Orders, Ledger] # optional: dependencies not drawn in any diagram
```

The system goes into `architecture.json`, with the root owner, domain and tags unless it sets its own. The [hub](hub.md) uses its name to link repositories: when a diagram in one repository draws an arrow to an element named like another repository's system (or a synonym of it), the hub shows a dependency between the two.

### Backstage

A repository with a Backstage `catalog-info.yaml` at its root needs none of this. archtrail reads its `System` entity, else its `Component`:

| archtrail   | Backstage                                               |
| ----------- | ------------------------------------------------------- |
| name        | `metadata.title`, else `metadata.name`                  |
| description | `metadata.description`                                  |
| tags        | `metadata.tags`                                         |
| owner       | `spec.owner`, without `group:`                          |
| domain      | `spec.domain` of a System, `spec.system` of a Component |
| dependsOn   | `spec.dependsOn`                                        |

Owner and domain also become defaults for every diagram. Anything under `system:` in `architecture.yml` wins over Backstage, field by field. A `catalog-info.yaml` that cannot be read is a `backstage` warning.
