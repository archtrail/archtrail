# archtrail .NET tool

[archtrail](https://github.com/archtrail/archtrail) keeps architecture diagrams as code: it builds a site from them and shows, in every pull request, what changed in the architecture. This tool runs the archtrail CLI without Node.js: the first run downloads the archtrail release for this machine (Node.js included), checks its SHA-256 and keeps it in the user's cache.

```sh
dotnet tool install --global archtrail
archtrail validate docs/architecture
```

Or per repository, pinned in `.config/dotnet-tools.json`:

```sh
dotnet new tool-manifest
dotnet tool install archtrail
dotnet archtrail build -o _site
```

Needs .NET 8 or later. The tool version is the archtrail version it runs. `ARCHTRAIL_VERSION` runs another one, `ARCHTRAIL_DOWNLOAD_URL` downloads from a mirror, `ARCHTRAIL_CACHE` moves the cache.

Documentation: <https://archtrail.github.io/archtrail/>
