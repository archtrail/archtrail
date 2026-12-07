---

title: Reviewing architecture changes
description: archtrail diff, the pull request comment, owners, tickets, strict mode and images
order: 16
---

When code changes, the architecture it implements may change too. archtrail shows that change where it is reviewed: in the pull request.

## archtrail diff

```console
$ archtrail diff origin/main...HEAD
+ Billing  billing/flow.mmd: 4 elements, 3 relations
~ Checkout sequence  payments/checkout.md
    + Fraud Service
    + Order Service → Fraud Service: "Screen order"
    ~ Order Service → Payment Service: label "Pay" → "Authorize payment"
~ Production Deployment  platform/deployment.mmd: no model changes

3 diagrams changed (1 added, 0 removed, 2 modified); across the project, elements: 5 new, 0 gone, relations: 4 new, 0 gone.
```

Not a text diff of the sources: the elements and relations each diagram gained, lost or changed. "No model changes" means the diagram's layout, styling or comments changed, not what it says.

| Range                | Compares                                                            |
| -------------------- | ------------------------------------------------------------------- |
| `main`               | `main` with the working tree, uncommitted changes included          |
| `v1.0..v2.0`         | two branches, tags or commits                                       |
| `origin/main...HEAD` | where `HEAD` branched off `origin/main` with `HEAD`: a pull request |

Element names are matched with the synonyms of the newer version, and diagrams by path: a renamed file is one diagram removed and one added. `--format markdown` writes the diff for a pull request comment, `--format json` for scripts. All options: [`archtrail diff`](../reference/cli.md#archtrail-diff).

## The pull request comment

On GitHub, the [archtrail Action](https://github.com/archtrail/action) posts the diff as **one comment** on every pull request that changes a diagram, updated in place on every push:

- what changed, per diagram;
- before and after images of each changed diagram;
- the owners of each changed diagram, and the other diagrams that show a changed element, with their owners: who else should look;
- links to the tickets the pull request names;
- which diagrams an AI coding agent changed.

`archtrail init` writes its three workflows: `architecture-diff.yml`, `architecture-comment.yml` and `architecture-cleanup.yml`. They are split so that a pull request from a fork never runs with write access: the diff runs read-only, the comment runs on `workflow_run` without any code from the pull request and checks the saved diff field by field (`archtrail diff --from-json`). See [decision 6](../../decisions/0006-split-the-pull-request-comment-in-three-workflows.md) and the [flow](../../architecture/flows/review.md). The Action's [README](https://github.com/archtrail/action#readme) lists its inputs.

## Images

`--images <dir>` renders each changed diagram as it was, `<id>.before.svg`, and as it is, `<id>.after.svg`, marked like a revised drawing in one colour (`theme.color` in the config file, Redline by default):

- everything that did not change fades towards the paper;
- added elements get a solid frame tagged `NEW`, changed ones a dashed frame tagged `CHANGED`, both on the after image;
- removed elements get a hatched frame tagged `REMOVED` on the before image;
- relations that were added, removed or changed are redrawn in colour, dashed when changed.

![A diagram before and after a pull request: on the after image everything is faded except two new elements, framed in red and tagged NEW.](../images/visual-diff.png)

A new diagram only has an after image, a deleted one only a before image, both unmarked. Rendering uses the same [renderer](rendering.md) as `build`; Mermaid needs a jar (a headless browser renders it) or Kroki. Something the renderer draws in a way archtrail cannot find is left unmarked, with a warning: arrows in PlantUML before 1.2023, which does not tag them in its SVG, for example.

## Owners and tickets

The Markdown names, under each changed diagram, its **owners**: its `owner` [metadata](ownership.md), or else what `CODEOWNERS` (`.github/`, the root or `docs/`) says about its file. GitHub users and teams (`@acme/payments`) stay mentions; anything a diagram itself contains cannot mention anyone.

Issue keys (`PAY-123`) in the messages of the commits the range adds, and in `--ticket-text` (the Action passes the pull request title), become links when the config file says where tickets live:

```yaml
tickets:
  url: https://acme.atlassian.net/browse/{key} # also {project} and {number}
  projects: [PAY, OPS] # optional: only these keys, so UTF-8 is not a ticket
```

No API is called and no token is needed. With `--from-json`, owners and links come from the files and config where the command runs, not from the saved diff: in the Action, the default branch's, so a pull request cannot choose whom the comment mentions.

## Changes by AI coding agents

Diagrams that an AI coding agent changed are marked, with a note at the top asking reviewers to check them against the code. A diagram counts as changed by an agent when a commit by the agent, or with it in a `Co-authored-by:` trailer, changed its file. Claude, GitHub Copilot, Cursor, Codex, Devin, Jules, Gemini, Amazon Q and Aider are recognized; add others in the config file, as text in their `Name <email>`:

```yaml
agents: [archbot@acme.internal]
```

See [AI coding agents](ai-agents.md).

## Strict mode

Mark the code your diagrams describe in the config file:

```yaml
strict:
  - code: services/payments # paths from the repository root; a directory covers all inside
    diagrams: payments/** # from the diagrams directory; leave out for "any diagram"
  - code: ["libs/ledger/**/*.ts", "schema/*.sql"]
```

`archtrail diff --strict` then exits with 1 when a rule's code changed in the range but none of its diagrams did, and says which files. A layout-only change to a diagram counts: someone looked at it. Uncommitted and untracked files count when comparing with the working tree.

With `--format json` the result is in `strict`, and `--from-json` exits with 1 again, so the job that comments shows it. In the Action, set `strict: true`; a pull request labelled `no-architecture-change` is let through.
