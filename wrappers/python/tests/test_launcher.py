import hashlib
import io
import os
import sys
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from archtrail import _launcher as launcher

FAKE_NODE = '#!/bin/sh\necho "fake node $*"\nexit 3\n'


def make_release(directory: Path, release: str, target: str, ext: str, extra=None) -> Path:
    """A release directory with one archive and its SHA256SUMS, like GitHub's."""
    name = f"archtrail-{release}-{target}"
    archive = directory / f"{name}.{ext}"
    files = {
        f"{name}/lib/{'node.exe' if ext == 'zip' else 'node'}": FAKE_NODE,
        f"{name}/{'/'.join(launcher.CLI[:-1])}/bin.js": "console.log('hi')\n",
    }
    files.update(extra or {})
    if ext == "zip":
        with zipfile.ZipFile(archive, "w") as zf:
            for path, text in files.items():
                zf.writestr(path, text)
    else:
        with tarfile.open(archive, "w:gz") as tf:
            for path, text in files.items():
                data = text.encode()
                info = tarfile.TarInfo(path)
                info.size = len(data)
                info.mode = 0o755
                tf.addfile(info, io.BytesIO(data))
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    (directory / "SHA256SUMS").write_text(f"{digest}  {archive.name}\n")
    return archive


class TargetTest(unittest.TestCase):
    def test_maps_machines_to_release_targets(self):
        self.assertEqual(launcher.target("Linux", "x86_64"), ("linux-x64", "tar.gz"))
        self.assertEqual(launcher.target("Linux", "aarch64"), ("linux-arm64", "tar.gz"))
        self.assertEqual(launcher.target("Darwin", "arm64"), ("darwin-arm64", "tar.gz"))
        self.assertEqual(launcher.target("Windows", "AMD64"), ("win-x64", "zip"))

    def test_refuses_machines_without_a_release(self):
        with self.assertRaisesRegex(launcher.LauncherError, "no archtrail release"):
            launcher.target("Windows", "arm64")
        with self.assertRaises(launcher.LauncherError):
            launcher.target("FreeBSD", "amd64")


class EnsureTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.mirror = root / "mirror"
        self.cache = root / "cache"
        self.mirror.mkdir()
        self.target, self.ext = launcher.target()
        env = {"ARCHTRAIL_DOWNLOAD_URL": self.mirror.as_uri(), "ARCHTRAIL_VERSION": "v9.9.9"}
        patcher = mock.patch.dict(os.environ, env)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.tmp.cleanup)

    def release(self, extra=None):
        return make_release(self.mirror, "9.9.9", self.target, self.ext, extra)

    def test_downloads_checks_and_unpacks_once(self):
        self.release()
        with mock.patch("sys.stderr", io.StringIO()) as err:
            home = launcher.ensure(cache=self.cache)
        self.assertIn("downloading archtrail-9.9.9", err.getvalue())
        self.assertEqual(home.name, f"archtrail-9.9.9-{self.target}")
        self.assertTrue(home.joinpath(*launcher.CLI).is_file())
        # Second run: from the cache, nothing downloaded.
        for file in self.mirror.iterdir():
            file.unlink()
        self.assertEqual(launcher.ensure(cache=self.cache), home)
        self.assertEqual(list(self.cache.glob(".download-*")), [])

    def test_refuses_an_archive_that_does_not_match_its_checksum(self):
        archive = self.release()
        with archive.open("ab") as file:
            file.write(b"tampered")
        with self.assertRaisesRegex(launcher.LauncherError, "checksum mismatch"), mock.patch(
            "sys.stderr", io.StringIO()
        ):
            launcher.ensure(cache=self.cache)
        self.assertFalse((self.cache / f"archtrail-9.9.9-{self.target}").exists())

    def test_refuses_an_archive_missing_from_the_checksums(self):
        self.release()
        (self.mirror / "SHA256SUMS").write_text("abc  other.tar.gz\n")
        with self.assertRaisesRegex(launcher.LauncherError, "not in the release"), mock.patch(
            "sys.stderr", io.StringIO()
        ):
            launcher.ensure(cache=self.cache)

    def test_refuses_paths_outside_the_archive(self):
        self.release({"evil/../../outside.txt": "x"})
        with self.assertRaisesRegex(launcher.LauncherError, "unexpected path"), mock.patch(
            "sys.stderr", io.StringIO()
        ):
            launcher.ensure(cache=self.cache)

    def test_says_what_could_not_be_downloaded(self):
        with self.assertRaisesRegex(launcher.LauncherError, "cannot download"), mock.patch(
            "sys.stderr", io.StringIO()
        ):
            launcher.ensure(cache=self.cache)

    def test_main_reports_errors_without_a_traceback(self):
        with mock.patch("sys.stderr", io.StringIO()) as err:
            self.assertEqual(launcher.main(["--version"]), 1)
        self.assertIn("archtrail: cannot download", err.getvalue())

    @unittest.skipIf(sys.platform == "win32", "the fake node is a shell script")
    def test_main_runs_node_with_the_cli_and_returns_its_exit_code(self):
        self.release()
        with mock.patch("sys.stderr", io.StringIO()), mock.patch(
            "archtrail._launcher.cache_dir", return_value=self.cache
        ):
            self.assertEqual(launcher.main(["validate", "docs"]), 3)


class SettingsTest(unittest.TestCase):
    def test_defaults(self):
        kept = {key: value for key, value in os.environ.items() if not key.startswith("ARCHTRAIL_")}
        with mock.patch.dict(os.environ, kept, clear=True):
            self.assertEqual(launcher.version(), launcher.__version__)
            self.assertEqual(
                launcher.base_url("1.2.3"),
                "https://github.com/archtrail/archtrail/releases/download/v1.2.3",
            )
            self.assertEqual(launcher.cache_dir().name, "archtrail" if sys.platform != "win32" else "cache")

    def test_cache_from_the_environment(self):
        with mock.patch.dict(os.environ, {"ARCHTRAIL_CACHE": "/tmp/x"}):
            self.assertEqual(launcher.cache_dir(), Path("/tmp/x"))

    def test_command_runs_the_bundled_node(self):
        cmd = launcher.command(Path("home"), ["--help"])
        self.assertTrue(cmd[0].endswith("node.exe" if sys.platform == "win32" else "node"))
        self.assertTrue(cmd[1].endswith("bin.js"))
        self.assertEqual(cmd[2:], ["--help"])

    def test_refuses_other_url_schemes(self):
        with self.assertRaisesRegex(launcher.LauncherError, "refusing"):
            launcher._download("ftp://example.com/x", Path("x"))


if __name__ == "__main__":
    unittest.main()
