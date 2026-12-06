#!/usr/bin/env python3
"""Check source metadata, and optionally an actual archived iOS app before upload."""
import json
import plistlib
import re
import sys
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
# Xcode Cloud archives disable automatic resolution: local cache is not sufficient.
resolved_path = 'ios/Synca/Synca.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved'
tracked = subprocess.run(['git', 'ls-files', '--error-unmatch', resolved_path], cwd=root, capture_output=True)
assert tracked.returncode == 0, 'Swift package lockfile must be committed for Xcode Cloud'
resolved = json.loads((root / resolved_path).read_text())
pins = {pin['identity']: pin for pin in resolved['pins']}
assert 'sentry-cocoa' in pins, 'Sentry dependency missing from lockfile'
assert re.fullmatch(r'[0-9a-f]{40}', pins['sentry-cocoa']['state']['revision']), 'Invalid Sentry revision'
version = json.loads((root / 'desktop/app/package.json').read_text())['version']
desktop_project = (root / 'desktop/SyncaElectronTF.xcodeproj/project.pbxproj').read_text()
assert set(re.findall(r'MARKETING_VERSION = ([\d.]+);', desktop_project)) == {version}, 'Mac archive version differs from release'
assert json.loads((root / 'desktop/package.json').read_text())['version'] == version, 'Desktop tooling version differs from release'
lock = json.loads((root / 'desktop/package-lock.json').read_text())
assert lock['version'] == version and lock['packages']['']['version'] == version, 'Desktop lockfile version differs from release'
spec = (root / 'ios/Synca/project.yml').read_text()
project = (root / 'ios/Synca/Synca.xcodeproj/project.pbxproj').read_text()
assert pins['sentry-cocoa']['state']['version'] == re.search(r'repositoryURL = "https://github.com/getsentry/sentry-cocoa";.*?version = ([\d.]+);', project, re.S).group(1), 'Sentry pin differs from Xcode project'
assert re.search(r'MARKETING_VERSION:\s*' + re.escape(version) + r'\s', spec), 'Native release version differs from desktop'
assert set(re.findall(r'MARKETING_VERSION = ([\d.]+);', project)) == {version}, 'Generated project version differs from release'
assert 'UILaunchScreen: {}' in spec, 'XcodeGen must preserve the storyboard-free launch screen'
paths = [root / 'ios/Synca/iOS/Info.plist']
if len(sys.argv) > 1:
    paths.append(Path(sys.argv[1]) / 'Info.plist')
for path in paths:
    info = plistlib.loads(path.read_bytes())
    assert isinstance(info.get('UILaunchScreen'), dict), f'{path}: missing UILaunchScreen (ASC 90476)'
    assert 'UILaunchStoryboardName' not in info, f'{path}: obsolete storyboard reference'
    assert info.get('UIRequiresFullScreen') is False, f'{path}: iPad multitasking disabled'
    assert len(set(info.get('UISupportedInterfaceOrientations~ipad', []))) == 4, f'{path}: incomplete iPad orientations'
    if path != paths[0]:
        assert info['CFBundleShortVersionString'] == version, f'{path}: incorrect archived version'
        assert re.fullmatch(r'\d+(\.\d+){0,2}', info['CFBundleVersion']), f'{path}: invalid build number'
print(f'Release metadata verified: {version}; launch screen and iPad orientations valid')
