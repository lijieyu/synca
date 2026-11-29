#!/bin/bash
set -euo pipefail
plist="${1:?Expected archive-stage bundle Info.plist}"
resources="${2:?Expected bundle Resources directory}"
# Snapshot the Xcode-processed archive plist before signing. Apple distribution
# can renumber it later; the runtime reads the installed plist ahead of this stamp.
app_version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")
build_number=$(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' "$plist")
[[ "$app_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ "$build_number" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]]
printf '{"version":"%s","build":"%s"}\n' "$app_version" "$build_number" > "$resources/build-info.json"
