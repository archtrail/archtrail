# Releasing

One version, every channel: the npm packages `@archtrail/core`, `@archtrail/viewer` and `@archtrail/cli`, the standalone archives on GitHub Releases, and the Docker image `ghcr.io/archtrail/archtrail`. The three npm packages always share that version ([Changesets](https://github.com/changesets/changesets) `fixed` group).

## Every pull request

If it changes what users get, add a changeset:

```sh
pnpm changeset
```

Pick the bump (patch, minor; major after 1.0) and write the line for the changelog. Commit the file in `.changeset/` with the change.

## Cutting a release

1. Run the **Release** workflow (Actions tab, "Run workflow" on `main`). With pending changesets it opens a `chore: release` pull request: versions bumped, changelogs written.
2. Review and merge that pull request.
3. Run the **Release** workflow again. It publishes:
   - npm packages, with provenance;
   - a GitHub Release `v<version>` with archives for Linux, macOS (x64, arm64) and Windows (x64), each with Node.js inside, plus `SHA256SUMS`, `install.sh` and `install.ps1`;
   - the Docker image, tagged `<version>`, `<major>.<minor>`, `<major>` and `latest`, for amd64 and arm64.

The workflow is manual on purpose: nothing is published until someone decides to. Switching it to run on every push to `main` only needs a `push:` trigger.

## Before the first release

- An npm token with publish rights on the `@archtrail` scope, as the `NPM_TOKEN` repository secret.
- After the first image push, make the GHCR package public (package settings on GitHub).

## Trying the artifacts locally

```sh
pnpm build
pnpm package -- --targets linux-x64,win-x64   # archives and npm tarballs in release/
docker build -t archtrail:dev .
```

`install.sh` and `install.ps1` install from a local copy with `ARCHTRAIL_VERSION` and `ARCHTRAIL_DOWNLOAD_URL` (the directory serving the release files); CI tests `install.sh` that way.
