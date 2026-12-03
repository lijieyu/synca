#!/bin/bash
set -euo pipefail
# Xcode Cloud exports CI_ARCHIVE_PATH only for archive actions.
[ -n "${CI_ARCHIVE_PATH:-}" ] || exit 0
: "${SENTRY_AUTH_TOKEN:?Sentry build token required for native archive symbols}"
: "${CI_PRIMARY_REPOSITORY_PATH:?}"
case "$(uname -m)" in
 arm64) arch=arm64; checksum=d5c37f04d4006741574730871148839f254f3b3940f5afd70f7d1e70970c90e3 ;;
 x86_64) arch=x64; checksum=7b6211bdb2a90834422f0243274ff1ca5deee309ca12a21329edcf1f775f8113 ;;
 *) exit 1 ;;
esac
private_dir=$(mktemp -d)
trap 'rm -rf "$private_dir"' EXIT
umask 077
curl -fsSL --proto '=https' --max-time 240 "https://nodejs.org/dist/v25.6.1/node-v25.6.1-darwin-$arch.tar.xz" -o "$private_dir/node.tar.xz"
printf '%s  %s\n' "$checksum" "$private_dir/node.tar.xz" | shasum -a 256 -c -
mkdir "$private_dir/node"
tar -xJf "$private_dir/node.tar.xz" -C "$private_dir/node" --strip-components 1
export PATH="$private_dir/node/bin:$PATH"
cd "$CI_PRIMARY_REPOSITORY_PATH"
npm ci --prefix web --ignore-scripts --no-audit --no-fund
node scripts/diagnostics/upload-symbols.mjs native "$CI_ARCHIVE_PATH/dSYMs"
