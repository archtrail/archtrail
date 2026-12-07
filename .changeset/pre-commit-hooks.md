---
"@archtrail/cli": minor
---

pre-commit hooks: `archtrail-validate` runs the `archtrail` command on the PATH and `archtrail-validate-docker` runs the Docker image of the release, so a project checks its diagrams before each commit with a few lines in `.pre-commit-config.yaml`. The Docker image now runs as any user (`docker run -u`), which Mermaid rendering in it needed.
