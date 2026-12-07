---

title: Hub
description: One site for the architecture of many repositories
order: 19
---

The hub is one static site for the architecture of many repositories: every system, the dependencies between them, their owners, and search across every system, element, diagram and decision. See the [live demo hub](https://archtrail.github.io/demo-hub/), built from four demo repositories.

## Set up a hub repository

In an empty repository:

```console
$ archtrail init --hub
```

That writes `archtrail.hub.yml` and a workflow that builds the hub and publishes it to GitHub Pages every night, on demand, and whenever a repository publishes its own site. Give it a token that can read the listed repositories as the secret `ARCHTRAIL_HUB_TOKEN`.

List the repositories in `archtrail.hub.yml`:

```yaml
title: Acme Architecture
repositories:
  - acme/payments # cloned; the hub reads its diagrams
  - repository: acme/orders
    ref: main # branch or tag (default: the default branch)
    source: docs/architecture # default: its archtrail config, else docs/architecture
    site: https://acme.github.io/orders/ # link diagrams to its published site
  - url: https://acme.github.io/shop/architecture.json # a published manifest
```

```console
$ archtrail hub build
  read    acme/payments (4 diagrams)
  read    acme/orders (2 diagrams)
  read    https://acme.github.io/shop/architecture.json (6 diagrams)
Built the hub: 3 systems and 2 dependencies from 3 of 3 repositories into _hub
```

## How repositories are read

- **`owner/name`**: the hub clones it (latest commit only) over HTTPS from `GITHUB_SERVER_URL` (default `https://github.com`), with the token in `ARCHTRAIL_HUB_TOKEN`, else `GITHUB_TOKEN`. It reads the repository's own `archtrail.config.yml` for `source`, `ignore`, `title` and `decisions`, and builds its manifest. Nothing is rendered: diagrams link to the repository's site when `site` is given, else to their files at the indexed commit. This works for private repositories, without GitHub Pages.
- **`url`**: the hub downloads a published [`architecture.json`](../reference/manifest.md), such as the one `archtrail build` writes next to a site. Diagrams link to that site.

A repository that cannot be read (not found, no access, no diagrams directory) is reported on the site, in the job summary and on stderr, and the hub is built from the others. `--fail-on-error` makes the command exit with 1 afterwards. A repository's config cannot point the hub at files outside the clone.

## Systems and dependencies

Each repository is one system: the one it declares (see [system](ownership.md#system)), else one named after the repository. Two systems depend on each other when:

- a diagram in either repository draws an arrow between an element of one and an element named like the other system (or a synonym of it), or
- a system lists the other under `dependsOn`.

Every dependency keeps its evidence: which diagram, at which line, with which label. Elements that two repositories merely share do not make a dependency. Why: [decision 9](../../decisions/0009-link-systems-by-name-in-the-hub.md).

## The site

- **Systems**: the plan, one lane per domain, systems placed left to right along their dependencies; then every system by domain, with a filter. Point at a system to see its arrows.
- **A page per system**: who uses it and what it uses, drawn as a detail, then every dependency with its evidence, its diagrams, decisions and the elements it shares with other systems.
- **Owners**: systems by the owners of the systems and of their diagrams.
- **Search**: every system, element, diagram and decision.
- **`hub.json`**, the index (systems, dependencies with evidence, elements across repositories), and `m/<system>.json`, each repository's manifest, for tools and agents. The [MCP server](ai-agents.md) answers from it with `--hub`.

## Updating when a repository publishes

A repository tells the hub it published with a `repository_dispatch` of type `archtrail-published`. The `architecture.yml` workflow from `archtrail init` sends it when the repository variable `ARCHTRAIL_HUB` names the hub (`owner/name`) and the secret `ARCHTRAIL_HUB_DISPATCH_TOKEN` may dispatch to it; [`archtrail/action/pages`](https://github.com/archtrail/action#archtrailactionpages) does the same with its `hub` and `hub-token` inputs. Without it, the hub updates at its nightly build.

## Webhooks for the whole organization

With `--previous <hub.json>` (a file or URL of the last build's index) and `--notify`, the hub compares every cloned repository whose commit changed with the commit it indexed last time, and sends [`architecture.merged`](webhooks.md) to `ARCHTRAIL_WEBHOOK_URL` for each one whose model changed: the same event, diff and owners the Action sends for one repository, so one webhook covers every repository in the hub. Events are signed with `ARCHTRAIL_WEBHOOK_SECRET` when it is set. Repositories read from a manifest URL send none: the hub has no sources to compare. The hub workflow keeps `hub.json` in the Actions cache for the next build.

All options: [`archtrail hub build`](../reference/cli.md#archtrail-hub-build).
