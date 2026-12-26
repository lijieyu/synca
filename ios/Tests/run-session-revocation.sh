#!/bin/bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/synca-logout.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
xcrun swiftc -swift-version 6 -module-cache-path "$tmp/module-cache" \
  "$root/Synca/Shared/Core/SessionRevocations.swift" "$root/Tests/SessionRevocationTests.swift" -o "$tmp/test"
"$tmp/test"
