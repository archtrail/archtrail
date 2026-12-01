#!/bin/sh
# Installs archtrail from GitHub Releases, with the Node.js it runs on: nothing else needed.
#
#   curl -fsSL https://raw.githubusercontent.com/archtrail/archtrail/main/install.sh | sh
#
# Environment:
#   ARCHTRAIL_VERSION  version to install, e.g. 0.2.0 (default: the latest release)
#   ARCHTRAIL_HOME     where to install (default: ~/.archtrail)
#   ARCHTRAIL_BIN      where to link the command (default: ~/.local/bin)
#   ARCHTRAIL_DOWNLOAD_URL  a mirror holding the release files (needs ARCHTRAIL_VERSION)
set -eu

repo="archtrail/archtrail"
home="${ARCHTRAIL_HOME:-$HOME/.archtrail}"
bin="${ARCHTRAIL_BIN:-$HOME/.local/bin}"

fail() {
  echo "archtrail install: $*" >&2
  exit 1
}

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) fail "unsupported system $(uname -s); on Windows use install.ps1" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "unsupported architecture $(uname -m)" ;;
esac

if [ -n "${ARCHTRAIL_VERSION:-}" ]; then
  version="${ARCHTRAIL_VERSION#v}"
  base="${ARCHTRAIL_DOWNLOAD_URL:-https://github.com/$repo/releases/download/v$version}"
else
  # The latest release's tag, from the redirect of /releases/latest.
  tag=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest")
  version="${tag##*/v}"
  [ -n "$version" ] && [ "$version" != "$tag" ] || fail "no release found"
  base="https://github.com/$repo/releases/download/v$version"
fi

name="archtrail-$version-$os-$arch"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading $name"
curl -fsSL -o "$tmp/$name.tar.gz" "$base/$name.tar.gz" || fail "cannot download $base/$name.tar.gz"
curl -fsSL -o "$tmp/SHA256SUMS" "$base/SHA256SUMS" || fail "cannot download the checksums"

expected=$(grep " $name.tar.gz\$" "$tmp/SHA256SUMS" | cut -d' ' -f1)
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$name.tar.gz" | cut -d' ' -f1)
else
  actual=$(shasum -a 256 "$tmp/$name.tar.gz" | cut -d' ' -f1)
fi
[ -n "$expected" ] && [ "$expected" = "$actual" ] || fail "checksum mismatch for $name.tar.gz"

mkdir -p "$home" "$bin"
tar -xzf "$tmp/$name.tar.gz" -C "$tmp"
rm -rf "$home/$name"
mv "$tmp/$name" "$home/$name"
ln -sf "$home/$name/bin/archtrail" "$bin/archtrail"

echo "Installed archtrail $version: $bin/archtrail"
case ":$PATH:" in
  *":$bin:"*) ;;
  *) echo "Add $bin to your PATH to run it as \`archtrail\`." ;;
esac
