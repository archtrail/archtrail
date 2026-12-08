---

title: CI and publishing
description: Validate on pull requests, publish on GitHub Pages, run in any CI
order: 15
---

## GitHub Actions and Pages

`archtrail init` writes `.github/workflows/architecture.yml`. On every pull request it validates the diagrams; on every push to `main` it also builds the site and publishes it to GitHub Pages. Set **Settings > Pages > Source** to **GitHub Actions** once.

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0 # full history, for each diagram's revisions

- name: Validate diagrams
  uses: docker://ghcr.io/archtrail/archtrail:0
  with:
    args: validate --format github

- name: Build site
  uses: docker://ghcr.io/archtrail/archtrail:0
  with:
    args: build
```

The steps run archtrail from its Docker image, with Java, PlantUML and a browser included, so the workflow works in a repository of any language. The [`archtrail/action/pages`](https://github.com/archtrail/action#archtrailactionpages) action does the same in one step.

### Full history

Revision history, `diff` and `report` need the full git history. Check out with `fetch-depth: 0`; otherwise archtrail warns that the clone is shallow.

### Annotations and job summaries

With `--format github`, `validate` reports issues as [workflow annotations](https://docs.github.com/actions/reference/workflows-and-actions/workflow-commands#setting-an-error-message): they are listed on the workflow run and, when the diagram is part of the pull request, shown inline in its "Files changed" tab. Paths are made relative to `GITHUB_WORKSPACE`, the repository root. Notes (`info`) become notice annotations.

`build`, `validate` and `diff` also add a section to the [job summary](https://docs.github.com/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary) whenever `GITHUB_STEP_SUMMARY` is set, whatever the format:

- `build`: pages built, diagrams per format, versions, render errors and metadata warnings;
- `validate`: the result and a table of issues;
- `diff`: the Markdown diff.

A summary that cannot be written is a warning, never a failure.

### Render cache

Keep the [render cache](rendering.md#render-cache) between runs, so unchanged diagrams, and every past version of them, are not rendered again:

```yaml
- uses: actions/cache@v6
  with:
    path: .archtrail-cache
    key: archtrail-${{ hashFiles('docs/architecture/**') }}
    restore-keys: archtrail-
```

The workflow from `archtrail init` already does.

## Other CI systems

The CLI and the Docker image run in any CI. In GitLab CI, for example:

```yaml
architecture:
  image:
    name: ghcr.io/archtrail/archtrail:0
    entrypoint: [""]
  variables:
    GIT_DEPTH: 0 # full history
  script:
    - archtrail validate --strict
    - archtrail build -o public
  artifacts:
    paths: [public]
```

Or run the image directly: `docker run --rm -v "$PWD:/work" -w /work ghcr.io/archtrail/archtrail validate`. Without Docker, install the [standalone binary](../getting-started.md#install) and give it a [renderer](rendering.md).

On GitLab, the [GitLab template](gitlab.md) also writes a note with the architecture changes on every merge request; on Bitbucket, a [pull request pipeline](bitbucket.md) writes a comment. The release report targets GitHub only.

## Hosting the site

The site is static files with relative links: it works under any path, on GitHub Pages, S3, an internal web server, or opened from disk. `--out <dir>` (or `out` in the config file) picks the folder.

## Before a commit

`archtrail validate` is fast enough for a pre-commit hook: it shares the render cache with `build`, so diagrams that rendered once are not rendered again.

With [pre-commit](https://pre-commit.com), add the archtrail repository to `.pre-commit-config.yaml`:

```yaml
repos:
  - repo: https://github.com/archtrail/archtrail
    rev: vX.Y.Z # a release tag, newer than v0.5.0
    hooks:
      - id: archtrail-validate
```

| Hook                        | Runs                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| `archtrail-validate`        | The `archtrail` command on the PATH, from npm, the install script or an archive                          |
| `archtrail-validate-docker` | The Docker image of the release in `rev`, with Java, PlantUML and a browser included: nothing to install |

Both run `archtrail validate` once, from the repository root, when a commit changes a diagram (draw.io included), a Markdown file, an `architecture.yml` or the config file. Add `args: [--strict]` to fail on warnings too. Without pre-commit, call `archtrail validate` from the Git hook directly (`.git/hooks/pre-commit`, Husky, Lefthook).
