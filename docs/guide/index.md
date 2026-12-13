---
title: archtrail
description: Architecture changes get reviewed like code
---

archtrail brings architecture into code review. Change a diagram in a pull request and everyone sees what changed in the architecture, who changed it and why, in the same place they review the code.

You keep writing diagrams the way you already do: PlantUML, Mermaid, D2, draw.io or Structurizr DSL, in files next to your code. archtrail finds them, renders them and publishes them as a website your whole team can browse, every diagram on its own page, searchable, with its complete history from git.

**This site is built by archtrail**, from the archtrail repository: these pages are its [Docs pages](guides/docs-pages.md), the Diagrams tab is archtrail's own architecture, and the Decisions tab holds the records of why it is built the way it is. For a site built from a typical service's diagrams, see the [demo](https://archtrail.github.io/archtrail/demo/).

![The archtrail demo site: tabs for diagrams, elements and decisions above a search box with owner, domain and tag filters, and the diagrams grouped into sections, laid out like sheets of an architectural drawing set.](images/site-index.png)

## Start here

- [Getting started](getting-started.md): install archtrail, set up a repository, preview and publish its site. Ten minutes.
- [How archtrail compares](compared.md) to Structurizr, Backstage, Kroki and wikis.

## What it does

**A site from your diagrams.** Every diagram on its own page with pan, zoom and its full revision history from git; a page per element (service, database, person) showing where it appears and what it talks to; decision records linked to the diagrams they explain; search across all of it. Static files only, so it can be hosted anywhere. See [writing diagrams](guides/writing-diagrams.md), [ownership](guides/ownership.md) and [decisions](guides/decisions.md).

**Review of architecture changes.** `archtrail diff` shows what a branch changed: elements and relations added, removed or changed, with before and after images. The [GitHub Action](guides/review.md) posts it as one comment on every pull request, naming the owners of each changed diagram and linking its tickets. On GitLab, a [template](guides/gitlab.md) writes the same as a merge request note, and on Bitbucket a [pipeline step](guides/bitbucket.md) as a comment. [Strict mode](guides/review.md#strict-mode) fails a pull request that changes code without its diagrams, and the [audit report](guides/audit-report.md) attaches the history of every change, with its approvals, to each release.

**One hub for many repositories.** The [hub](guides/hub.md) collects the architecture of every repository into one catalog, with the dependencies between systems drawn from their diagrams.

**Architecture for AI coding agents.** An [MCP server](guides/ai-agents.md) tells Claude Code, Cursor or Copilot which systems exist, who owns them and where each element is drawn, and checks the agent's diagram edits before it commits.

**Events for other tools.** Signed [webhooks](guides/webhooks.md) for n8n, Zapier, Power Automate or your own scripts, and built-in [connectors](guides/webhooks.md#slack-teams-jira-and-linear) for Slack, Teams, Jira and Linear.

**In editors and portals**, not published yet: a [VS Code extension](https://github.com/archtrail/archtrail/tree/main/packages/vscode) with a preview and the diff of your branch, and a [Backstage plugin](https://github.com/archtrail/archtrail/tree/main/packages/backstage) that shows an entity's diagrams. Both are built from the repository for now.

## Reference

- [CLI](reference/cli.md): every command and option
- [Configuration](reference/configuration.md): `archtrail.config.yml`
- [Validation rules](reference/validation-rules.md)
- [Supported syntax](reference/supported-syntax.md): what archtrail reads from PlantUML, Mermaid, draw.io, Structurizr DSL and D2
- [architecture.json](reference/manifest.md) and [webhook events](reference/webhook-events.md)

## Project

archtrail is open source under the Apache-2.0 license. The code, issues and discussions are on [GitHub](https://github.com/archtrail/archtrail); the plan is in the [roadmap](https://github.com/archtrail/archtrail/blob/main/ROADMAP.md).
