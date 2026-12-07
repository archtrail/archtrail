# Releasing

One version, every channel: the npm packages `@archtrail/core`, `@archtrail/hub`, `@archtrail/viewer` and `@archtrail/cli`, the standalone archives on GitHub Releases, and the Docker image `ghcr.io/archtrail/archtrail`. The four npm packages always share that version ([Changesets](https://github.com/changesets/changesets) `fixed` group).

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

## Setup

Already done for `@archtrail/core`, `@archtrail/viewer` and `@archtrail/cli`; needed again for `@archtrail/hub` (new in 0.5) and any other new package.

- **npm trusted publishing**, no token: on npmjs.com, each package's Settings → Trusted Publisher → GitHub Actions, with organization `archtrail`, repository `archtrail` and workflow `release.yml`. A package must exist before it can trust a workflow, so a new package's first version is published by hand, between merging the release pull request and running the workflow again:

  ```sh
  git pull && pnpm install && pnpm build
  cd packages/hub && pnpm publish --access public --provenance=false   # pnpm: workspace:* becomes the version; asks for the 2FA code
  ```

  Provenance needs CI, so it is turned off for this one publish; check first that `package.json` has the new version. Then add its trusted publisher. The workflow skips versions already on npm, so it publishes the other packages as usual.
- **GitHub Actions** may create pull requests (organization and repository settings → Actions → Workflow permissions), so Changesets can open the release pull request.
- **GHCR**: the organization allows public packages, and the `archtrail` image is public.

## Trying the artifacts locally

```sh
pnpm build
pnpm package -- --targets linux-x64,win-x64   # archives and npm tarballs in release/
docker build -t archtrail:dev .
```

`install.sh` and `install.ps1` install from a local copy with `ARCHTRAIL_VERSION` and `ARCHTRAIL_DOWNLOAD_URL` (the directory serving the release files); CI tests `install.sh` that way.
