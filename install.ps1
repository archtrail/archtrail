# Installs archtrail from GitHub Releases, with the Node.js it runs on: nothing else needed.
#
#   irm https://raw.githubusercontent.com/archtrail/archtrail/main/install.ps1 | iex
#
# Environment:
#   ARCHTRAIL_VERSION  version to install, e.g. 0.2.0 (default: the latest release)
#   ARCHTRAIL_HOME     where to install (default: %LOCALAPPDATA%\archtrail)
#   ARCHTRAIL_DOWNLOAD_URL  a mirror holding the release files (needs ARCHTRAIL_VERSION)
#   ARCHTRAIL_NO_PATH  set to 1 to leave the user's PATH alone

$ErrorActionPreference = 'Stop'
$repo = 'archtrail/archtrail'
$installHome = if ($env:ARCHTRAIL_HOME) { $env:ARCHTRAIL_HOME } else { Join-Path $env:LOCALAPPDATA 'archtrail' }

if (-not [Environment]::Is64BitOperatingSystem) { throw 'archtrail needs 64-bit Windows.' }

if ($env:ARCHTRAIL_VERSION) {
  $version = $env:ARCHTRAIL_VERSION.TrimStart('v')
} else {
  $latest = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest"
  $version = $latest.tag_name.TrimStart('v')
}
$base = if ($env:ARCHTRAIL_DOWNLOAD_URL -and $env:ARCHTRAIL_VERSION) {
  $env:ARCHTRAIL_DOWNLOAD_URL.TrimEnd('/')
} else {
  "https://github.com/$repo/releases/download/v$version"
}
$name = "archtrail-$version-win-x64"

$tmp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Write-Host "Downloading $name"
  $zip = Join-Path $tmp "$name.zip"
  Invoke-WebRequest -UseBasicParsing "$base/$name.zip" -OutFile $zip
  # Saved to a file: release assets are served as binary, so .Content would be bytes.
  $sumsFile = Join-Path $tmp 'SHA256SUMS'
  Invoke-WebRequest -UseBasicParsing "$base/SHA256SUMS" -OutFile $sumsFile
  $line = Get-Content $sumsFile | Where-Object { $_ -match " $([regex]::Escape($name))\.zip$" }
  $expected = "$line" -replace ' .*', ''
  $actual = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower()
  if (-not $expected -or $expected -ne $actual) { throw "Checksum mismatch for $name.zip" }

  New-Item -ItemType Directory -Force -Path $installHome | Out-Null
  $target = Join-Path $installHome $name
  if (Test-Path $target) { Remove-Item -Recurse -Force $target }
  Expand-Archive -Path $zip -DestinationPath $installHome
} finally {
  Remove-Item -Recurse -Force $tmp
}

$bin = Join-Path $target 'bin'
Write-Host "Installed archtrail $($version): $bin\archtrail.cmd"
if ($env:ARCHTRAIL_NO_PATH -ne '1') {
  # Replace any earlier archtrail version on the user's PATH.
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $entries = @($userPath -split ';' | Where-Object { $_ -and $_ -notlike "$installHome\archtrail-*" })
  [Environment]::SetEnvironmentVariable('Path', (($entries + $bin) -join ';'), 'User')
  Write-Host 'Open a new terminal to run it as `archtrail`.'
}
