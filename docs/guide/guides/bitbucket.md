---

title: Bitbucket
description: Pull request comments with the architecture changes, in Bitbucket Pipelines
order: 16
---

On Bitbucket Cloud, archtrail writes one comment on every pull request that changes the architecture: what changed in each diagram, element by element, with the owners of each changed diagram and links to the tickets the branch names. The comment is updated on every push, like the [pull request comment](review.md) on GitHub.

Bitbucket has no attachments for pull request comments, so the comment has no images unless you publish them somewhere yourself (see [images](#images)).

## Setup

1. Create a repository access token (Repository settings → Access tokens) with the `pullrequest:write` scope, and add it as the repository variable `ARCHTRAIL_BITBUCKET_TOKEN`, secured. The comment is posted by the token's bot user.

   With an Atlassian API token instead, add it as `ARCHTRAIL_BITBUCKET_TOKEN` and its account's email as `ARCHTRAIL_BITBUCKET_USER`.

2. Add a pull request pipeline to `bitbucket-pipelines.yml`, in the archtrail Docker image, pinned to a release:

   ```yaml
   pipelines:
     pull-requests:
       '**':
         - parallel:
             - step:
                 name: Architecture changes
                 image:
                   name: ghcr.io/archtrail/archtrail:0
                 clone:
                   depth: full # the pull request's base commit is needed
                 script:
                   - git fetch origin "+refs/heads/$BITBUCKET_PR_DESTINATION_BRANCH:refs/remotes/origin/$BITBUCKET_PR_DESTINATION_BRANCH"
                   - archtrail bitbucket comment || echo "The comment could not be written"
             - step:
                 name: Validate diagrams
                 image:
                   name: ghcr.io/archtrail/archtrail:0
                 script:
                   - archtrail validate --strict
   ```

The first step compares the commit built with the merge base of the destination branch and writes the comment; a comment that cannot be written does not fail the pull request. The second blocks it when a diagram cannot be read.

## Options

`archtrail bitbucket comment` takes `--strict` (fail when code changed without its diagrams, from the [strict rules](review.md#strict-mode)), `--to slack,teams` (also send `architecture.changed` to the [chat connectors](webhooks.md#slack-teams-jira-and-linear) when the model changed; give them their variables as secured repository variables), `--base <ref>` (compare with another branch), and the rendering options of `build`. See the [CLI reference](../reference/cli.md#archtrail-bitbucket-comment).

## Images

`--images <dir>` writes the before and after SVG of each changed diagram, in which everything that did not change is faded. Keep them as pipeline artifacts, or copy them to storage your team can open, and give the base URL with `--images-url`: the comment then shows them.

```yaml
script:
  - archtrail bitbucket comment --images architecture-images
artifacts:
  - architecture-images/**
```

## Security

Pull request pipelines run the code of the pull request, with the repository's variables. archtrail itself runs no code from the repository: PlantUML renders in its sandbox, which reads no environment variables, and the other renderers read only the diagram. Pipelines of pull requests from forks do not get secured variables, so they get no comment. archtrail sends the token only to the Bitbucket API.

Only Bitbucket Cloud is supported; for Bitbucket Data Center, run `archtrail diff --format markdown` and post the output with its REST API.
