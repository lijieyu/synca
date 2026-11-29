# Shortcut settings polish and desktop TF integration

## Delivered behavior

- Settings show only editable application and screenshot actions. Removed the
  close/hide reference rows, local-device explanation and per-row restore icons.
  One borderless “恢复默认” action appears beside the section title only after a
  customization. It restores both app and screenshot bindings together.
- A blocked screenshot default or failed preference write leaves both groups
  unchanged. The coordinator stages both files and the native registration before
  committing; failures roll back files, menu and registration. This is coordinated
  rollback of caught errors, not a crash-proof multi-file transaction.
- Shortcut protection now matches specific combinations instead of blocking all
  variants of a letter. Cmd+Shift+L, Ctrl+Shift+Q, Ctrl+Alt+K and F2 are accepted.
  Browser-only reservations were removed from the desktop policy. Existing
  defaults, duplicate detection, screenshot conflicts, IME/AltGraph and repeat
  handling remain. Actual note formatting shortcuts (inline code, strike,
  blockquote, lists, headings and code blocks) remain protected precisely.
- Still protected: core copy/paste/edit/save combinations, native window close /
  hide / quit / switching, input-source switching, platform screen-lock/capture
  keys, and actual Electron zoom/fullscreen actions. Windows-logo combinations
  remain OS-owned. “System” feedback now identifies system or window actions;
  it no longer implies that every product-level protection is an OS prohibition.
- Windows overlay placement uses the system taskbar API; the badge artwork is
  drawn by Synca. Visible glyph bounds, including the complete 99+ group, now
  determine centering instead of the font line box.

Reference: [Apple keyboard shortcuts](https://support.apple.com/en-us/102650),
[Windows keyboard shortcuts](https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows),
[Windows MOD_WIN reservation](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey).

## Verification

- Changed-scope integration: 47 tests passed across native shortcut coordination,
  screenshot IPC, badge lifecycle, shortcut policy and existing Web dispatch.
  Includes failed writes/renames, registration collision, both directions of
  cross-category conflicts, default aliases and trusted IPC.
- Six browser UI checks and TypeScript / production Electron renderer build
  passed. Light/dark, normal/minimum window sizes and English reviewed.
- Isolated real Mac Electron: Cmd+Shift+L recording, immediate native/menu dispatch,
  restart persistence, Cmd+C rejection, IME/repeat suppression. A real OS capture
  registration conflict preserves both custom settings; releasing it permits a
  single complete reset. No installed-user preferences were changed.
- Native Windows ARM64 and emulated x64 renderer: 49 count/DPI cases each passed,
  including visible center error at most 0.5 physical pixels; both addons compile.
  See [badge evidence](2026-11-30-windows-badge-dpi.md).
- Added the native shortcut regression suite to both existing Apple preparation
  and Windows distribution CI gates. Reused unaffected validation documented in
  [desktop acceptance](2026-11-30-desktop-acceptance-fixes.md).

## Device acceptance for this TF

1. Settings → General: change a shortcut and restart; it should remain effective.
   Only the section-level reset appears. Restore defaults and verify screenshot
   returns to Option+Q on Mac / Ctrl+Shift+A on Windows.
2. MacBook: invoke capture repeatedly and after relaunch. Check permission feedback
   and responsiveness, then draw annotations while confirming the toolbar stays
   visible. Exact MacBook OS/permission state still needs physical-device testing.
3. About: compare the build with the installed TestFlight build; runtime now reads
   the final bundle identity instead of stale pre-distribution metadata.
4. Windows: inspect taskbar count centering/clarity, including two-digit counts.

TF submission means the normal dev → main PR and automatic packaging, not a
claim that a new build has already arrived in TestFlight. Windows MSVC build and
actual x64 Electron checks run in the existing Windows Runner. No production Web
deployment or replacement of installed applications is included in this follow-up.
