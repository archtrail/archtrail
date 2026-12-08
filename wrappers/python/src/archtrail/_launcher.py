"""Downloads the archtrail release for this machine once, then runs it.

The release archives hold archtrail with the Node.js it runs on, so nothing else is
needed. Each archive is checked against the release's SHA256SUMS before it is unpacked.

Environment:
    ARCHTRAIL_VERSION       version to run (default: this package's version)
    ARCHTRAIL_DOWNLOAD_URL  a mirror holding the release files
    ARCHTRAIL_CACHE         where downloaded releases are kept
"""

from __future__ import annotations

import hashlib
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from . import __version__

REPOSITORY = "archtrail/archtrail"
CLI = ("lib", "app", "node_modules", "@archtrail", "cli", "dist", "bin.js")
_COMPLETE = ".complete"


class LauncherError(Exception):
    """Something the person running archtrail can fix: the message says what."""


def target(system: str | None = None, machine: str | None = None) -> tuple[str, str]:
    """The release target and archive extension for a machine, e.g. ("linux-x64", "tar.gz")."""
    system = (system or platform.system()).lower()
    machine = (machine or platform.machine()).lower()
    arch = {"x86_64": "x64", "amd64": "x64", "arm64": "arm64", "aarch64": "arm64"}.get(machine)
    if system == "linux" and arch:
        return f"linux-{arch}", "tar.gz"
    if system == "darwin" and arch:
        return f"darwin-{arch}", "tar.gz"
    if system == "windows" and arch == "x64":
        return "win-x64", "zip"
    raise LauncherError(
        f"no archtrail release for {system} {machine}; use the npm package or the Docker image"
    )


def cache_dir() -> Path:
    """Where releases are kept: ARCHTRAIL_CACHE, else the system's cache directory."""
    if os.environ.get("ARCHTRAIL_CACHE"):
        return Path(os.environ["ARCHTRAIL_CACHE"])
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        return base / "archtrail" / "cache"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "archtrail"
    return Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "archtrail"


def version() -> str:
    return (os.environ.get("ARCHTRAIL_VERSION") or __version__).lstrip("v")


def base_url(release: str) -> str:
    mirror = os.environ.get("ARCHTRAIL_DOWNLOAD_URL")
    if mirror:
        return mirror.rstrip("/")
    return f"https://github.com/{REPOSITORY}/releases/download/v{release}"


def ensure(release: str | None = None, cache: Path | None = None) -> Path:
    """The directory of the release for this machine, downloading it the first time."""
    release = release or version()
    cache = cache or cache_dir()
    name_target, ext = target()
    name = f"archtrail-{release}-{name_target}"
    home = cache / name
    if (home / _COMPLETE).is_file():
        return home

    cache.mkdir(parents=True, exist_ok=True)
    base = base_url(release)
    print(f"archtrail: downloading {name} (once)", file=sys.stderr)
    with tempfile.TemporaryDirectory(dir=cache, prefix=".download-") as tmp:
        work = Path(tmp)
        archive = work / f"{name}.{ext}"
        _download(f"{base}/{name}.{ext}", archive)
        sums = _download(f"{base}/SHA256SUMS", work / "SHA256SUMS").read_text("utf-8")
        _verify(archive, sums)
        unpacked = work / "unpacked"
        _extract(archive, unpacked, name)
        (unpacked / name / _COMPLETE).write_text(release, "utf-8")
        try:
            os.replace(unpacked / name, home)
        except OSError:
            # Another process finished first, or a broken earlier attempt is in the way.
            if not (home / _COMPLETE).is_file():
                shutil.rmtree(home, ignore_errors=True)
                os.replace(unpacked / name, home)
    return home


def command(home: Path, args: list[str]) -> list[str]:
    """The command that runs archtrail from a release directory."""
    node = home / "lib" / ("node.exe" if sys.platform == "win32" else "node")
    return [str(node), str(home.joinpath(*CLI)), *args]


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    try:
        cmd = command(ensure(), args)
    except LauncherError as error:
        print(f"archtrail: {error}", file=sys.stderr)
        return 1
    if sys.platform != "win32" and argv is None:
        os.execv(cmd[0], cmd)  # replaces this process: signals and exit code pass through
    return subprocess.call(cmd)


def _download(url: str, path: Path) -> Path:
    if not url.startswith(("https://", "http://", "file:")):
        raise LauncherError(f"refusing to download from {url}")
    try:
        with urllib.request.urlopen(url, timeout=60) as response, path.open("wb") as out:
            shutil.copyfileobj(response, out)
    except OSError as error:
        raise LauncherError(f"cannot download {url}: {error}") from error
    return path


def _verify(archive: Path, sums: str) -> None:
    expected = None
    for line in sums.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1].lstrip("*") == archive.name:
            expected = parts[0].lower()
    if expected is None:
        raise LauncherError(f"{archive.name} is not in the release's SHA256SUMS")
    digest = hashlib.sha256()
    with archive.open("rb") as file:
        for chunk in iter(lambda: file.read(1 << 20), b""):
            digest.update(chunk)
    if digest.hexdigest() != expected:
        raise LauncherError(f"checksum mismatch for {archive.name}")


def _extract(archive: Path, into: Path, name: str) -> None:
    """Unpacks the archive, refusing anything outside its top directory or any link."""
    into.mkdir()
    if archive.name.endswith(".zip"):
        with zipfile.ZipFile(archive) as zf:
            for member in zf.namelist():
                _check(member, name)
            zf.extractall(into)
        return
    with tarfile.open(archive, "r:gz") as tf:
        members = tf.getmembers()
        for member in members:
            _check(member.name, name)
            if not (member.isfile() or member.isdir()):
                raise LauncherError(f"unexpected entry in {archive.name}: {member.name}")
        if hasattr(tarfile, "data_filter"):
            tf.extractall(into, members=members, filter="data")
        else:  # Python without extraction filters: the checks above did their job
            tf.extractall(into, members=members)


def _check(member: str, name: str) -> None:
    path = PurePosixPath(member.replace("\\", "/"))
    if path.is_absolute() or ".." in path.parts or not path.parts or path.parts[0] != name:
        raise LauncherError(f"unexpected path in the archive: {member}")
