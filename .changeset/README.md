# Changesets

Every pull request that changes what users get adds a changeset: `pnpm changeset`, pick the bump (patch, minor, major) and write one line for the changelog.

The four npm packages (`@archtrail/core`, `@archtrail/viewer`, `@archtrail/hub`, `@archtrail/cli`) always share one version, and so do the binaries and the Docker image built from them. See [RELEASING.md](../RELEASING.md).
