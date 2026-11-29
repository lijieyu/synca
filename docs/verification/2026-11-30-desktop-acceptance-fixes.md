# Desktop acceptance fixes — 2026-11-30

Scope: existing 1.2.1 `dev`; local commits only. No production deployment,
installed-app replacement, TestFlight submission, or user-data migration.

## Changes

- Screenshot annotation controls stay visible and retain their position during
  rectangle, arrow and mosaic drawing. Initial region selection still has no
  annotation toolbar until there is a selection.
- Windows taskbar overlays are drawn in-process at the window's actual DPI,
  avoiding Electron's fixed 16-pixel resampling. Counts, clearing and fallback
  were exercised in the existing Windows 11 VM at 200% scale.
- Mac About reads the distributed bundle's actual version/build. The inspected
  Mini installation has plist build 116 and stale JSON build 89; the old runtime
  trusted the latter. This is evidence for the Mini package, not a direct
  inspection of the user's MacBook.
- Desktop shortcut settings support recording, immediate dispatch, persistence,
  conflict feedback and restoring defaults. Mac screenshot default is Option+Q;
  Windows keeps Ctrl+Shift+A. Saved custom choices are preserved; there is no
  automatic replacement with an unrelated shortcut. Startup conflicts do not
  silently clear saved app settings or let a global capture key override them.
- Mac 14+ screenshot preparation uses same-process ScreenCaptureKit and
  background PNG encoding. Only a real native user-declined error opens the
  recording-permission guidance. Other failures remain capture failures.
  macOS 13 first obtains live shareable content, then uses the legacy capturer;
  a permission error never triggers a compatibility fallback.

## Integration verification

- Desktop unit/contract suite: 81 passed at integration verification, including
  native-frame routing, rejected permissions, macOS 13 fallback ordering, trusted
  overlay readiness, shortcut-recorder consumption and saved-binding conflicts.
- Real Mac Electron capture smoke passed selection, annotation, cancel, copy
  retry, system clipboard PNG readback, save/cancel/failure, directory persistence,
  double-click completion, pooled overlays and unchanged Dock visibility. This
  smoke uses synthetic frames; actual native frame capture is verified separately.
- Complete Mac local-preview package and strict deep ad-hoc signature verification
  passed. This is a local packaging check, not a TestFlight sandbox installation.
- The final packaged native addon captured 3840×2160 three times in 193/121/119 ms
  with a continuously responsive JS event loop. Its independent display-mode
  baseline catches the initially found 1920×1080 logical/backing-pixel mismatch.
- Windows native renderer: 42 count/DPI combinations passed. ARM64 and x64 addons
  compiled; real ARM64 Electron applied 1/16/99/99+, cleared the badge, rejected
  invalid handles and used no legacy fallback. Actual x64/MSVC runtime validation
  is wired into the existing Windows Runner but has not been dispatched.
- Shortcut UI/dispatch and version metadata evidence are in the linked records.
- Isolated real Windows Electron verified all four native shortcut actions and
  menu single dispatch, recording/IME/repeat suppression, actual OS global-key
  conflicts preserving the prior choice, restart persistence and Windows-default
  restoration. Evidence: `acceptance/windows-shortcuts-20261130/results.json`
  under the user's Synca documents directory.

## Related evidence

- [Custom shortcuts](2026-11-30-desktop-custom-shortcuts.md)
- [Distributed Mac build identity](2026-11-30-mac-distributed-build-identity.md)
- [Native Mac capture](2026-11-30-mac-native-capture.md)
- [Windows taskbar badge](2026-11-30-windows-badge-dpi.md)
- Screenshots: `/Users/haer/Documents/ChatGPT/Synca/artifacts/2026-11-30-desktop-fixes/`

## Device acceptance

1. Settings → General: change a shortcut, exercise it, restart and exercise it
   again; restore default. A conflict must leave the previous choice usable.
2. Mac screenshot default Option+Q: draw rectangle/arrow/mosaic while holding the
   pointer down; controls remain visible. Copy/save dimensions retain Retina
   detail and the screenshot desktop must not animate on entry/exit.
3. About: compare the displayed build with the installed TestFlight build.
4. MacBook: after granting screen recording, invoke repeatedly and after relaunch;
   verify no incorrect permission prompt or rainbow wait cursor. Its exact
   previous machine state was not inspected. New signed TestFlight behavior and
   macOS 13/multi-monitor operation remain device-specific acceptance boundaries.
5. Windows: inspect taskbar numerals at the current scaling setting, then change
   and restore a shortcut in Settings → General; confirm it still works after
   relaunch. Do not change display settings merely to repeat the automated checks.
