package io.github.archtrail.launcher;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class LauncherTest {
  private static final String NAME = "archtrail-9.9.9-win-x64";

  @TempDir Path tmp;

  private Launcher windows() {
    return new Launcher(
        Map.of("ARCHTRAIL_DOWNLOAD_URL", tmp.resolve("mirror").toUri().toString()),
        "Windows 11",
        "amd64");
  }

  private Path release(Map<String, String> extra) throws Exception {
    Path mirror = Files.createDirectories(tmp.resolve("mirror"));
    Path archive = mirror.resolve(NAME + ".zip");
    Map<String, String> files = new LinkedHashMap<>();
    files.put(NAME + "/lib/node.exe", "node");
    files.put(NAME + "/lib/app/node_modules/@archtrail/cli/dist/bin.js", "cli");
    files.putAll(extra);
    try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(archive))) {
      for (Map.Entry<String, String> file : files.entrySet()) {
        zip.putNextEntry(new ZipEntry(file.getKey()));
        zip.write(file.getValue().getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
      }
    }
    String digest =
        HexFormat.of()
            .formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(archive)));
    Files.writeString(mirror.resolve("SHA256SUMS"), digest + "  " + NAME + ".zip\n");
    return archive;
  }

  private static PrintStream quiet() {
    return new PrintStream(OutputStream.nullOutputStream());
  }

  @Test
  void mapsMachinesToReleaseTargets() {
    assertArrayEquals(
        new String[] {"linux-x64", "tar.gz"}, new Launcher(Map.of(), "Linux", "amd64").target());
    assertArrayEquals(
        new String[] {"linux-arm64", "tar.gz"}, new Launcher(Map.of(), "Linux", "aarch64").target());
    assertArrayEquals(
        new String[] {"darwin-arm64", "tar.gz"},
        new Launcher(Map.of(), "Mac OS X", "aarch64").target());
    assertArrayEquals(new String[] {"win-x64", "zip"}, windows().target());
    assertThrows(LauncherException.class, () -> new Launcher(Map.of(), "Windows 11", "aarch64").target());
    assertThrows(LauncherException.class, () -> new Launcher(Map.of(), "SunOS", "sparcv9").target());
  }

  @Test
  void readsTheVersionAndCacheFromTheEnvironment() {
    Launcher launcher =
        new Launcher(Map.of("ARCHTRAIL_VERSION", "v1.2.3", "ARCHTRAIL_CACHE", "/c"), "Linux", "amd64");
    assertEquals("1.2.3", launcher.version("0.5.0"));
    assertEquals(Path.of("/c"), launcher.cacheDir());
    assertEquals("0.5.0", new Launcher(Map.of(), "Linux", "amd64").version("0.5.0"));
    assertEquals(
        Path.of("/x/archtrail"),
        new Launcher(Map.of("XDG_CACHE_HOME", "/x"), "Linux", "amd64").cacheDir());
  }

  @Test
  void downloadsChecksAndUnpacksOnce() throws Exception {
    release(Map.of());
    ByteArrayOutputStream log = new ByteArrayOutputStream();
    Path home = windows().ensure("9.9.9", tmp.resolve("cache"), new PrintStream(log, true, "UTF-8"));
    assertTrue(log.toString(StandardCharsets.UTF_8).contains("downloading " + NAME));
    assertEquals(NAME, home.getFileName().toString());
    List<String> command = windows().command(home, List.of("--version"));
    assertTrue(Files.isRegularFile(Path.of(command.get(0))));
    assertTrue(Files.isRegularFile(Path.of(command.get(1))));
    assertEquals("--version", command.get(2));

    // From the cache the second time, with nothing left to download.
    Files.delete(tmp.resolve("mirror").resolve(NAME + ".zip"));
    assertEquals(home, windows().ensure("9.9.9", tmp.resolve("cache"), quiet()));
    try (var leftovers = Files.list(tmp.resolve("cache"))) {
      assertEquals(List.of(home), leftovers.toList());
    }
  }

  @Test
  void refusesAnArchiveThatDoesNotMatchItsChecksum() throws Exception {
    Path archive = release(Map.of());
    Files.write(archive, new byte[] {1}, java.nio.file.StandardOpenOption.APPEND);
    LauncherException error =
        assertThrows(
            LauncherException.class, () -> windows().ensure("9.9.9", tmp.resolve("cache"), quiet()));
    assertTrue(error.getMessage().contains("checksum mismatch"));
    assertFalse(Files.exists(tmp.resolve("cache").resolve(NAME)));
  }

  @Test
  void refusesAnArchiveMissingFromTheChecksums() throws Exception {
    release(Map.of());
    Files.writeString(tmp.resolve("mirror").resolve("SHA256SUMS"), "abc  other.zip\n");
    LauncherException error =
        assertThrows(
            LauncherException.class, () -> windows().ensure("9.9.9", tmp.resolve("cache"), quiet()));
    assertTrue(error.getMessage().contains("not in the release"));
  }

  @Test
  void refusesPathsOutsideTheArchive() throws Exception {
    release(Map.of(NAME + "/../../outside.txt", "x"));
    LauncherException error =
        assertThrows(
            LauncherException.class, () -> windows().ensure("9.9.9", tmp.resolve("cache"), quiet()));
    assertTrue(error.getMessage().contains("unexpected path"));
    assertFalse(Files.exists(tmp.resolve("outside.txt")));
  }

  @Test
  void saysWhatCouldNotBeDownloaded() {
    LauncherException error =
        assertThrows(
            LauncherException.class, () -> windows().ensure("9.9.9", tmp.resolve("cache"), quiet()));
    assertTrue(error.getMessage().startsWith("cannot download"));
  }

  @Test
  void refusesOtherUrlSchemes() throws IOException {
    Launcher launcher =
        new Launcher(Map.of("ARCHTRAIL_DOWNLOAD_URL", "ftp://example.com"), "Linux", "amd64");
    LauncherException error =
        assertThrows(LauncherException.class, () -> launcher.ensure("1.0.0", tmp, quiet()));
    assertTrue(error.getMessage().startsWith("refusing"));
  }
}
