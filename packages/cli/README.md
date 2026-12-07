# @archtrail/cli

Command-line interface for archtrail. Builds a static, interactive site from architecture diagrams kept as code.

> Early development. Commands and options may change before v1.0.

```sh
archtrail init                        # example diagram, config file, GitHub workflows
archtrail validate                    # check the diagrams
archtrail diff origin/main...HEAD     # what this branch changed in the architecture
archtrail report v1.0..v2.0           # audit trail: changes, pull requests, approvals
archtrail notify architecture.changed --from-json diff.json   # webhook event
archtrail serve                       # preview on http://127.0.0.1:4000, live reload
archtrail build                       # docs/architecture → _site
archtrail build diagrams -o public --title "Payments Architecture"
archtrail build --plantuml-jar ./plantuml.jar
```

## `archtrail init`

Sets up archtrail in the current directory. Existing files are left alone unless you pass `--force`.

```text
$ archtrail init
  create  docs/architecture/overview.md
  create  archtrail.config.yml
  create  .github/workflows/architecture.yml
  create  .github/workflows/architecture-diff.yml
  create  .github/workflows/architecture-comment.yml
  create  .github/workflows/architecture-cleanup.yml
  create  .github/workflows/architecture-report.yml
  update  .gitignore (_site/, .archtrail-cache/)
```

| File                                                        | What it is                                                                                                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/architecture/overview.md`                             | An example Mermaid diagram in Markdown, to replace with your own                                                                                                                                       |
| `archtrail.config.yml`                                      | Source directory, output directory and title, with the other settings commented out                                                                                                                    |
| `.github/workflows/architecture.yml`                        | Validates diagrams on pull requests; builds and publishes to GitHub Pages on pushes to `main`                                                                                                          |
| `.github/workflows/architecture-{diff,comment,cleanup}.yml` | The [archtrail Action](https://github.com/archtrail/action): one comment per pull request with what changed, before/after images, owners and tickets; split in three so a fork never gets write access |
| `.github/workflows/architecture-report.yml`                 | Attaches the [audit report](#archtrail-report-fromto-dir) to every GitHub Release                                                                                                                      |

The workflow runs archtrail from its Docker image (`ghcr.io/archtrail/archtrail`), which includes Java and PlantUML, so it works in a repository of any language. To publish, set **Settings > Pages > Source** to **GitHub Actions**.

| Option           | Description                                                         |
| ---------------- | ------------------------------------------------------------------- |
| `--source <dir>` | Diagrams directory (default `docs/architecture`)                    |
| `-t`, `--title`  | Site title (default: the directory name followed by "Architecture") |
| `--no-workflow`  | Do not create any GitHub Actions workflow                           |
| `--no-review`    | Only `architecture.yml`: no pull request comment, no release report |
| `-f`, `--force`  | Overwrite files that already exist                                  |

### Agents keep the diagrams current

When AI agents write the code, the diagrams are what people review. `archtrail init --agents` tells the agents to keep them current:

```console
$ archtrail init --agents
  create  AGENTS.md
  create  CLAUDE.md
  create  .github/copilot-instructions.md
  create  .cursor/rules/archtrail.mdc
  create  .mcp.json
```

The rules are the same in each file: when a change adds, removes or rewires a service, a database, a queue or a dependency, find the diagrams that draw it (with the [MCP server](#archtrail-mcp-dir)'s `get_element`), update them in the same change with the names the other diagrams use, and check them with `check_diagrams` or `archtrail validate` before committing. Existing `AGENTS.md`, `CLAUDE.md` and Copilot instructions keep their content: the rules go in a section between `<!-- archtrail:begin -->` and `<!-- archtrail:end -->`, which running the command again updates. `.mcp.json` gets an `archtrail` server next to the ones it has.

The pull request comment then says which diagrams an agent changed: a commit by the agent, or with it in a `Co-authored-by:` trailer, changed the diagram's file. Claude, GitHub Copilot, Cursor, Codex, Devin, Jules, Gemini, Amazon Q and Aider are recognized; add others under `agents` in the config file, as text in their `Name <email>`:

```yaml
agents: [archbot@acme.internal]
```

## `archtrail build [dir]`

Finds every diagram under `dir` (default `docs/architecture`) and writes the site with [`@archtrail/viewer`](../viewer).

| Option                     | Default                 | Description                                                             |
| -------------------------- | ----------------------- | ----------------------------------------------------------------------- |
| `-o`, `--out <dir>`        | `_site`                 | Output directory                                                        |
| `-t`, `--title <text>`     | `Architecture Diagrams` | Site title                                                              |
| `--plantuml-jar <path>`    | `$PLANTUML_JAR`         | Render PlantUML with a local `plantuml.jar`                             |
| `--plantuml-server <url>`  | `$PLANTUML_SERVER`      | Render PlantUML with your own PlantUML server                           |
| `--kroki <url>`            | `$KROKI_URL`            | Render PlantUML with your own Kroki server                              |
| `--allow-public-server`    |                         | Allow `kroki.io` or `plantuml.com`, see below                           |
| `--allow-include <prefix>` |                         | Let PlantUML include URLs or absolute paths with this prefix, see below |
| `--cache-dir <dir>`        | `.archtrail-cache`      | Where rendered diagrams are kept between builds                         |
| `--no-cache`               |                         | Render everything, without the cache                                    |
| `--no-history`             |                         | Skip the per-diagram version history read from git                      |
| `-c`, `--config <file>`    | see below               | Config file to use                                                      |

Without a renderer, PlantUML pages show their source and an error; Mermaid always renders in the browser.

### Rendering

Pick one renderer:

| Renderer            | Needs                                     | Diagrams leave the machine?      |
| ------------------- | ----------------------------------------- | -------------------------------- |
| `--plantuml-jar`    | Java, and Graphviz for most diagram types | No                               |
| `--kroki`           | A [Kroki](https://kroki.io) server        | Only to the Kroki server you run |
| `--plantuml-server` | A PlantUML server                         | Only to the server you run       |

The site always renders Mermaid in the browser. `validate` also renders Mermaid at build time, to find syntax errors, with the same choice: Kroki next to `--kroki`, and a headless browser next to a jar. The browser is `$ARCHTRAIL_BROWSER`, else Chrome or Edge installed on the machine, else Chrome Headless Shell, downloaded once to `~/.cache/archtrail/browsers`. A PlantUML server cannot render Mermaid; `--no-mermaid` skips the check.

Kroki needs no Java or Graphviz where the site is built: run `docker run -p 8000:8000 yuzutech/kroki`, or a `yuzutech/kroki` service container in CI, and pass `--kroki http://localhost:8000`.

There is no default server, and the public servers at `kroki.io` and `plantuml.com` are refused unless you pass `--allow-public-server` (or set `allowPublicServer: true`): they would receive the full source of every diagram.

### Includes

A pull request can change any diagram, and CI renders it. So PlantUML may only read what is in the project:

- allowed: the standard library (`!include <C4/C4_Container>`) and relative paths that stay inside the directory archtrail runs from; relative includes resolve against it
- refused: URLs (`!include https://…`, `!includeurl`, `%load_json`, `<img:http…>`) and absolute paths, unless you allow their prefix
- always refused: paths that climb out with `..`, and targets built from variables (`!include $path`), which cannot be checked before rendering

A refused include is a `plantuml-file-access` error in `validate`, and the diagram is not sent to any renderer. Allow what you trust by prefix:

```yaml
allowIncludes:
  - https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/
```

or `--allow-include <prefix>`, repeated for more. The jar also runs in PlantUML's own `ALLOWLIST` security profile, with the same directory and URLs, so even a computed path cannot read other files or environment variables. A PlantUML or Kroki server follows its own settings; Kroki's default refuses every include.

### Render cache

Rendered diagrams are kept in `.archtrail-cache/`, keyed by the diagram code and the renderer (the jar's content, or the server's URL), so a build only renders what changed. With version history, that saves rendering every past version again on every build. `build` prints how many diagrams came from the cache, and removes entries unused for 30 days. Failed renders are never cached.

In GitHub Actions, keep the cache between runs with `actions/cache`; the workflow written by `archtrail init` does:

```yaml
- uses: actions/cache@v6
  with:
    path: .archtrail-cache
    key: archtrail-${{ hashFiles('docs/architecture/**') }}
    restore-keys: archtrail-
```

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
plantuml: # one renderer, either this...
  jar: tools/plantuml.jar
  # server: http://localhost:8080
# kroki: # ...or this
#   server: http://localhost:8000
# allowPublicServer: true # needed for kroki.io or plantuml.com
# allowIncludes: # URL or path prefixes PlantUML may !include
#   - https://raw.githubusercontent.com/plantuml-stdlib/
cache: .archtrail-cache # render cache directory, or false
metadata:
  required: [owner] # validate fails on diagrams without these fields
decisions: docs/adr # Architecture Decision Records, or false
pages: docs/guide # Markdown pages for the Docs tab
home: docs # open the site on the Docs home page instead of the diagrams
tickets: # link issue keys in diffs
  url: https://acme.atlassian.net/browse/{key}
strict: # code that must not change without its diagrams (diff --strict)
  - code: services/payments
    diagrams: payments/**
agents: [archbot@acme.internal] # more AI agents to mark in diffs, besides the known ones
```

- Paths in the file are relative to the file itself, so the result does not depend on where you run the command from.
- Command-line options win over environment variables (`PLANTUML_JAR`, `PLANTUML_SERVER`, `KROKI_URL`), which win over the config file. A CI job can override one setting without editing the file.
- Unknown keys are errors, so a typo never goes unnoticed.
- `--config <file>` reads another file. Without it, archtrail looks for one config file in the current directory and stops if it finds more than one.

The config file is YAML or JSON on purpose: any project can use it, whatever its language.

## Metadata

Each diagram can say who owns it, which domain it belongs to and how it is tagged. Metadata goes in the site's `architecture.json` manifest and is searchable, so typing a team name finds its diagrams.

Diagrams without an `owner` take their owners from the repository's `CODEOWNERS` file, so a team that already owns `docs/architecture/payments/` there owns its diagrams too. A Backstage `catalog-info.yaml` at the repository root comes first: its owner and domain apply to every diagram that does not set its own (see [System](#system)).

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

When several sources set the same field, the most specific wins, field by field: folders from the top down, then `diagrams:` entries, then front matter. Mistakes in metadata (an unknown key, a wrong type, a file under `diagrams:` that does not exist) are warnings in `build` and `serve`, and errors in `validate`.

To require a field on every diagram, list it under `metadata.required` in the config file; `validate` then fails on diagrams without it.

### Element names

archtrail knows an element by its name: "Payment Service" in a Mermaid flowchart and in a PlantUML sequence diagram are the same element (see [identity](../../docs/supported-syntax.md#identity-how-diagrams-link-up)). `validate` warns when two diagrams use names that look like a typo of each other, such as "Payment Service" and "Payment Servce". To settle a warning, fix the name, or say what the names mean under `elements:` in any `architecture.yml`:

```yaml
elements:
  synonyms: # the same element under other names
    Orders DB: [PostgreSQL, orders-db]
  distinct: # different elements, even though the names look alike
    - [Web App, Web API]
```

`elements:` applies to the whole project, whichever folder the file is in, since an element has one identity across all diagrams. Names are compared ignoring case, accents and punctuation. Two names used together in one diagram are never reported: the author clearly meant two elements. Entries that no diagram uses are reported, so the list does not go stale.

### System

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

The system goes into `architecture.json`, with the root owner, domain and tags unless it sets its own. The [hub](../../ROADMAP.md) uses its name to link repositories: when a diagram in one repository draws an arrow to an element named like another repository's system (or a synonym of it), the hub shows a dependency between the two.

A repository with a Backstage `catalog-info.yaml` at its root needs none of this. archtrail reads its `System` entity, else its `Component`: the name (`metadata.title`, else `metadata.name`), description, tags, owner (`spec.owner`, without `group:`), domain (`spec.domain` of a System, `spec.system` of a Component) and `spec.dependsOn`. Owner and domain also become defaults for every diagram. Anything under `system:` in `architecture.yml` wins over Backstage, field by field.

## Decisions

Architecture Decision Records explain why a diagram looks the way it does. archtrail reads them in the [MADR](https://adr.github.io/madr/) and [adr-tools](https://github.com/npryce/adr-tools) formats, gives each one a page, and links it to diagrams and elements:

- **Diagrams** a record links to, with an ordinary Markdown link to the diagram file (`[checkout](../architecture/payments/checkout.mmd)`), or lists in its front matter (`diagrams: [payments/checkout.mmd]`, relative to the diagrams directory). In a Markdown file with several diagrams, an anchor naming a diagram's heading (`checkout.md#checkout-sequence`) picks that one. The diagram's page gets a Decisions panel (`d`).
- **Elements** a record names in its text, by their name or any synonym. The element's page lists it, and so does the Decisions panel of every diagram the element appears in.

Records are the `.md` files in the decisions directory and below, except `README`, `index` and `template` files. The directory is `--decisions <dir>`, else `decisions` in the config file (`false` turns them off), else the directory adr-tools records in `.adr-dir`, else the first of `docs/adr`, `docs/adrs`, `docs/decisions`, `docs/architecture/decisions`, `docs/architecture/adr`, `doc/adr`, `doc/architecture/decisions`, `adr` and `decisions` that exists.

Number, title, status, date and deciders come from the file name, the title (`# 2. Use Kafka`), front matter, `* Status:` lines or a `## Status` section. Raw HTML in a record is shown as text, and links to files that are not on the site become plain text.

## Docs pages

A site can carry its own documentation: guides, an arc42 or runbook, a getting-started page. Point `pages` in the config file (or `--pages <dir>`) at a directory of Markdown files, and every `.md` file in it and below becomes a page under a Docs tab, with the other pages beside it. There is no default directory: a `docs` directory often holds files that are not meant for the site.

- **Title** from `title` in the front matter, else the first `#` heading, else the file name. `description` shows under the title.
- **Order**: `README.md` or `index.md` at the top is the Docs home page and comes first; then by `order` in the front matter, else a number prefix of the file name (`01-install.md`), else by path. Pages in a subdirectory are grouped under its name.
- **Links** to other pages, to diagram files and to decision records go to their pages on the site, `#anchors` included: headings get the same ids as on GitHub. A page lists the diagrams it links to under its text.
- **Images** inside the pages directory are copied into the site. Raw HTML is shown as text, and links to files that are not on the site become plain text, as in decisions.

With `home: docs`, the site opens on the Docs home page and the diagrams list moves to `diagrams.html`: a project site whose first page explains the project. archtrail's own site is built this way.

## `archtrail serve [dir]`

Builds the site, serves it on <http://127.0.0.1:4000> and rebuilds it whenever a diagram changes. Open pages reload by themselves, so you can keep the browser next to your editor while you draw.

```text
$ archtrail serve
Built 6 diagram pages in 412 ms
Serving /repo/_site on http://127.0.0.1:4000/
Watching /repo/docs/architecture for changes. Press Ctrl+C to stop.
```

| Option              | Default     | Description                                              |
| ------------------- | ----------- | -------------------------------------------------------- |
| `-p`, `--port <n>`  | `4000`      | Port; `0` picks a free one                               |
| `--host <name>`     | `127.0.0.1` | Interface to listen on. The default is this machine only |
| `--no-watch`        |             | Build and serve once                                     |
| `-o`, `--out <dir>` | `_site`     | Output directory                                         |
| `--no-history`      |             | Skip the version history, for faster rebuilds            |

It reads the same config file and PlantUML options as `build`. Each distinct PlantUML diagram is rendered once per session, so a rebuild only renders what changed. A build that fails, for example on a half-saved file, is reported and the last good site keeps being served. Changes to the config file need a restart.

## `archtrail validate [dir]`

Checks diagrams without building a site. Run it in CI or a pre-commit hook to catch mistakes before they reach the published site.

```text
$ archtrail validate
payments/flow.mmd:1: warning [mermaid-type] Unknown Mermaid diagram type "flowchat". The first line should name the type, such as flowchart or sequenceDiagram.
payments/refund.puml:1: error [plantuml-markers] @startuml has no @enduml.
✗ 1 error, 1 warning in 6 diagrams
```

| Rule                | Severity | Finds                                                                                                                                               |
| ------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata`          | error    | An invalid `architecture.yml` or front matter, see [Metadata](#metadata)                                                                            |
| `backstage`         | warning  | A `catalog-info.yaml` that cannot be read, or whose entity has no name, see [System](#system)                                                       |
| `missing-metadata`  | error    | A diagram without a field listed in `metadata.required`                                                                                             |
| `empty`             | error    | A diagram with no content, or only front matter and comments                                                                                        |
| `plantuml-markers`  | error    | `@startuml` without `@enduml`, or mismatched markers                                                                                                |
| `plantuml-markers`  | warning  | No `@startuml`/`@enduml` at all (some renderers need them)                                                                                          |
| `plantuml-render`   | error    | A PlantUML syntax error. Only with a renderer configured                                                                                            |
| `mermaid-render`    | error    | A Mermaid syntax error. Only with Kroki or a jar (headless browser)                                                                                 |
| `mermaid-type`      | warning  | A first line that is not a known Mermaid diagram type, often a typo                                                                                 |
| `duplicate-title`   | warning  | Two diagrams with the same title, which makes search results ambiguous                                                                              |
| `similar-elements`  | warning  | Element names in different diagrams that look like a typo of each other, see [Element names](#element-names)                                        |
| `model-skipped`     | warning  | A line in a diagram that archtrail could not read as elements or relations, see [supported syntax](../../docs/supported-syntax.md)                  |
| `elements`          | error    | Contradicting `elements:` entries, such as a name that is a synonym of two others                                                                   |
| `unused-elements`   | warning  | An `elements:` entry that no diagram uses                                                                                                           |
| `decision`          | warning  | A decision record whose front matter cannot be read, or lists a diagram that does not exist, see [Decisions](#decisions)                            |
| `page`              | warning  | A Docs page whose front matter cannot be read, or that shows an image that is missing or outside the pages directory, see [Docs pages](#docs-pages) |
| `model-unsupported` | info     | A diagram type outside the supported syntax, such as a Gantt chart: it renders, but has no elements or relations. Never fails                       |

It reads the same config file and takes the same renderer, cache and `--config` options as `build`, and shares the render cache with it: diagrams that rendered once are not rendered again.

| Option                | Description                                                                            |
| --------------------- | -------------------------------------------------------------------------------------- |
| `--strict`            | Fail on warnings too                                                                   |
| `-f`, `--format text` | One line per issue (`file:line: severity [rule] message`), then a summary. Default     |
| `--format json`       | Print `{ valid, diagrams, rendered, errors, warnings, notes, issues }`. Also: `--json` |
| `--format github`     | GitHub Actions annotations: each issue shows up on the pull request, at the diagram    |

Issues about a line (`model-skipped`, `similar-elements`) point at that line. Other issues about a diagram point at the line where the diagram starts, inside the Markdown fence for diagrams in Markdown files. Notes (`info`) are printed and counted, but never fail, not even with `--strict`; in GitHub Actions they are notice annotations.

## `archtrail diff <base>[..<head>] [dir]`

Compares two versions of the diagrams: which diagrams were added, removed or modified, and in each, which elements and relations were added, removed or changed.

| Range                | Compares                                                            |
| -------------------- | ------------------------------------------------------------------- |
| `main`               | `main` with the working tree, uncommitted changes included          |
| `v1.0..v2.0`         | two branches, tags or commits                                       |
| `origin/main...HEAD` | where `HEAD` branched off `origin/main` with `HEAD`: a pull request |

```text
$ archtrail diff origin/main...HEAD
+ Billing  billing/flow.mmd: 4 elements, 3 relations
~ Checkout sequence  payments/checkout.md
    + Fraud Service
    + Order Service → Fraud Service: "Screen order"
    ~ Order Service → Payment Service: label "Pay" → "Authorize payment"
~ Production Deployment  platform/deployment.mmd: no model changes

3 diagrams changed (1 added, 0 removed, 2 modified); across the project, elements: 5 new, 0 gone, relations: 4 new, 0 gone.
```

"No model changes" means the diagram's layout, styling or comments changed, not what it says. Element names are matched with the synonyms of the newer version, and diagrams by path: a renamed file is one diagram removed and one added. Reading revisions needs the commits locally; in GitHub Actions, check out with `fetch-depth: 0`.

| Option                  | Description                                                     |
| ----------------------- | --------------------------------------------------------------- |
| `-f`, `--format text`   | One line per change, then a summary. Default                    |
| `--format json`         | The whole diff: `{ base, head, diagrams, elements, relations }` |
| `--format markdown`     | For a pull request comment                                      |
| `--images <dir>`        | Also write marked before and after images, see below            |
| `--images-url <url>`    | With `--format markdown`: show the images, published at `<url>` |
| `--from-json <file>`    | Print a diff saved with `--format json` again, without git      |
| `--ticket-text <text>`  | More text to find issue keys in, e.g. the pull request title    |
| `--strict`              | Fail when code marked in `strict` changed without its diagrams  |
| `-c`, `--config <file>` | Config file; `source` and `ignore` apply to both versions       |

In GitHub Actions, the Markdown is also added to the job summary.

`--from-json` reads a diff saved with `--format json` and prints it in any format, without git or the diagrams: the [archtrail Action](https://github.com/archtrail/action) computes the diff in a job without write access, then writes the pull request comment from the saved file in another. The file is checked field by field, so a tampered one is refused instead of printed.

### Owners and tickets

The Markdown names, under each changed diagram, its **owners**: its `owner` metadata, or else what `CODEOWNERS` (`.github/`, the root or `docs/`) says about its file. GitHub users and teams (`@acme/payments`) stay mentions; anything a diagram itself contains cannot mention anyone. It also lists the other diagrams that show an element the change adds, removes or changes, with their owners: who else should look.

Issue keys (`PAY-123`) in the messages of the commits the range adds, and in `--ticket-text`, become links when the config file says where tickets live:

```yaml
tickets:
  url: https://acme.atlassian.net/browse/{key} # also {project} and {number}
  projects: [PAY, OPS] # optional: only these keys, so UTF-8 is not a ticket
```

Diagrams that an AI coding agent changed are marked, with a note at the top asking reviewers to check them against the code (see [Agents keep the diagrams current](#agents-keep-the-diagrams-current)); with `--format json`, in each diagram's `agents`.

No API is called and no token is needed. With `--format json`, the keys found are in `tickets`. With `--from-json`, owners and links come from the files and config where the command runs, not from the saved diff: in the Action, the default branch's.

### Strict mode

Mark the code your diagrams describe in the config file:

```yaml
strict:
  - code: services/payments # paths from the repository root; a directory covers all inside
    diagrams: payments/** # from the diagrams directory; leave out for "any diagram"
  - code: ["libs/ledger/**/*.ts", "schema/*.sql"]
```

`archtrail diff --strict` then exits with 1 when a rule's code changed in the range but none of its diagrams did, and says which files (a layout-only change to a diagram counts: someone looked at it). Uncommitted and untracked files count when comparing with the working tree. With `--format json` the result is in `strict`, and `--from-json` exits with 1 again, so the job that comments shows it. In the Action, set `strict: true`; a pull request labelled `no-architecture-change` is let through.

### Images

`--images <dir>` renders each changed diagram as it was, `<id>.before.svg`, and as it is, `<id>.after.svg`, marked in one colour (`theme.color` in the config file, Redline by default):

- everything that did not change fades towards the paper;
- added elements get a solid frame tagged `NEW`, changed ones a dashed frame tagged `CHANGED`, both on the after image;
- removed elements get a hatched frame tagged `REMOVED` on the before image;
- relations that were added, removed or changed are redrawn in colour, dashed when changed.

A new diagram only has an after image, a deleted one only a before image, both unmarked. Rendering uses the same choice as `build` (`--plantuml-jar`, `--plantuml-server`, `--kroki`, the config file, the render cache); Mermaid needs a jar (a headless browser renders it) or Kroki. With `--format json`, each diagram lists its `images`. Something the renderer draws in a way archtrail cannot find is left unmarked, with a warning: arrows in PlantUML before 1.2023, which does not tag them in its SVG, for example.

### In GitHub Actions

With `--format github`, issues become [workflow annotations](https://docs.github.com/actions/reference/workflows-and-actions/workflow-commands#setting-an-error-message): they are listed on the workflow run and, when the diagram is part of the pull request, shown inline in its "Files changed" tab. Paths are made relative to `GITHUB_WORKSPACE`, the repository root.

`build`, `validate` and `diff` also add a section to the [job summary](https://docs.github.com/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary) whenever `GITHUB_STEP_SUMMARY` is set, whatever the format: pages built, diagrams per format, versions, render errors and metadata warnings for `build`; the result and a table of issues for `validate`; the Markdown diff for `diff`. A summary that cannot be written is a warning, never a failure.

```yaml
- run: archtrail validate --format github
- run: archtrail build
```

The workflow written by `archtrail init` already does this.

With `--no-mermaid`, Mermaid diagrams are not rendered, only checked for a known diagram type.

## `archtrail report [<from>..<to>] [dir]`

An audit trail of the architecture, as evidence for ISO 27001, SOC 2, DORA or NIS2 audits: for each diagram, every change to its model with its commit, author and date, the pull request it came in, who approved it, the tickets it names, its owners and the decisions linked to it.

| Range        | Covers                                      |
| ------------ | ------------------------------------------- |
| _(none)_     | the whole history of `HEAD`                 |
| `v1.0..v2.0` | what `v2.0` changed since `v1.0`: a release |
| `v1.0..`     | since `v1.0`, up to `HEAD`                  |

```markdown
## Checkout sequence

`payments/checkout.md` · owners: @acme/payments

Decisions: Screen every order for fraud (Accepted)

| Date       | Change                  | Commit                           | Author | Pull request             | Approved by | Tickets |
| ---------- | ----------------------- | -------------------------------- | ------ | ------------------------ | ----------- | ------- |
| 2026-11-30 | +1 element, +1 relation | `4f2a9c1` Merge pull request #42 | Ada    | [#42](…) Fraud screening | bob, carol  | PAY-12  |
```

Only the commits of the branch itself count (`git log --first-parent`), so a merged pull request is one change. The full history is needed: in GitHub Actions, check out with `fetch-depth: 0`.

With `GITHUB_TOKEN` and `GITHUB_REPOSITORY` set, as in GitHub Actions, pull requests and approvals come from the GitHub API (the token needs `pull-requests: read`); an approver is someone whose last review approved. Without them, pull request numbers are read from merge commit messages (`Merge pull request #12 …`, `Title (#12)`) and approvals are left out, which the report says. Tickets are listed when the config file sets `tickets.url`, from the commit message, the pull request title and, for a merge commit, the commits it brought.

| Option                | Description                                       |
| --------------------- | ------------------------------------------------- |
| `-f`, `--format`      | `markdown` (default) or `json`                    |
| `-o`, `--out <file>`  | Write the report to a file                        |
| `--repo <owner/name>` | GitHub repository, instead of `GITHUB_REPOSITORY` |
| `--no-github`         | Do not call the GitHub API                        |
| `--decisions <dir>`   | Architecture Decision Records, as for `build`     |

The [archtrail Action](https://github.com/archtrail/action) attaches the report to every GitHub Release, covering the changes since the previous release.

## `archtrail notify <event>`

Sends one webhook event as a JSON `POST`, so any automation tool (n8n, Zapier, Power Automate, an internal script) can react to architecture changes without polling GitHub.

| Event                  | When                                     | Payload                                        |
| ---------------------- | ---------------------------------------- | ---------------------------------------------- |
| `architecture.changed` | a pull request changes the model         | the diff, changed diagrams, everyone concerned |
| `architecture.merged`  | that pull request is merged              | the same                                       |
| `report.published`     | an audit report is attached to a release | the report, the release                        |

```sh
archtrail notify architecture.changed --from-json diff.json --pull-request 42 --url https://hooks.example.com/arch
```

`owners` lists everyone the change concerns: the owners of the changed diagrams, and of the other diagrams that show a changed element. The URL is `--url` or `ARCHTRAIL_WEBHOOK_URL`. When `ARCHTRAIL_WEBHOOK_SECRET` is set (environment only, never a flag, so it stays out of process lists and logs), the body is signed: check `X-Archtrail-Signature-256: sha256=<HMAC-SHA256 of the raw body, hex>` before trusting it. `X-Archtrail-Event` names the event, `X-Archtrail-Delivery` repeats its `id`, to drop duplicates. Server errors are retried twice; `--dry-run` prints the payload instead.

The payload's [JSON Schema](schema/webhook-event.schema.json) ships as `@archtrail/cli/webhook.schema.json`. The [archtrail Action](https://github.com/archtrail/action) sends these events from its privileged jobs only, so a pull request from a fork never sees the secret.

## `archtrail hub build`

Builds the hub: one static site for the architecture of many repositories. List them in `archtrail.hub.yml`, in a repository of its own:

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

A repository is read in one of two ways:

- **`owner/name`**: the hub clones it (latest commit only) over HTTPS from `GITHUB_SERVER_URL` (default `https://github.com`), with the token in `ARCHTRAIL_HUB_TOKEN`, else `GITHUB_TOKEN`. It reads the repository's own `archtrail.config.yml` for `source`, `ignore`, `title` and `decisions`, and builds its manifest. Nothing is rendered: diagrams link to the repository's site when `site` is given, else to their files at the indexed commit. This works for private repositories, without GitHub Pages.
- **`url`**: the hub downloads a published `architecture.json`, such as the one `archtrail build` writes next to a site on GitHub Pages. Diagrams link to that site.

Each repository is one system: the one it declares (see [System](#system)), else one named after the repository. Two systems depend on each other when a diagram in either repository draws an arrow between an element of one and an element named like the other system, or when a system lists the other under `dependsOn`.

The site has:

- **Systems**: the plan, one lane per domain, systems placed left to right along their dependencies; then every system by domain, with a filter. Point at a system to see its arrows.
- **A page per system**: who uses it and what it uses, drawn as a detail, then every dependency with its evidence (which diagram, at which line, with which label), its diagrams, decisions and the elements it shares with other systems.
- **Owners**: systems by the owners of the systems and of their diagrams.
- **Search**: every system, element, diagram and decision.
- **`hub.json`**, the index (systems, dependencies with evidence, elements across repositories), and `m/<system>.json`, each repository's manifest, for tools and agents.

A repository that cannot be read (not found, no access, no diagrams directory) is reported on the site, in the job summary and on stderr, and the hub is built from the others. `--fail-on-error` makes the command exit with 1 afterwards. A repository's config cannot point the hub at files outside the clone.

### A hub repository

`archtrail init --hub`, in an empty repository, writes `archtrail.hub.yml` and a workflow that builds the hub and publishes it to GitHub Pages every night, on demand, and whenever a repository publishes its own site. Give it a token that can read the listed repositories as the secret `ARCHTRAIL_HUB_TOKEN`.

A repository tells the hub it published with a `repository_dispatch` of type `archtrail-published`. The `architecture.yml` workflow from `archtrail init` sends it when the repository variable `ARCHTRAIL_HUB` names the hub (`owner/name`) and the secret `ARCHTRAIL_HUB_DISPATCH_TOKEN` may dispatch to it; [`archtrail/action/pages`](https://github.com/archtrail/action#archtrailactionpages) does the same with its `hub` and `hub-token` inputs.

### Webhooks for the whole organization

With `--previous <hub.json>` (a file or URL of the last build's index) and `--notify`, the hub compares every cloned repository whose commit changed with the commit it indexed last time, and sends [`architecture.merged`](#archtrail-notify-event) to `ARCHTRAIL_WEBHOOK_URL` for each one whose model changed: the same event, diff and owners the Action sends for one repository, so one webhook covers every repository in the hub. Events are signed with `ARCHTRAIL_WEBHOOK_SECRET` when it is set. Repositories read from a manifest URL send none: the hub has no sources to compare. The hub workflow keeps `hub.json` in the Actions cache for the next build.

| Option                   | Default                                     |
| ------------------------ | ------------------------------------------- |
| `-c, --config <file>`    | `archtrail.hub.yml` or `archtrail.hub.yaml` |
| `-o, --out <dir>`        | `_hub`                                      |
| `-t, --title <text>`     | `title` of the hub file                     |
| `--concurrency <n>`      | `4` repositories at a time                  |
| `--fail-on-error`        | off                                         |
| `--previous <file\|url>` | none                                        |
| `--notify`               | off                                         |

## `archtrail mcp [dir]`

Runs a [Model Context Protocol](https://modelcontextprotocol.io) server on stdin and stdout, so AI coding agents (Claude Code, Cursor, Copilot, any MCP client) can ask about the architecture instead of guessing it from code. Add it to the agent, for example in `.mcp.json`:

```json
{ "mcpServers": { "archtrail": { "command": "archtrail", "args": ["mcp"] } } }
```

On one repository it reads the diagrams again on every question, so it sees the agent's own edits. With `--hub <dir|url>` it answers for every repository of a [hub](#archtrail-hub-build), from its output directory or the URL it is published at.

| Tool             | Answers                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `search`         | Systems, elements, diagrams and decisions matching every word of a query                                                                                     |
| `list_systems`   | Every system with its owner, domain, and what it depends on and is used by                                                                                   |
| `get_system`     | One system: owners, repository, dependencies both ways with the diagram and line behind each, diagrams, decisions                                            |
| `get_element`    | Where an element is drawn (file and line), what it uses and what uses it, its owners and the decisions that name it: the diagrams to update when it changes  |
| `list_decisions` | Decision records, for a system or naming an element                                                                                                          |
| `check_diagrams` | The checks of `validate` on the diagrams as they are on disk, and for the files given, which other diagrams draw each of their elements. One repository only |

Every tool only reads. Paths are relative to the repository root, so the agent can open them directly. Nothing is rendered, so the server needs neither Java nor a browser.

## Exit codes

| Code | Meaning                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------- |
| `0`  | Site built                                                                                                          |
| `1`  | `build`: some diagrams failed to render. `validate`: errors found (or warnings, with `--strict`). Any other failure |
| `2`  | Wrong usage: unknown command or option                                                                              |

License: Apache-2.0
