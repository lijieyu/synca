#!/bin/bash
set -euo pipefail
project_root="$(cd "$(dirname "$0")/../.." && pwd)"
test_directory="$(mktemp -d "${TMPDIR:-/tmp}/synca-library-category-tests.XXXXXX")"
trap 'rm -rf "$test_directory"' EXIT
xcrun swiftc -module-cache-path "$test_directory/module-cache" \
  "$project_root/ios/Synca/Shared/Core/SettingsManager.swift" \
  "$project_root/ios/Tests/LibraryCategoryPreferenceTests.swift" \
  -o "$test_directory/library-category-tests"
"$test_directory/library-category-tests"
