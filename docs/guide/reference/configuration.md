---
title: Configuration
description: Every key of archtrail.config.yml
order: 31
---

Put the settings you would otherwise repeat on every call in `archtrail.config.yml` (or `.yaml`, or `.json`) in the directory you run archtrail from. Every key is optional:

```yaml
source: docs/architecture # diagrams directory
out: _site # output directory
title: Payments Architecture
theme:
  color: "#d23a26" # accent colour, hex (Redline, the default)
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
#   - https://raw.githubusercontent.com/my-org/plantuml-themes/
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
connectors: # whom notify --to slack or teams mentions, by CODEOWNERS owner
  slack:
    owners:
      "@acme/payments": S0PAYMENTS
```

## Keys

| Key                       | Default                 | Description                                                                                                                               |
| ------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `source`                  | `docs/architecture`     | Diagrams directory                                                                                                                        |
| `out`                     | `_site`                 | Output directory of `build` and `serve`                                                                                                   |
| `title`                   | `Architecture Diagrams` | Site title                                                                                                                                |
| `theme.color`             | `#d23a26`               | Accent colour: the current version, the selection, links, the marks on diff images                                                        |
| `ignore`                  | none                    | Glob patterns of files and folders to skip, see [writing diagrams](../guides/writing-diagrams.md)                                         |
| `history`                 | `true`                  | Read each diagram's version history from git                                                                                              |
| `plantuml.jar`            | none                    | Render PlantUML with this jar, see [rendering](../guides/rendering.md)                                                                    |
| `plantuml.server`         | none                    | Render PlantUML with your own PlantUML server                                                                                             |
| `kroki.server`            | none                    | Render with your own Kroki server                                                                                                         |
| `allowPublicServer`       | `false`                 | Allow `kroki.io` and `plantuml.com`                                                                                                       |
| `allowIncludes`           | none                    | URL or path prefixes PlantUML may `!include`, see [includes](../guides/rendering.md#includes)                                             |
| `cache`                   | `.archtrail-cache`      | Render cache directory, or `false`                                                                                                        |
| `metadata.required`       | none                    | Fields every diagram must have, see [ownership](../guides/ownership.md#required-fields)                                                   |
| `decisions`               | found automatically     | Decisions directory, or `false`, see [decisions](../guides/decisions.md)                                                                  |
| `pages`                   | none                    | Pages directory, see [Docs pages](../guides/docs-pages.md)                                                                                |
| `home`                    | `diagrams`              | `docs` opens the site on the Docs home page                                                                                               |
| `tickets.url`             | none                    | Link for issue keys, with `{key}`, `{project}`, `{number}`                                                                                |
| `tickets.projects`        | all                     | Only these issue key prefixes                                                                                                             |
| `strict`                  | none                    | Code that must not change without its diagrams, see [strict mode](../guides/review.md#strict-mode)                                        |
| `agents`                  | the known agents        | More AI coding agents to recognize in commits                                                                                             |
| `connectors.slack.owners` | none                    | CODEOWNERS owner → Slack member (`U…`) or user group (`S…`) to mention, see [webhooks](../guides/webhooks.md#slack-teams-jira-and-linear) |
| `connectors.teams.owners` | none                    | CODEOWNERS owner → e-mail or Entra ID to mention in Teams                                                                                 |

## Rules

- Paths in the file are relative to the file itself, so the result does not depend on where you run the command from.
- Command-line options win over environment variables (`PLANTUML_JAR`, `PLANTUML_SERVER`, `KROKI_URL`), which win over the config file. A CI job can override one setting without editing the file.
- Unknown keys are errors, so a typo never goes unnoticed.
- `--config <file>` reads another file. Without it, archtrail looks for one config file in the current directory and stops if it finds more than one.

The config file is YAML or JSON on purpose: any project can use it, whatever its language.

## Other files

| File                | Where                                | What                                                                                                       |
| ------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `architecture.yml`  | any folder of the diagrams directory | Owner, domain, tags, element names, the system: see [ownership](../guides/ownership.md)                    |
| `catalog-info.yaml` | repository root                      | Backstage entity, read for the system and default owner: see [Backstage](../guides/ownership.md#backstage) |
| `CODEOWNERS`        | `.github/`, the root or `docs/`      | Owners of diagrams without an `owner`                                                                      |
| `.adr-dir`          | repository root                      | The decisions directory of adr-tools                                                                       |
| `archtrail.hub.yml` | a hub repository                     | The repositories of a [hub](../guides/hub.md)                                                              |

## Environment variables

| Variable                       | Used by                      | What                                                                                    |
| ------------------------------ | ---------------------------- | --------------------------------------------------------------------------------------- |
| `PLANTUML_JAR`                 | build, serve, validate, diff | PlantUML jar                                                                            |
| `PLANTUML_SERVER`              | build, serve, validate, diff | PlantUML server                                                                         |
| `KROKI_URL`                    | build, serve, validate, diff | Kroki server                                                                            |
| `ARCHTRAIL_BROWSER`            | validate, diff               | Browser that renders Mermaid at build time                                              |
| `ARCHTRAIL_BROWSER_NO_SANDBOX` | validate, diff               | `1` runs that browser without its sandbox, as containers need (set in the Docker image) |
| `ARCHTRAIL_D2`                 | build, serve, validate, diff | The `d2` executable (default: `d2` on the PATH)                                         |
| `ARCHTRAIL_WEBHOOK_URL`        | notify, hub build            | Where to send webhook events                                                            |
| `ARCHTRAIL_WEBHOOK_SECRET`     | notify, hub build            | Signs webhook events                                                                    |
| `ARCHTRAIL_SLACK_WEBHOOK_URL`  | notify --to slack            | Slack incoming webhook                                                                  |
| `ARCHTRAIL_TEAMS_WEBHOOK_URL`  | notify --to teams            | Teams Workflows webhook                                                                 |
| `ARCHTRAIL_JIRA_URL`           | notify --to jira             | Jira site, when not the one of `tickets.url`                                            |
| `ARCHTRAIL_JIRA_EMAIL`         | notify --to jira             | Account of the API token, for Jira Cloud                                                |
| `ARCHTRAIL_JIRA_TOKEN`         | notify --to jira             | Jira Cloud API token, or Data Center personal access token                              |
| `ARCHTRAIL_LINEAR_TOKEN`       | notify --to linear           | Linear API key                                                                          |
| `ARCHTRAIL_LINEAR_API_URL`     | notify --to linear           | Linear GraphQL endpoint (default: `https://api.linear.app/graphql`)                     |
| `ARCHTRAIL_HUB_TOKEN`          | hub build                    | Token that can read the hub's repositories                                              |
| `ARCHTRAIL_GITLAB_TOKEN`       | gitlab comment               | Project access token with the `api` scope, see [GitLab](../guides/gitlab.md)            |
| `ARCHTRAIL_BITBUCKET_TOKEN`    | bitbucket comment            | Repository access token, or API token, see [Bitbucket](../guides/bitbucket.md)          |
| `ARCHTRAIL_BITBUCKET_USER`     | bitbucket comment            | The account's email, with an API token                                                  |
| `ARCHTRAIL_BITBUCKET_API_URL`  | bitbucket comment            | Bitbucket API (default: `https://api.bitbucket.org/2.0`)                                |
| `GITHUB_TOKEN`                 | report, hub build            | Pull requests and approvals; clone when no hub token                                    |
| `GITHUB_REPOSITORY`            | report                       | The repository, as `owner/name`                                                         |
| `GITHUB_SERVER_URL`            | hub build                    | GitHub server to clone from                                                             |
| `GITHUB_STEP_SUMMARY`          | build, validate, diff        | Job summary in GitHub Actions                                                           |

The workflows `archtrail init` writes read two more settings from the repository: the variable `ARCHTRAIL_HUB` (the hub repository, `owner/name`) and the secret `ARCHTRAIL_HUB_DISPATCH_TOKEN`, which tell a [hub](../guides/hub.md#updating-when-a-repository-publishes) that the site was published.
