---

title: Audit report
description: Every change to the architecture with its pull request, approvals and tickets
order: 17
---

`archtrail report` writes an audit trail of the architecture, as evidence for ISO 27001, SOC 2, DORA or NIS2 audits. For each diagram: every change to its model with its commit, author and date, the pull request it came in, who approved it, the tickets it names, its owners and the decisions linked to it.

```console
$ archtrail report v1.0..v2.0 -o report.md
```

```markdown
## Checkout sequence

`payments/checkout.md` · owners: @acme/payments

Decisions: Screen every order for fraud (Accepted)

| Date       | Change                  | Commit                           | Author | Pull request             | Approved by | Tickets |
| ---------- | ----------------------- | -------------------------------- | ------ | ------------------------ | ----------- | ------- |
| 2026-11-30 | +1 element, +1 relation | `4f2a9c1` Merge pull request #42 | Ada    | [#42](…) Fraud screening | bob, carol  | PAY-12  |
```

## Ranges

| Range        | Covers                                      |
| ------------ | ------------------------------------------- |
| _(none)_     | the whole history of `HEAD`                 |
| `v1.0..v2.0` | what `v2.0` changed since `v1.0`: a release |
| `v1.0..`     | since `v1.0`, up to `HEAD`                  |

Only the commits of the branch itself count (`git log --first-parent`), so a merged pull request is one change. The full history is needed: in CI, check out with `fetch-depth: 0`.

## Pull requests and approvals

With `GITHUB_TOKEN` and `GITHUB_REPOSITORY` set, as in GitHub Actions, pull requests and approvals come from the GitHub API (the token needs `pull-requests: read`). An approver is someone whose last review approved.

Without them, or with `--no-github`, pull request numbers are read from merge commit messages (`Merge pull request #12 …`, `Title (#12)`) and approvals are left out, which the report says.

Tickets are listed when the config file sets [`tickets.url`](review.md#owners-and-tickets), from the commit message, the pull request title and, for a merge commit, the commits it brought.

## On every release

The `architecture-report.yml` workflow from `archtrail init` runs [`archtrail/action/report`](https://github.com/archtrail/action#readme) when a release is published: it attaches the report, as Markdown and JSON, to the GitHub Release, covering the changes since the previous release. It can also send a [`report.published`](webhooks.md) event. The [flow](../../architecture/flows/review.md#release-report) is drawn in archtrail's own diagrams.

All options: [`archtrail report`](../reference/cli.md#archtrail-report).
