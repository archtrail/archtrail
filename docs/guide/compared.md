---

title: How archtrail compares
description: Structurizr, Backstage, Kroki, and wikis and drawing tools
order: 2
---

archtrail does one thing: it treats architecture diagrams as code that gets reviewed. It starts from the PlantUML, Mermaid, D2, draw.io and Structurizr diagrams teams already keep, and adds what code has and diagrams usually lack: history, review, ownership and an audit trail. Here is how that sits next to the tools teams often compare it with. Several of them work well together with archtrail.

## At a glance

|                                  | archtrail                                                    | Structurizr                    | Backstage                         | Kroki                  | Wikis, drawing tools |
| -------------------------------- | ------------------------------------------------------------ | ------------------------------ | --------------------------------- | ---------------------- | -------------------- |
| Source of the diagrams           | PlantUML, Mermaid, D2, draw.io, Structurizr DSL, as they are | its own DSL, a C4 model        | any, through TechDocs and plugins | many diagram languages | drawn by hand        |
| Lives in the repository          | yes                                                          | yes (the DSL)                  | catalog files, docs               | not its concern        | no                   |
| Model of elements and relations  | read from the diagrams                                       | the model comes first          | catalog entities                  | no                     | no                   |
| What changed in a pull request   | elements, relations, images                                  | no                             | no                                | no                     | no                   |
| History of each diagram          | every commit                                                 | through git, as text           | no                                | no                     | page versions        |
| Owners, audit trail of approvals | yes                                                          | no                             | owners in the catalog             | no                     | no                   |
| Output                           | static site, JSON                                            | a server, or exported diagrams | a portal you run                  | images                 | pages                |

## Structurizr

[Structurizr](https://structurizr.com) is built around the C4 model: you describe the model once, in the Structurizr DSL, and generate views of it. That gives a consistent model by construction, and it is a good choice for a team ready to adopt the C4 model and the DSL.

archtrail goes the other way ([decision 2](../decisions/0002-read-the-diagrams-teams-already-write.md)). It starts from the diagrams a team already has, in the languages it already writes, with nothing to rewrite or learn, and builds a model by reading them: the same name in two diagrams is one element. Consistency comes from checks instead of construction: `validate` warns about names that look like a typo of each other.

What archtrail adds is the review: what a pull request changed in the architecture, element by element, with marked images, owners and an audit trail. The two work together: archtrail reads Structurizr DSL workspaces too, one diagram per view, so a team that uses Structurizr gets the reviewed diffs on its views ([supported syntax](reference/supported-syntax.md#structurizr-dsl)).

## Backstage

[Backstage](https://backstage.io) is a developer portal: a catalog of services, their owners and their documentation, with a large plugin ecosystem, run as a server by a platform team.

archtrail is not a portal. It is static files from the diagrams in each repository, and it reads Backstage where it exists: a `catalog-info.yaml` at the root of a repository gives the system's name, owner, domain and dependencies ([ownership](guides/ownership.md#backstage)). The two fit together: Backstage knows which services exist and who owns them; archtrail knows what the diagrams say about them and how that changed in each pull request. A [Backstage plugin](https://github.com/archtrail/archtrail/tree/main/packages/backstage) shows what the diagrams say about each entity, from `architecture.json`; it is not on npm yet.

## Kroki and PlantUML servers

[Kroki](https://kroki.io) and PlantUML servers render one diagram source to one image. archtrail builds the whole site around the rendering: history, elements, decisions, search and reviewed diffs. It can use your own Kroki server as its [renderer](guides/rendering.md), so the two work together, and it refuses the public servers unless you allow them, since they would receive every diagram.

## Wikis and drawing tools

Confluence, draw.io, Miro and the like make diagrams easy to draw and to share. But they live far from the code, and changes to them go unreviewed, so they drift: the architecture changes in a pull request, and the diagram in the wiki does not.

With archtrail, diagrams live in the repository and change in the same pull request as the code, where they are reviewed by the same people. [Strict mode](guides/review.md#strict-mode) can even fail a pull request that changes code without its diagrams.

## When archtrail is not the right tool

- You want to design a model first and derive every view from it: use Structurizr.
- You need a portal for everything about every service, not only architecture: use Backstage, and let it link to archtrail sites.
- Your diagrams live outside the repository, in Miro, Lucidchart or a wiki: archtrail reads files in the repository (PlantUML, Mermaid, D2, draw.io, Structurizr DSL).
