#!/usr/bin/env python3
"""One read-only check for actual Xcode Cloud archive runs on an exact commit.

No polling, credentials, build triggers, or TestFlight availability claims.
Example: python3 scripts/check-tf-receipt.py <merge-sha> --platform ios macos
"""
import argparse
import json
import re
import subprocess
import sys

CHECKS = {
    'ios': 'Synca | Build for Release | Archive - iOS',
    'macos': 'Synca | Synca Electron Mac Internal | Archive - macOS',
}


def assess(sha, platforms, runs):
    result = []
    for platform in platforms:
        matches = [r for r in runs if r.get('name') == CHECKS[platform]
                   and r.get('head_sha') == sha and r.get('app', {}).get('slug') == 'xcode-cloud']
        if not matches:
            result.append({'platform': platform, 'state': 'missing'})
            continue
        latest = max(matches, key=lambda r: r['id'])
        state = latest['status']
        if state == 'completed':
            state = 'archive_succeeded' if latest.get('conclusion') == 'success' else 'failed'
        result.append({'platform': platform, 'state': state, 'conclusion': latest.get('conclusion'),
                       'url': latest.get('details_url')})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sha', help='Full 40-character merge commit SHA')
    parser.add_argument('--platform', nargs='+', choices=CHECKS, required=True)
    parser.add_argument('--require-archive-success', action='store_true')
    args = parser.parse_args()
    if not re.fullmatch('[0-9a-f]{40}', args.sha):
        parser.error('Use the exact full commit SHA; branch names are not accepted')
    endpoint = f'repos/lijieyu/synca/commits/{args.sha}/check-runs?per_page=100&filter=all'
    try:
        output = subprocess.run(['gh', 'api', '--paginate', '--slurp', endpoint],
                                check=True, text=True, capture_output=True, timeout=45)
        pages = json.loads(output.stdout)
        runs = [run for page in pages for run in page['check_runs']]
    except (subprocess.SubprocessError, OSError, ValueError, KeyError, TypeError):
        print('Cannot read build receipts. Check GitHub connectivity/access; no release success is inferred.', file=sys.stderr)
        return 2
    result = assess(args.sha, list(dict.fromkeys(args.platform)), runs)
    print(json.dumps({'commit': args.sha, 'builds': result,
                      'note': 'Archive checks do not prove upload, tester assignment, or TestFlight install availability.'}, indent=2))
    allowed = {'archive_succeeded'} if args.require_archive_success else {'queued', 'in_progress', 'archive_succeeded'}
    return 0 if all(r['state'] in allowed for r in result) else 1


if __name__ == '__main__':
    sys.exit(main())
