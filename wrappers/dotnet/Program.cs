// Downloads the archtrail release for this machine once, then runs it.
//
// The release archives hold archtrail with the Node.js it runs on, so nothing else is
// needed. Each archive is checked against the release's SHA256SUMS before it is unpacked.
//
// Environment:
//   ARCHTRAIL_VERSION       version to run (default: this tool's version)
//   ARCHTRAIL_DOWNLOAD_URL  a mirror holding the release files
//   ARCHTRAIL_CACHE         where downloaded releases are kept

using System.Diagnostics;
using System.Formats.Tar;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace Archtrail;

public static class Program
{
    private const string Repository = "archtrail/archtrail";
    private const string Complete = ".complete";
    private static readonly string[] Cli = ["lib", "app", "node_modules", "@archtrail", "cli", "dist", "bin.js"];

    public static async Task<int> Main(string[] args)
    {
        string home;
        try
        {
            home = await Ensure(Version());
        }
        catch (LauncherException error)
        {
            Console.Error.WriteLine($"archtrail: {error.Message}");
            return 1;
        }

        var node = Path.Combine(home, "lib", OperatingSystem.IsWindows() ? "node.exe" : "node");
        var start = new ProcessStartInfo(node) { UseShellExecute = false };
        start.ArgumentList.Add(Path.Combine([home, .. Cli]));
        foreach (var arg in args) start.ArgumentList.Add(arg);

        // Ctrl+C reaches archtrail too: let it stop, and report its exit code.
        Console.CancelKeyPress += (_, e) => e.Cancel = true;
        using var process = Process.Start(start) ?? throw new InvalidOperationException("no process");
        await process.WaitForExitAsync();
        return process.ExitCode;
    }

    private static string Version()
    {
        var fromEnv = Environment.GetEnvironmentVariable("ARCHTRAIL_VERSION");
        if (!string.IsNullOrWhiteSpace(fromEnv)) return fromEnv.Trim().TrimStart('v');
        var informational = typeof(Program).Assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "0.0.0";
        return informational.Split('+')[0]; // without the commit the SDK appends
    }

    private static (string Target, string Ext) Target()
    {
        var arch = RuntimeInformation.OSArchitecture switch
        {
            Architecture.X64 => "x64",
            Architecture.Arm64 => "arm64",
            _ => null,
        };
        if (arch is not null && OperatingSystem.IsLinux()) return ($"linux-{arch}", "tar.gz");
        if (arch is not null && OperatingSystem.IsMacOS()) return ($"darwin-{arch}", "tar.gz");
        if (arch == "x64" && OperatingSystem.IsWindows()) return ("win-x64", "zip");
        throw new LauncherException(
            $"no archtrail release for {RuntimeInformation.OSDescription} {RuntimeInformation.OSArchitecture}; use the npm package or the Docker image");
    }

    private static string CacheDir()
    {
        var fromEnv = Environment.GetEnvironmentVariable("ARCHTRAIL_CACHE");
        if (!string.IsNullOrWhiteSpace(fromEnv)) return fromEnv;
        if (OperatingSystem.IsWindows())
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "archtrail", "cache");
        var userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (OperatingSystem.IsMacOS()) return Path.Combine(userHome, "Library", "Caches", "archtrail");
        var xdg = Environment.GetEnvironmentVariable("XDG_CACHE_HOME");
        return Path.Combine(string.IsNullOrWhiteSpace(xdg) ? Path.Combine(userHome, ".cache") : xdg, "archtrail");
    }

    private static async Task<string> Ensure(string release)
    {
        var (target, ext) = Target();
        var name = $"archtrail-{release}-{target}";
        var cache = CacheDir();
        var home = Path.Combine(cache, name);
        if (File.Exists(Path.Combine(home, Complete))) return home;

        Directory.CreateDirectory(cache);
        var mirror = Environment.GetEnvironmentVariable("ARCHTRAIL_DOWNLOAD_URL");
        var baseUrl = string.IsNullOrWhiteSpace(mirror)
            ? $"https://github.com/{Repository}/releases/download/v{release}"
            : mirror.TrimEnd('/');
        Console.Error.WriteLine($"archtrail: downloading {name} (once)");

        var work = Path.Combine(cache, $".download-{Guid.NewGuid():N}");
        Directory.CreateDirectory(work);
        try
        {
            var archive = Path.Combine(work, $"{name}.{ext}");
            await Download($"{baseUrl}/{name}.{ext}", archive);
            var sums = Path.Combine(work, "SHA256SUMS");
            await Download($"{baseUrl}/SHA256SUMS", sums);
            Verify(archive, await File.ReadAllTextAsync(sums));

            var unpacked = Path.Combine(work, "unpacked");
            Directory.CreateDirectory(unpacked);
            if (ext == "zip") ExtractZip(archive, unpacked, name);
            else await ExtractTarGz(archive, unpacked, name);
            await File.WriteAllTextAsync(Path.Combine(unpacked, name, Complete), release);

            try
            {
                Directory.Move(Path.Combine(unpacked, name), home);
            }
            catch (IOException)
            {
                // Another process finished first, or a broken earlier attempt is in the way.
                if (!File.Exists(Path.Combine(home, Complete)))
                {
                    Directory.Delete(home, recursive: true);
                    Directory.Move(Path.Combine(unpacked, name), home);
                }
            }
            return home;
        }
        finally
        {
            try { Directory.Delete(work, recursive: true); } catch (IOException) { }
        }
    }

    private static async Task Download(string url, string path)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || (uri.Scheme != "https" && uri.Scheme != "http" && uri.Scheme != "file"))
            throw new LauncherException($"refusing to download from {url}");
        try
        {
            if (uri.IsFile)
            {
                File.Copy(uri.LocalPath, path, overwrite: true);
                return;
            }
            using var client = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
            client.DefaultRequestHeaders.UserAgent.ParseAdd("archtrail-dotnet-tool");
            using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead);
            response.EnsureSuccessStatusCode();
            await using var output = File.Create(path);
            await response.Content.CopyToAsync(output);
        }
        catch (Exception error) when (error is HttpRequestException or IOException or TaskCanceledException)
        {
            throw new LauncherException($"cannot download {url}: {error.Message}");
        }
    }

    private static void Verify(string archive, string sums)
    {
        var fileName = Path.GetFileName(archive);
        string? expected = null;
        foreach (var line in sums.Split('\n'))
        {
            var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 2 && parts[1].TrimStart('*') == fileName) expected = parts[0].ToLowerInvariant();
        }
        if (expected is null) throw new LauncherException($"{fileName} is not in the release's SHA256SUMS");
        using var stream = File.OpenRead(archive);
        var actual = Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
        if (actual != expected) throw new LauncherException($"checksum mismatch for {fileName}");
    }

    private static void ExtractZip(string archive, string into, string name)
    {
        using var zip = ZipFile.OpenRead(archive);
        foreach (var entry in zip.Entries) Check(entry.FullName, name);
        zip.ExtractToDirectory(into);
    }

    private static async Task ExtractTarGz(string archive, string into, string name)
    {
        await using var file = File.OpenRead(archive);
        await using var gzip = new GZipStream(file, CompressionMode.Decompress);
        using var reader = new TarReader(gzip);
        while (await reader.GetNextEntryAsync() is { } entry)
        {
            Check(entry.Name, name);
            var path = Path.Combine(into, entry.Name.Replace('/', Path.DirectorySeparatorChar));
            switch (entry.EntryType)
            {
                case TarEntryType.Directory:
                    Directory.CreateDirectory(path);
                    break;
                case TarEntryType.RegularFile or TarEntryType.V7RegularFile:
                    Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                    await entry.ExtractToFileAsync(path, overwrite: false);
                    if (!OperatingSystem.IsWindows())
                        File.SetUnixFileMode(path, entry.Mode & (UnixFileMode)0b111_101_101); // rwxr-xr-x at most
                    break;
                // Metadata entries; TarReader applies long names and pax paths itself.
                case TarEntryType.ExtendedAttributes or TarEntryType.GlobalExtendedAttributes:
                    break;
                default:
                    throw new LauncherException($"unexpected entry in {Path.GetFileName(archive)}: {entry.Name}");
            }
        }
    }

    /// <summary>Refuses any path outside the archive's top directory.</summary>
    private static void Check(string member, string name)
    {
        var parts = member.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (member.StartsWith('/') || member.Contains(':') || parts.Length == 0 || parts[0] != name || parts.Contains(".."))
            throw new LauncherException($"unexpected path in the archive: {member}");
    }
}

/// <summary>Something the person running archtrail can fix: the message says what.</summary>
public sealed class LauncherException(string message) : Exception(message);
