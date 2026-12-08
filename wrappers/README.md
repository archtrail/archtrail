# Native wrappers

archtrail for projects that do not use Node.js. Each wrapper downloads the standalone archtrail release for the machine (with the Node.js it runs on) the first time it runs, checks it against the release's `SHA256SUMS`, keeps it in the user's cache and runs it. The wrapper's version is the archtrail version it runs.

| Directory                | Package                                      | Run                                                           |
| ------------------------ | -------------------------------------------- | ------------------------------------------------------------- |
| [python](python)         | `archtrail` on PyPI                          | `pipx run archtrail validate`, or `pip install archtrail`     |
| [dotnet](dotnet)         | `archtrail` .NET tool on NuGet               | `dotnet tool install -g archtrail`, then `archtrail validate` |
| [jvm/maven-plugin](jvm)  | `io.github.archtrail:archtrail-maven-plugin` | `mvn archtrail:validate`                                      |
| [jvm/gradle-plugin](jvm) | plugin `io.github.archtrail`                 | `./gradlew archtrailValidate`                                 |

None is published yet. CI builds each one and runs it against the Linux archive built from the same commit.

## Environment

Every wrapper reads the same variables:

| Variable                 |                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ARCHTRAIL_VERSION`      | Run another archtrail version than the wrapper's. Takes precedence over build settings.                                                                                               |
| `ARCHTRAIL_DOWNLOAD_URL` | A mirror holding the release files (`archtrail-<version>-<target>.tar.gz` or `.zip`, and `SHA256SUMS`), for networks without access to GitHub.                                        |
| `ARCHTRAIL_CACHE`        | Where releases are kept. Default: `~/.cache/archtrail` (or `$XDG_CACHE_HOME/archtrail`) on Linux, `~/Library/Caches/archtrail` on macOS, `%LOCALAPPDATA%\archtrail\cache` on Windows. |

Releases exist for Linux and macOS (x64 and arm64) and Windows (x64). Elsewhere, use the npm package or the Docker image.

## Versions

`pnpm version-packages` sets every wrapper's version to the CLI's (`scripts/sync-versions.mjs`).
