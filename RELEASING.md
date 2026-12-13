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
   - the Docker image, tagged `<version>`, `<major>.<minor>`, `<major>` and `latest`, for amd64 and arm64;
   - with the `WINGET_TOKEN` secret, a pull request to [winget-pkgs](https://github.com/microsoft/winget-pkgs) for the new version.

[Homebrew](https://github.com/archtrail/homebrew-tap) and [Scoop](https://github.com/archtrail/scoop-bucket) follow on their own: each repository checks for a new release every six hours, tests the new formula or manifest and commits it. Run their **Update** workflow to package a release right away.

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
- **winget**: the Windows archive has `bin/archtrail.exe` (built from [`scripts/windows-launcher`](scripts/windows-launcher), with Go), because winget installs a command only from an `.exe`. The first version goes to winget-pkgs by hand: `node scripts/winget.mjs --version <version>` writes its manifests to `release/winget/`; check them with `winget validate --manifest <dir>` and open the pull request with them. After it is merged, the Release workflow sends every later version with [Komac](https://github.com/russellbanks/Komac), given a `WINGET_TOKEN` secret: a classic token with `public_repo`, from an account with a fork of `microsoft/winget-pkgs`.

## Trying the artifacts locally

```sh
pnpm build
pnpm package -- --targets linux-x64,win-x64   # archives and npm tarballs in release/; --no-exe without Go
docker build -t archtrail:dev .
```

`install.sh` and `install.ps1` install from a local copy with `ARCHTRAIL_VERSION` and `ARCHTRAIL_DOWNLOAD_URL` (the directory serving the release files); CI tests `install.sh` that way.
