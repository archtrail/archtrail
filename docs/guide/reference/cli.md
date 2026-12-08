---

title: CLI
description: Every command and option of archtrail
order: 30
---

```sh
archtrail init                        # example diagram, config file, GitHub workflows
archtrail validate                    # check the diagrams
archtrail serve                       # preview on http://127.0.0.1:4000, live reload
archtrail build                       # docs/architecture → _site
archtrail diff origin/main...HEAD     # what this branch changed in the architecture
archtrail report v1.0..v2.0           # audit trail: changes, pull requests, approvals
archtrail notify architecture.changed --from-json diff.json   # webhook event
archtrail hub build                   # one site for many repositories
archtrail mcp                         # MCP server for AI coding agents
```

Every command takes `-h`, `--help`. `archtrail --version` prints the version.

Settings come from, in order: options on the command line, environment variables (`PLANTUML_JAR`, `PLANTUML_SERVER`, `KROKI_URL`), the [config file](configuration.md). A CI job can override one setting without editing the file.

## archtrail init

```text
archtrail init [options]
```

Sets up archtrail in the current directory. Existing files are left alone unless you pass `--force`.

| File                                                        | What it is                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `docs/architecture/overview.md`                             | An example Mermaid diagram in Markdown, to replace with your own                                  |
| `archtrail.config.yml`                                      | Source directory, output directory and title, with the other settings commented out               |
| `.github/workflows/architecture.yml`                        | Validates diagrams on pull requests; builds and publishes to GitHub Pages on pushes to `main`     |
| `.github/workflows/architecture-{diff,comment,cleanup}.yml` | The [pull request comment](../guides/review.md); split in three so a fork never gets write access |
| `.github/workflows/architecture-report.yml`                 | Attaches the [audit report](../guides/audit-report.md) to every GitHub Release                    |

It also adds `_site/` and `.archtrail-cache/` to `.gitignore`.

| Option           | Description                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| `--source <dir>` | Diagrams directory (default `docs/architecture`)                                                  |
| `-t`, `--title`  | Site title (default: the directory name followed by "Architecture")                               |
| `--no-workflow`  | Do not create any GitHub Actions workflow                                                         |
| `--no-review`    | Only `architecture.yml`: no pull request comment, no release report                               |
| `--agents`       | Add rules for AI coding agents and the MCP server, see [AI coding agents](../guides/ai-agents.md) |
| `--hub`          | Set up a hub repository instead, see [hub](../guides/hub.md)                                      |
| `-f`, `--force`  | Overwrite files that already exist                                                                |

## archtrail build

```text
archtrail build [dir] [options]
```

Finds every diagram under `dir` (default `docs/architecture`, or `source` in the config file) and writes the site.

| Option                     | Default                               | Description                                                                   |
| -------------------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| `-o`, `--out <dir>`        | `_site`                               | Output directory                                                              |
| `-t`, `--title <text>`     | `Architecture Diagrams`               | Site title                                                                    |
| `--no-history`             |                                       | Skip the per-diagram version history read from git                            |
| `--plantuml-jar <path>`    | `$PLANTUML_JAR`                       | Render PlantUML with a local `plantuml.jar`                                   |
| `--plantuml-server <url>`  | `$PLANTUML_SERVER`                    | Render PlantUML with your own PlantUML server                                 |
| `--kroki <url>`            | `$KROKI_URL`                          | Render PlantUML with your own Kroki server                                    |
| `--allow-public-server`    |                                       | Allow `kroki.io` or `plantuml.com`, see [rendering](../guides/rendering.md)   |
| `--allow-include <prefix>` |                                       | Let PlantUML include URLs or absolute paths with this prefix; repeat for more |
| `--cache-dir <dir>`        | `.archtrail-cache`                    | Where rendered diagrams are kept between builds                               |
| `--no-cache`               |                                       | Render everything, without the cache                                          |
| `--decisions <dir>`        | found automatically                   | Architecture Decision Records, see [decisions](../guides/decisions.md)        |
| `--pages <dir>`            | none                                  | Markdown pages for the Docs tab, see [Docs pages](../guides/docs-pages.md)    |
| `-c`, `--config <file>`    | see [configuration](configuration.md) | Config file to use                                                            |

Without a renderer, PlantUML pages show their source and an error, and `build` exits with 1. Mermaid always renders in the browser.

## archtrail serve

```text
archtrail serve [dir] [options]
```

Builds the site, serves it on <http://127.0.0.1:4000> and rebuilds it whenever a diagram changes. Open pages reload by themselves, so you can keep the browser next to your editor while you draw.

| Option              | Default     | Description                                              |
| ------------------- | ----------- | -------------------------------------------------------- |
| `-p`, `--port <n>`  | `4000`      | Port; `0` picks a free one                               |
| `--host <name>`     | `127.0.0.1` | Interface to listen on. The default is this machine only |
| `--no-watch`        |             | Build and serve once                                     |
| `-o`, `--out <dir>` | `_site`     | Output directory                                         |
| `--no-history`      |             | Skip the version history, for faster rebuilds            |

It takes the same renderer, cache, `--decisions`, `--pages` and `--config` options as `build`. Each distinct PlantUML diagram is rendered once per session, so a rebuild only renders what changed. A build that fails, for example on a half-saved file, is reported and the last good site keeps being served. Changes to the config file need a restart.

## archtrail validate

```text
archtrail validate [dir] [options]
```

Checks diagrams without building a site. Run it in CI or a [pre-commit hook](../guides/ci.md#before-a-commit). The checks are listed in [validation rules](validation-rules.md).

```console
$ archtrail validate
payments/flow.mmd:1: warning [mermaid-type] Unknown Mermaid diagram type "flowchat". The first line should name the type, such as flowchart or sequenceDiagram.
payments/refund.puml:1: error [plantuml-markers] @startuml has no @enduml.
✗ 1 error, 1 warning in 6 diagrams
```

| Option                | Description                                                                            |
| --------------------- | -------------------------------------------------------------------------------------- |
| `--strict`            | Fail on warnings too                                                                   |
| `--no-mermaid`        | Do not render Mermaid to check its syntax                                              |
| `-f`, `--format text` | One line per issue (`file:line: severity [rule] message`), then a summary. Default     |
| `--format json`       | Print `{ valid, diagrams, rendered, errors, warnings, notes, issues }`. Also: `--json` |
| `--format github`     | GitHub Actions annotations: each issue shows up on the pull request, at the diagram    |

It takes the same renderer, cache, `--decisions`, `--pages` and `--config` options as `build`, and shares the render cache with it: diagrams that rendered once are not rendered again. With a renderer, diagrams are rendered too, which finds syntax errors.

## archtrail diff

```text
archtrail diff <base>[..<head>] [dir] [options]
```

Compares two versions of the diagrams: which diagrams were added, removed or modified, and in each, which elements and relations were added, removed or changed. See [reviewing architecture changes](../guides/review.md).

| Range                | Compares                                                            |
| -------------------- | ------------------------------------------------------------------- |
| `main`               | `main` with the working tree, uncommitted changes included          |
| `v1.0..v2.0`         | two branches, tags or commits                                       |
| `origin/main...HEAD` | where `HEAD` branched off `origin/main` with `HEAD`: a pull request |

| Option                  | Description                                                                      |
| ----------------------- | -------------------------------------------------------------------------------- |
| `-f`, `--format text`   | One line per change, then a summary. Default                                     |
| `--format json`         | The whole diff: `{ base, head, diagrams, elements, relations }`. Also: `--json`  |
| `--format markdown`     | For a pull request comment                                                       |
| `--images <dir>`        | Also write marked before and after images; takes the renderer options of `build` |
| `--images-url <url>`    | With `--format markdown`: show the images, published at `<url>`                  |
| `--from-json <file>`    | Print a diff saved with `--format json` again, without git                       |
| `--ticket-text <text>`  | More text to find issue keys in, e.g. the pull request title                     |
| `--strict`              | Fail when code marked in `strict` changed without its diagrams                   |
| `-c`, `--config <file>` | Config file; `source` and `ignore` apply to both versions                        |

`--from-json` reads a diff saved with `--format json` and prints it in any format, without git or the diagrams: the Action computes the diff in a job without write access, then writes the comment from the saved file in another. The file is checked field by field, so a tampered one is refused instead of printed.

Reading revisions needs the commits locally; in CI, check out with `fetch-depth: 0`. In GitHub Actions, the Markdown is also added to the job summary.

## archtrail report

```text
archtrail report [<from>..<to>] [dir] [options]
```

An audit trail of the architecture. See [audit report](../guides/audit-report.md).

| Option                  | Description                                       |
| ----------------------- | ------------------------------------------------- |
| `-f`, `--format`        | `markdown` (default) or `json`. Also: `--json`    |
| `-o`, `--out <file>`    | Write the report to a file                        |
| `--repo <owner/name>`   | GitHub repository, instead of `GITHUB_REPOSITORY` |
| `--no-github`           | Do not call the GitHub API                        |
| `--decisions <dir>`     | Architecture Decision Records, as for `build`     |
| `-c`, `--config <file>` | Config file                                       |

## archtrail notify

```text
archtrail notify <event> [options]
```

Sends one webhook event as a JSON `POST`. See [webhooks](../guides/webhooks.md) and [webhook events](webhook-events.md).

| Option                        | Description                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `--url <url>`                 | Where to send the event (default `$ARCHTRAIL_WEBHOOK_URL`)                                                                   |
| `--to <list>`                 | `webhook` (default), `slack`, `teams`, `jira`, `linear`; see [connectors](../guides/webhooks.md#slack-teams-jira-and-linear) |
| `--from-json <file>`          | The diff, saved with `archtrail diff --format json`                                                                          |
| `--report <file>`             | The report, saved with `archtrail report --format json`                                                                      |
| `--pull-request <number>`     | The pull request the diff belongs to                                                                                         |
| `--pull-request-title <text>` | Its title                                                                                                                    |
| `--pull-request-url <url>`    | Its URL                                                                                                                      |
| `--release-tag <tag>`         | The release the report belongs to                                                                                            |
| `--release-url <url>`         | Its URL                                                                                                                      |
| `--dry-run`                   | Print the payload instead of sending it                                                                                      |
| `-c`, `--config <file>`       | Config file, for owners as with `diff`                                                                                       |

The body is signed when `ARCHTRAIL_WEBHOOK_SECRET` is set, from the environment only.

## archtrail gitlab comment

```text
archtrail gitlab comment [dir] [options]
```

Writes or updates archtrail's note on a GitLab merge request: the diff with the target branch, with before and after images uploaded to the project. Runs in a merge request pipeline, from GitLab's predefined variables, with `ARCHTRAIL_GITLAB_TOKEN`. See [GitLab](../guides/gitlab.md).

| Option                  | Description                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `--no-images`           | Comment without images                                                                        |
| `--strict`              | Apply the strict rules of the config file; exit with 1 when code changed without its diagrams |
| `--to <list>`           | When the model changed, also send `architecture.changed` to these connectors                  |
| `-c`, `--config <file>` | Config file                                                                                   |

It also takes the rendering options of `build`.

## archtrail bitbucket comment

```text
archtrail bitbucket comment [dir] [options]
```

Writes or updates archtrail's comment on a Bitbucket Cloud pull request: the diff with the merge base of the destination branch (`origin/<branch>`, fetched first). Runs in a pull request pipeline, from Bitbucket's variables, with `ARCHTRAIL_BITBUCKET_TOKEN` (and `ARCHTRAIL_BITBUCKET_USER` for an API token). See [Bitbucket](../guides/bitbucket.md).

| Option                  | Description                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `--base <ref>`          | Compare with the merge base of this ref instead of `origin/<destination branch>`              |
| `--images <dir>`        | Write before and after SVGs of each changed diagram                                           |
| `--images-url <url>`    | Where those images are published, to show them in the comment                                 |
| `--strict`              | Apply the strict rules of the config file; exit with 1 when code changed without its diagrams |
| `--to <list>`           | When the model changed, also send `architecture.changed` to these connectors                  |
| `-c`, `--config <file>` | Config file                                                                                   |

It also takes the rendering options of `build`.

## archtrail hub build

```text
archtrail hub build [options]
```

Builds the hub from `archtrail.hub.yml`. See [hub](../guides/hub.md).

| Option                   | Default                                     | Description                                                        |
| ------------------------ | ------------------------------------------- | ------------------------------------------------------------------ |
| `-c`, `--config <file>`  | `archtrail.hub.yml` or `archtrail.hub.yaml` | Hub file                                                           |
| `-o`, `--out <dir>`      | `_hub`                                      | Output directory                                                   |
| `-t`, `--title <text>`   | `title` of the hub file                     | Hub title                                                          |
| `--concurrency <n>`      | `4`                                         | Repositories read at the same time                                 |
| `--fail-on-error`        | off                                         | Exit with 1 when a repository could not be read                    |
| `--previous <file\|url>` | none                                        | `hub.json` of the previous build, to compare repositories with     |
| `--notify`               | off                                         | Send `architecture.merged` for each repository whose model changed |

Repositories are cloned with the token in `ARCHTRAIL_HUB_TOKEN`, else `GITHUB_TOKEN`, from `GITHUB_SERVER_URL` (default `https://github.com`).

## archtrail mcp

```text
archtrail mcp [dir] [options]
```

Runs a Model Context Protocol server on stdin and stdout. See [AI coding agents](../guides/ai-agents.md).

| Option                  | Description                                                           |
| ----------------------- | --------------------------------------------------------------------- |
| `--hub <dir\|url>`      | Answer for every repository of a hub: its output directory or its URL |
| `-c`, `--config <file>` | Config file                                                           |

## Exit codes

| Code | Meaning                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Success                                                                                                                                                                 |
| `1`  | `build`: some diagrams failed to render. `validate`: errors found (or warnings, with `--strict`). `diff --strict`: code changed without its diagrams. Any other failure |
| `2`  | Wrong usage: unknown command or option                                                                                                                                  |
