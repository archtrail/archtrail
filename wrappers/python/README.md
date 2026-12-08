# archtrail for Python projects

[archtrail](https://github.com/archtrail/archtrail) keeps architecture diagrams as code: it builds a site from them and shows, in every pull request, what changed in the architecture. This package runs the archtrail CLI without Node.js: the first run downloads the archtrail release for this machine (Node.js included), checks its SHA-256 and keeps it in the user's cache.

```sh
pipx run archtrail validate docs/architecture
# or
pip install archtrail
archtrail build -o _site
```

The package version is the archtrail version it runs. `ARCHTRAIL_VERSION` runs another one, `ARCHTRAIL_DOWNLOAD_URL` downloads from a mirror, `ARCHTRAIL_CACHE` moves the cache.

In pre-commit, use the [archtrail hooks](https://archtrail.github.io/archtrail/p/guides-ci.html) instead: they need no Python package.

Documentation: <https://archtrail.github.io/archtrail/>
