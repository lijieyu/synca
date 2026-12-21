#!/usr/bin/env bash
set -euo pipefail

# Upload into an immutable release, preserve live data/config, then switch code.
# Usage: scripts/deploy-release.sh [all|backend|web]
target="${1:-all}"
case "$target" in all|backend|web) ;; *) echo 'Expected all, backend or web' >&2; exit 2 ;; esac
project_root="$(cd "$(dirname "$0")/.." && pwd)"
remote_host="root@123.56.247.129"
revision="$(git -C "$project_root" rev-parse --short HEAD)"
release_id="$(date -u +%Y%m%dT%H%M%SZ)-${revision}-$$"
release_path="/opt/synca/releases/${release_id}"

source "$project_root/scripts/diagnostics/build-env.sh" production

compiled="$(mktemp -d)"
trap 'rm -rf "$compiled"' EXIT
if [ "$target" != web ]; then npm --prefix "$project_root/backend" run build -- --outDir "$compiled/dist"; fi
if [ "$target" != backend ]; then
  npm --prefix "$project_root/web" run build
  bash "$project_root/scripts/diagnostics/upload-web-symbols.sh"
fi
ssh -o BatchMode=yes "$remote_host" "mkdir '$release_path' && mkdir -p '$release_path/backend' '$release_path/web' '$release_path/backup'"
if [ "$target" != web ]; then
  rsync -az -e 'ssh -o BatchMode=yes' "$compiled/dist" "$project_root/backend/package.json" "$project_root/backend/package-lock.json" "$remote_host:$release_path/backend/"
fi
if [ "$target" != backend ]; then
  rsync -az -e 'ssh -o BatchMode=yes' "$project_root/web/dist/" "$remote_host:$release_path/web/"
fi
rsync -az --exclude=__pycache__ -e 'ssh -o BatchMode=yes' "$project_root/scripts/release/" "$remote_host:$release_path/ops/"
# A lost SSH connection must not interrupt activation or its rollback.
ssh -o BatchMode=yes "$remote_host" "systemd-run --quiet --wait --collect --setenv=HOME=/root --setenv=PM2_HOME=/root/.pm2 --unit=synca-release-$release_id --property=StandardOutput=journal --property=StandardError=journal /usr/bin/python3 '$release_path/ops/activate.py' '$release_id' '$target' || { journalctl -u synca-release-$release_id --no-pager -n 35; exit 1; }; journalctl -u synca-release-$release_id --no-pager -n 15"
