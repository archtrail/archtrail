package io.github.archtrail.launcher;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermission;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Downloads the archtrail release for this machine once, then runs it. The release archives
 * hold archtrail with the Node.js it runs on, so nothing else is needed. Each archive is
 * checked against the release's SHA256SUMS before it is unpacked.
 *
 * <p>Environment: {@code ARCHTRAIL_VERSION} (version to run), {@code ARCHTRAIL_DOWNLOAD_URL} (a
 * mirror holding the release files), {@code ARCHTRAIL_CACHE} (where releases are kept).
 */
public final class Launcher {
  private static final String REPOSITORY = "archtrail/archtrail";
  private static final String COMPLETE = ".complete";
  private static final String[] CLI = {
    "lib", "app", "node_modules", "@archtrail", "cli", "dist", "bin.js"
  };

  private final Map<String, String> env;
  private final String os;
  private final String arch;

  /** A launcher for this machine and this process's environment. */
  public Launcher() {
    this(System.getenv(), System.getProperty("os.name"), System.getProperty("os.arch"));
  }

  /** A launcher for another environment or machine, for tests. */
  public Launcher(Map<String, String> env, String osName, String osArch) {
    this.env = env;
    this.os = osName.toLowerCase(Locale.ROOT);
    this.arch = osArch.toLowerCase(Locale.ROOT);
  }

  /** The release target and archive extension, e.g. {@code linux-x64} and {@code tar.gz}. */
  public String[] target() {
    String cpu;
    switch (arch) {
      case "amd64":
      case "x86_64":
        cpu = "x64";
        break;
      case "aarch64":
      case "arm64":
        cpu = "arm64";
        break;
      default:
        cpu = null;
    }
    if (cpu != null && os.startsWith("linux")) return new String[] {"linux-" + cpu, "tar.gz"};
    if (cpu != null && (os.startsWith("mac") || os.startsWith("darwin"))) {
      return new String[] {"darwin-" + cpu, "tar.gz"};
    }
    if ("x64".equals(cpu) && os.startsWith("windows")) return new String[] {"win-x64", "zip"};
    throw new LauncherException(
        "no archtrail release for " + os + " " + arch + "; use the npm package or the Docker image");
  }

  /** The version to run: {@code ARCHTRAIL_VERSION}, else the given default. */
  public String version(String fallback) {
    String fromEnv = env.get("ARCHTRAIL_VERSION");
    String version = fromEnv == null || fromEnv.isBlank() ? fallback : fromEnv.trim();
    return version.startsWith("v") ? version.substring(1) : version;
  }

  /** Where releases are kept: {@code ARCHTRAIL_CACHE}, else the system's cache directory. */
  public Path cacheDir() {
    String fromEnv = env.get("ARCHTRAIL_CACHE");
    if (fromEnv != null && !fromEnv.isBlank()) return Paths.get(fromEnv);
    Path home = Paths.get(System.getProperty("user.home"));
    if (os.startsWith("windows")) {
      String local = env.get("LOCALAPPDATA");
      Path base = local == null || local.isBlank() ? home.resolve("AppData/Local") : Paths.get(local);
      return base.resolve("archtrail").resolve("cache");
    }
    if (os.startsWith("mac")) return home.resolve("Library/Caches/archtrail");
    String xdg = env.get("XDG_CACHE_HOME");
    return (xdg == null || xdg.isBlank() ? home.resolve(".cache") : Paths.get(xdg)).resolve("archtrail");
  }

  /** The directory of the release, downloading it the first time. */
  public Path ensure(String release, Path cache, PrintStream log) throws IOException {
    String[] target = target();
    String name = "archtrail-" + release + "-" + target[0];
    Path home = cache.resolve(name);
    if (Files.isRegularFile(home.resolve(COMPLETE))) return home;

    Files.createDirectories(cache);
    String mirror = env.get("ARCHTRAIL_DOWNLOAD_URL");
    String base =
        mirror == null || mirror.isBlank()
            ? "https://github.com/" + REPOSITORY + "/releases/download/v" + release
            : mirror.replaceAll("/+$", "");
    log.println("archtrail: downloading " + name + " (once)");

    Path work = cache.resolve(".download-" + UUID.randomUUID());
    Files.createDirectories(work);
    try {
      Path archive = work.resolve(name + "." + target[1]);
      download(base + "/" + name + "." + target[1], archive);
      Path sums = download(base + "/SHA256SUMS", work.resolve("SHA256SUMS"));
      verify(archive, Files.readString(sums));
      Path unpacked = Files.createDirectories(work.resolve("unpacked"));
      if (target[1].equals("zip")) extractZip(archive, unpacked, name);
      else extractTarGz(archive, unpacked, name);
      Files.writeString(unpacked.resolve(name).resolve(COMPLETE), release);
      try {
        Files.move(unpacked.resolve(name), home, StandardCopyOption.ATOMIC_MOVE);
      } catch (FileAlreadyExistsException | AtomicMoveNotSupportedException e) {
        // Another process finished first, or a broken earlier attempt is in the way.
        if (!Files.isRegularFile(home.resolve(COMPLETE))) {
          deleteTree(home);
          Files.move(unpacked.resolve(name), home);
        }
      }
      return home;
    } finally {
      deleteTree(work);
    }
  }

  /** The command that runs archtrail from a release directory. */
  public List<String> command(Path home, List<String> args) {
    List<String> command = new ArrayList<>();
    command.add(home.resolve("lib").resolve(os.startsWith("windows") ? "node.exe" : "node").toString());
    Path cli = home;
    for (String part : CLI) cli = cli.resolve(part);
    command.add(cli.toString());
    command.addAll(args);
    return command;
  }

  /** Runs archtrail with the arguments in a directory, with this process's console. */
  public int run(String defaultVersion, List<String> args, Path workingDirectory, PrintStream log)
      throws IOException, InterruptedException {
    Path home = ensure(version(defaultVersion), cacheDir(), log);
    Process process =
        new ProcessBuilder(command(home, args))
            .directory(workingDirectory.toFile())
            .inheritIO()
            .start();
    return process.waitFor();
  }

  private static Path download(String url, Path path) {
    URI uri;
    try {
      uri = new URI(url);
    } catch (URISyntaxException e) {
      throw new LauncherException("refusing to download from " + url);
    }
    String scheme = uri.getScheme() == null ? "" : uri.getScheme();
    try {
      switch (scheme) {
        case "file":
          Files.copy(Paths.get(uri), path, StandardCopyOption.REPLACE_EXISTING);
          return path;
        case "http":
        case "https":
          HttpClient client =
              HttpClient.newBuilder()
                  .followRedirects(HttpClient.Redirect.NORMAL)
                  .connectTimeout(Duration.ofSeconds(30))
                  .build();
          HttpRequest request =
              HttpRequest.newBuilder(uri)
                  .timeout(Duration.ofMinutes(5))
                  .header("User-Agent", "archtrail-jvm")
                  .build();
          HttpResponse<Path> response = client.send(request, HttpResponse.BodyHandlers.ofFile(path));
          if (response.statusCode() != 200) {
            throw new LauncherException("cannot download " + url + ": HTTP " + response.statusCode());
          }
          return path;
        default:
          throw new LauncherException("refusing to download from " + url);
      }
    } catch (IOException e) {
      throw new LauncherException("cannot download " + url + ": " + e.getMessage());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new LauncherException("download of " + url + " interrupted");
    }
  }

  static void verify(Path archive, String sums) throws IOException {
    String fileName = archive.getFileName().toString();
    String expected = null;
    for (String line : sums.split("\n")) {
      String[] parts = line.trim().split("\\s+");
      if (parts.length == 2 && parts[1].replaceFirst("^\\*", "").equals(fileName)) {
        expected = parts[0].toLowerCase(Locale.ROOT);
      }
    }
    if (expected == null) {
      throw new LauncherException(fileName + " is not in the release's SHA256SUMS");
    }
    MessageDigest digest;
    try {
      digest = MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
    try (InputStream in = Files.newInputStream(archive)) {
      byte[] buffer = new byte[1 << 16];
      for (int n; (n = in.read(buffer)) > 0; ) digest.update(buffer, 0, n);
    }
    StringBuilder actual = new StringBuilder();
    for (byte b : digest.digest()) actual.append(String.format("%02x", b));
    if (!actual.toString().equals(expected)) {
      throw new LauncherException("checksum mismatch for " + fileName);
    }
  }

  static void extractZip(Path archive, Path into, String name) throws IOException {
    try (ZipInputStream zip = new ZipInputStream(Files.newInputStream(archive))) {
      for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
        Path path = resolve(into, entry.getName(), name);
        if (entry.isDirectory()) {
          Files.createDirectories(path);
        } else {
          Files.createDirectories(path.getParent());
          Files.copy(zip, path);
        }
      }
    }
  }

  /** Reads a gzipped tar (ustar, GNU long names, pax paths): files and directories only. */
  static void extractTarGz(Path archive, Path into, String name) throws IOException {
    try (InputStream in =
        new BufferedInputStream(new GZIPInputStream(Files.newInputStream(archive), 1 << 16))) {
      byte[] header = new byte[512];
      String longName = null;
      while (readFully(in, header)) {
        if (isZero(header)) break;
        String entryName = longName != null ? longName : headerName(header);
        longName = null;
        long size = octal(header, 124, 12);
        char type = (char) header[156];
        switch (type) {
          case 'L': // GNU long name: the next entry's name
            longName = trimNul(new String(readData(in, size), StandardCharsets.UTF_8));
            continue;
          case 'x': // pax header: may carry the next entry's path
            longName = paxPath(new String(readData(in, size), StandardCharsets.UTF_8));
            continue;
          case 'g':
            readData(in, size);
            continue;
          case '5':
            Files.createDirectories(resolve(into, entryName, name));
            skip(in, padding(size) + size);
            continue;
          case '0':
          case '\0':
            Path path = resolve(into, entryName, name);
            Files.createDirectories(path.getParent());
            try (OutputStream out = Files.newOutputStream(path)) {
              copy(in, out, size);
            }
            skip(in, padding(size));
            if ((octal(header, 100, 8) & 0100) != 0) executable(path);
            continue;
          default:
            throw new LauncherException(
                "unexpected entry in " + archive.getFileName() + ": " + entryName);
        }
      }
    }
  }

  private static Path resolve(Path into, String member, String name) {
    String normalized = member.replace('\\', '/');
    String[] parts = normalized.split("/");
    boolean outside = normalized.startsWith("/") || normalized.contains(":");
    for (String part : parts) outside |= part.equals("..");
    if (outside || parts.length == 0 || !parts[0].equals(name)) {
      throw new LauncherException("unexpected path in the archive: " + member);
    }
    return into.resolve(normalized);
  }

  private static void executable(Path path) throws IOException {
    try {
      Set<PosixFilePermission> permissions = EnumSet.copyOf(Files.getPosixFilePermissions(path));
      permissions.addAll(
          EnumSet.of(
              PosixFilePermission.OWNER_EXECUTE,
              PosixFilePermission.GROUP_EXECUTE,
              PosixFilePermission.OTHERS_EXECUTE));
      Files.setPosixFilePermissions(path, permissions);
    } catch (UnsupportedOperationException e) {
      // Windows: nothing to set
    }
  }

  private static String headerName(byte[] header) {
    String name = field(header, 0, 100);
    String magic = field(header, 257, 6);
    String prefix = magic.startsWith("ustar") ? field(header, 345, 155) : "";
    return prefix.isEmpty() ? name : prefix + "/" + name;
  }

  private static String paxPath(String records) {
    for (String record : records.split("\n")) {
      int space = record.indexOf(' ');
      if (space > 0 && record.startsWith("path=", space + 1)) {
        return record.substring(space + 1 + "path=".length());
      }
    }
    return null;
  }

  private static String field(byte[] header, int offset, int length) {
    return trimNul(new String(header, offset, length, StandardCharsets.UTF_8));
  }

  private static String trimNul(String value) {
    int nul = value.indexOf('\0');
    return nul >= 0 ? value.substring(0, nul) : value;
  }

  private static long octal(byte[] header, int offset, int length) {
    String text = field(header, offset, length).trim();
    return text.isEmpty() ? 0 : Long.parseLong(text, 8);
  }

  private static boolean isZero(byte[] block) {
    for (byte b : block) if (b != 0) return false;
    return true;
  }

  private static long padding(long size) {
    return (512 - size % 512) % 512;
  }

  private static byte[] readData(InputStream in, long size) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    copy(in, out, size);
    skip(in, padding(size));
    return out.toByteArray();
  }

  private static void copy(InputStream in, OutputStream out, long size) throws IOException {
    byte[] buffer = new byte[1 << 16];
    long left = size;
    while (left > 0) {
      int n = in.read(buffer, 0, (int) Math.min(buffer.length, left));
      if (n < 0) throw new LauncherException("the archive ends early");
      out.write(buffer, 0, n);
      left -= n;
    }
  }

  private static void skip(InputStream in, long count) throws IOException {
    copy(in, OutputStream.nullOutputStream(), count);
  }

  private static boolean readFully(InputStream in, byte[] block) throws IOException {
    int read = in.readNBytes(block, 0, block.length);
    if (read == 0) return false;
    if (read < block.length) throw new LauncherException("the archive ends early");
    return true;
  }

  private static void deleteTree(Path root) throws IOException {
    if (!Files.exists(root)) return;
    try (Stream<Path> paths = Files.walk(root)) {
      for (Path path : (Iterable<Path>) paths.sorted(Comparator.reverseOrder())::iterator) {
        Files.deleteIfExists(path);
      }
    }
  }
}
