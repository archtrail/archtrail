---

## domain: review

# Reviewing a pull request

The [archtrail Action](https://github.com/archtrail/action) splits the review in three
workflows, so a pull request from a fork never runs with write access. See
[decision 6](../../decisions/0006-split-the-pull-request-comment-in-three-workflows.md).

## Pull request comment

```plantuml
@startuml
actor Developer
participant "GitHub" as GitHub
participant "Diff Job" as Diff
participant "archtrail CLI" as CLI
participant "Comment Job" as Comment
database "Previews Branch" as Previews
participant "Webhook Receiver" as Webhook
actor Reviewer

Developer -> GitHub : push to a pull request
GitHub -> Diff : pull_request, read-only
Diff -> CLI : archtrail diff --format json --images
CLI --> Diff : diff.json, before and after images
Diff -> GitHub : upload the archtrail-diff artifact
GitHub -> Comment : workflow_run, write access
Comment -> CLI : archtrail diff --from-json --format markdown
CLI --> Comment : the checked diff, owners, tickets
Comment -> Previews : publish the images
Comment -> GitHub : create or update one comment
Comment -> Webhook : architecture.changed
Reviewer -> GitHub : review the architecture with the code
@enduml
```

## Release report

```mermaid
sequenceDiagram
    actor Maintainer
    participant GitHub
    participant Report as Report Job
    participant CLI as archtrail CLI
    participant API as GitHub API
    actor Auditor

    Maintainer->>GitHub: publish a release
    GitHub->>Report: release, published
    Report->>CLI: archtrail report previous..tag
    CLI->>API: pull requests and approvals
    CLI-->>Report: report.md and report.json
    Report->>GitHub: attach to the release
    Auditor->>GitHub: download the evidence
```
