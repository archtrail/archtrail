# Contributing to archtrail

Thanks for your interest! Bug reports, ideas, docs and code are all welcome.

## Before you start

- **Bugs and small fixes:** open a pull request directly, or an issue first if you are unsure.
- **New features:** open an issue or a [discussion](https://github.com/archtrail/archtrail/discussions) first, so we can agree on the approach before you invest time.
- Check the [roadmap](ROADMAP.md) to see where the project is heading.

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

Requirements: Node.js 22 or newer and pnpm 9 (`corepack enable` installs the right version).

```sh
git clone https://github.com/archtrail/archtrail.git
cd archtrail
pnpm install
pnpm check      # lint + typecheck + tests
```

Useful scripts:

| Command              | What it does                        |
| -------------------- | ----------------------------------- |
| `pnpm test`          | run all tests once                  |
| `pnpm test:watch`    | run tests in watch mode             |
| `pnpm test:coverage` | run tests with coverage thresholds  |
| `pnpm lint`          | lint and check formatting (Biome)   |
| `pnpm format`        | fix formatting and safe lint issues |
| `pnpm typecheck`     | type-check every package            |
| `pnpm build`         | build every package                 |

## Project layout

```text
packages/
  core/       discovery, parsing, the model, diff, history, decisions (no network, no CI specifics)
  viewer/     the static site, the hub site, rendering, marked diff images
  hub/        collect manifests of many repositories, index, search, link systems
  cli/        the archtrail command; also packaged as standalone binaries and the Docker image
  vscode/     VS Code extension (not published yet)
  backstage/  Backstage plugin (not published yet)
wrappers/     pip, dotnet tool, Maven and Gradle wrappers around the standalone release
docs/         archtrail's own diagrams, decisions and documentation site (docs/guide)
examples/     the demo site's diagrams and decisions
ci/gitlab/    the GitLab CI template
```

The GitHub Action lives in its own repository, [archtrail/action](https://github.com/archtrail/action).

User documentation is in [`docs/guide`](docs/guide) and published at <https://archtrail.github.io/archtrail/> by archtrail itself (`pnpm site` builds it locally). A change users can see updates the page that describes it.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Add tests for any behaviour you change. Keep `pnpm check` green.
3. If the change is one users get, add a changeset: `pnpm changeset` (see [.changeset/README.md](.changeset/README.md)).
4. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages, for example `feat(core): parse C4 relations` or `fix(core): handle CRLF in fences`.
5. Keep pull requests focused: one change per PR is easier to review.
6. Fill in the pull request template.

## Reporting security issues

Please do **not** open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).

## Sign your commits (DCO)

archtrail uses the [Developer Certificate of Origin](https://developercertificate.org/) (DCO). By signing off a commit you certify that you wrote the change, or otherwise have the right to submit it under the project's license. Add a `Signed-off-by` line with `-s`:

```sh
git commit -s -m "fix(core): handle CRLF in fences"
```

This adds `Signed-off-by: Your Name <you@example.com>`, using the name and email of your git configuration. Every commit in a pull request needs it. Forgot? `git commit --amend -s` fixes the last commit, `git rebase --signoff main` all of them.

## License

By contributing, you agree that your contributions are licensed under the [Apache-2.0 License](LICENSE).
