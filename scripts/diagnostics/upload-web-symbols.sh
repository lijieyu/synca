#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd "$(dirname "$0")/../.." && pwd)"
revision="$(git -C "$project_root" rev-parse --short HEAD)"
archive="${SYNCA_DIAGNOSTICS_ARCHIVE:-$HOME/.local/share/synca/diagnostics}"
private_env="$HOME/.config/synca/sentry-build.env"
if [ -n "${SENTRY_AUTH_TOKEN:-}" ]; then
  node "$project_root/scripts/diagnostics/upload-symbols.mjs" javascript "$archive" "synca@$revision" web
elif [ -f "$private_env" ]; then
  node --env-file="$private_env" "$project_root/scripts/diagnostics/upload-symbols.mjs" javascript "$archive" "synca@$revision" web
else
  echo 'Sentry build credential is missing; refusing to deploy without matching symbols.' >&2
  exit 1
fi
