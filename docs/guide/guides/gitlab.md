---

title: GitLab
description: Merge request notes with the architecture changes, in GitLab CI
order: 15
---

On GitLab, archtrail writes one note on every merge request that changes the architecture: what changed in each diagram, element by element, with before and after images in which everything that did not change is faded. The note is updated on every push, like the [pull request comment](review.md) on GitHub.

## Setup

1. Include the template in `.gitlab-ci.yml`, pinned to a release:

   ```yaml
   include:
     - remote: https://raw.githubusercontent.com/archtrail/archtrail/vX.Y.Z/ci/gitlab/archtrail.gitlab-ci.yml
   ```

2. Create a project access token (Settings → Access tokens) with the `api` scope and the Developer role, and add it as the CI/CD variable `ARCHTRAIL_GITLAB_TOKEN`, masked. The note and its images are posted by the token's bot user.

The template adds two jobs to the `test` stage, both in the archtrail Docker image:

| Job                  | When                                           | Runs                                                                 |
| -------------------- | ---------------------------------------------- | -------------------------------------------------------------------- |
| `archtrail-comment`  | merge request pipelines                        | `archtrail gitlab comment`: the note, images uploaded to the project |
| `archtrail-validate` | merge request pipelines and the default branch | `archtrail validate --strict`                                        |

The comment job may fail without blocking the merge request (`allow_failure`); the validate job blocks it.

## Options

Set them as variables, in the `include` or in the project's CI/CD settings:

| Variable                    | Default | What                                                                                           |
| --------------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| `ARCHTRAIL_VERSION`         | `0`     | Image tag: a release (`0.7.0`), a minor (`0.7`) or a major (`0`)                               |
| `ARCHTRAIL_COMMENT_OPTIONS` | none    | Options of `archtrail gitlab comment`, such as `--strict`, `--no-images` or `--to slack,teams` |

`--to` also sends `architecture.changed` to the [webhook and the chat connectors](webhooks.md#slack-teams-jira-and-linear) when the model changed; give them their variables (`ARCHTRAIL_SLACK_WEBHOOK_URL`, …) as masked CI/CD variables.

Without the template, run `archtrail gitlab comment` in any merge request job that has the full history (`GIT_DEPTH: 0`) and a renderer; the Docker image has every renderer.

## Security

Merge request pipelines run the code of the merge request, with the project's CI/CD variables. archtrail itself runs no code from the repository: PlantUML renders in its sandbox, which reads no environment variables, and the other renderers read only the diagram. Merge requests from forks run in the fork, without the token, so they get no note; running a fork's pipeline in the parent project (which GitLab asks a maintainer to confirm) gives it the project's variables, so review the merge request first.

Each push uploads the new images to the project; GitLab keeps uploads until a maintainer deletes them.
