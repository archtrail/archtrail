# 6. Split the pull request comment in three workflows

Date: 2026-12-02

## Status

Accepted

## Context

The pull request comment needs write access: it comments and publishes images. The diff it shows comes from the pull request's own files, which anyone can change in a fork. A workflow that runs the pull request's code with a write token is the classic way to compromise a repository.

## Decision

The [archtrail Action](https://github.com/archtrail/action) runs in three workflows, as drawn in [reviewing a pull request](../architecture/flows/review.md):

1. **diff**, on `pull_request`, read-only: computes the diff and the images, and uploads them as an artifact.
2. **comment**, on `workflow_run`, with write access: runs no code from the pull request, checks the artifact field by field (`archtrail diff --from-json`), strips the images of scripts and links, and writes one comment.
3. **cleanup**, on `pull_request_target`: deletes the images when the pull request closes.

Owners and ticket links come from the default branch's files, never from the pull request.

## Consequences

- Safe on pull requests from forks, with no special settings.
- Setup is three workflow files instead of one. `archtrail init` writes them.
- Webhooks are sent only from the privileged jobs, so a fork never sees the secret.
