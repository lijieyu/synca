# Windows taskbar badge DPI correction

The old Windows path reused a 32 px PNG for both the tray and taskbar overlay.
Electron 45.3.2 `TaskbarHost::SetOverlayIcon` always resamples that image to
16 physical pixels before passing it to Windows. Adding higher-resolution PNGs
alone therefore cannot fix the enlarged taskbar badge.

- Electron source: https://github.com/electron/electron/blob/v45.3.2/shell/browser/ui/win/taskbar_host.cc#L175
- Windows API contract: https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-itaskbarlist3-setoverlayicon

The new same-process N-API bridge renders Segoe UI numerals using GDI+ at the
window's actual DPI and calls `ITaskbarList3::SetOverlayIcon` directly. At
100/125/150/175/200/250/300% it supplies 16/20/24/28/32/40/48 physical pixels.
Counts above 99 display `99+`; the plus uses aligned physical strokes to remain
visible even at 100%. DPI changes and Explorer taskbar recreation reapply the
latest count. A failed native call retains the existing Electron fallback.
Mac Dock and Windows tray behavior remain unchanged.

## Verified locally

- `node --test *.test.cjs` in `desktop`: 81 passed at this verification point,
  including the Windows badge lifecycle and all Mac Dock restoration tests.
- ARM64 and x64 addons cross-compiled with warnings treated as errors using
  official LLVM-MinGW 20261117 (archive SHA-256
  `98d340bbb8d46b09ad6886ffba88bd9d5415e131c316de48e6bd7647377446aa`).
- The shared production GDI+ renderer ran in the existing Windows 11 VM as
  native ARM64 and emulated x64 executables: 42 combinations each passed,
  including clear pixels for zero and
  a solid visible `+` at every scale. The latter test first failed and then
  passed after correcting low-DPI antialiasing of the plus.
- A separate Electron 45.3.2 ARM64 test app, with its own temporary profile and
  app identity, ran on the current Windows desktop at **200% scale**. Native
  overlays for 1, 16, 99, 99+ and zero all returned success; malformed and
  foreign handles were rejected; the production wrapper never fell back.
- Taskbar screenshot visually confirmed a crisp `16`. The user's running
  application, settings, account and display scale were not modified.

Evidence directory:
`/Users/haer/Documents/ChatGPT/Synca/acceptance/windows-badge-20261130`
contains `native-runtime.json`, `vm-taskbar.png`, and the 42 renderer PNGs.

The normal Windows Runner build now compiles the addon with MSVC, runs the
native renderer tests, and runs `windows-badge.smoke.mjs` in Electron. This
workflow was added but not dispatched, because this task does not push or
deploy. Local compilation used LLVM-MinGW; an actual x64 runtime and MSVC
execution remain CI checks. Live OS scaling changes and an Explorer restart
were not forced on the user's desktop; reapplication is covered by JS tests.

## Follow-up: visible numeral centering

The original line-box alignment placed two-digit ink (for example `16` and
`99`) 2 physical pixels below the circle center at 200% scale. The renderer now
uses `GraphicsPath` glyph bounds, includes the plus in the combined `99+`
bounds, and centers that visible outline. GDI+ samples at physical pixel centers;
the plus retains pixel-aligned strokes. No fixed vertical correction is used.

The new regression first failed against the old renderer. Both native ARM64
and emulated x64 executables now pass 49 cases each, including 0/1/8/16/23/99/99+
at 100/125/150/175/200/250/300% DPI. Visible ink centers are within half a physical
pixel on both axes. The installed user application was not replaced for this
follow-up. MSVC uses the same committed source and remains a Windows Runner
build check.

Measurements and the requested 100/125/150/200% contact sheet are in
`/Users/haer/Documents/ChatGPT/Synca/acceptance/windows-badge-centering-20261130/`:
`ink-centering.json` and `centered-badges-contact-sheet.png`.

## Follow-up: optical alignment of the single 1

Only `count == 1` receives a 0.5 logical-pixel leftward correction. Its Segoe UI
outline is asymmetric: although the bounds were centered, stroke weight was
0.648/0.765/0.917/1.204 physical pixels to the right at 100/125/150/200%.
The correction reduces those offsets to 0.112/0.124/0.136/0.204 pixels. Font size,
color and vertical placement are unchanged. This is an explicit optical
exception to the bounding-box alignment checked above.

The stroke-weight regression failed before the change and passes afterwards.
All 49 native renders pass; the seven single-1 vertical ink bounds are unchanged,
and all 42 images for other counts are pixel-identical to the prior renderer.
The installed user app was not changed. Actual Windows GDI+ before/after PNGs,
measurements and the 100/125/150/200% comparison are preserved in
`/Users/haer/Documents/ChatGPT/Synca/acceptance/windows-badge-one-optical-20261130/`:
`before/`, `after/`, `pixel-comparison.json`, `one-before-after.png`.
