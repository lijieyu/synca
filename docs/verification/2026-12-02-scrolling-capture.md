# Desktop scrolling capture — implementation and verification

Baseline: annotated tag `v1.2.1-pre`, pointing to `0da19c427bfe8a0a8debd9da001473e9b5c4f18e`. Feature developed on existing `dev`; installed apps, production Web and TestFlight were not changed.

## Implemented

- Existing screenshot shortcut/selection → long screenshot toolbar icon (unannotated region).
- Automatic downward scrolling, pause/resume, physical wheel takeover, finish, cancel.
- Bounded worker-based pixel stitching (40 million pixels / 60,000 rows); ambiguous matches, changing content and stationary pages pause conservatively. No automatic claim that the bottom has been reached.
- Neutral light/dark controls and preview, English/Simplified/Traditional Chinese. PNG copy/save uses existing screenshot save-directory preferences; failed save retains preview.
- Original target/foreground/cursor window guards. Ignore Dock's non-interactive full-display overlay on Mac. Native helpers exclude injected wheel events from manual takeover. Native command requests are serialized.
- Closing/crashing/unresponsive controls stop the session and terminate native helper/worker. No network/upload or persistent capture cache.

## Confirmed evidence

- 38 affected Node tests pass: existing screenshot geometry/permissions/export/preferences plus new stitching, serial input, pause/finish/manual races, animation/size bounds and fixed-footer corruption regression.
- Browser screenshot-toolbar regression: macOS/Windows at 1×, 1.25×, 2× — six cases pass. Existing tools remain visible while annotating; nine icon buttons including scrolling capture.
- Electron smoke (`desktop/scroll-capture.smoke.mjs`): ASAR-packaged capture code, actual Chromium-rendered document, worker/IPC/preview, synthetic scroll driver. Result 960 × 1960 versus contiguous reference: 30 channel values differ by one level, with no row loss/duplication. Pause, manual takeover, save failure/retry, PNG export, clipboard item contract, Escape and renderer-crash cleanup pass. Clipboard is intercepted in this test; no claim of real clipboard readback from it.
- macOS native (`desktop/scroll-native.smoke.mjs`): universal native helper/addon compile; actual native wheel moves local fixture 88 logical points, ScreenCaptureKit matching appends 176 physical rows (1000 × 800 frame → height 976). Self-injected wheel leaves HID manual counter unchanged. A second window under the pointer causes injection refusal. ScreenCaptureKit excludes an overlapping control window and reveals the unchanged underlying pixels rather than a black block. Test uses a disposable non-sandboxed Electron process.
- Windows native: x64 and ARM64 strict cross-compiles succeed. ARM64 helper executed in the existing Windows 11 VM's interactive session against `windows-scroll-input.smoke.cpp`: EDIT control advances 9 rows; injected wheel count remains zero; pointer over another window returns `ok:false, valid:false`. No installed Synca replacement.
- Ordinary screenshot Electron regression passes 19 behaviors, including real system PNG clipboard readback, native annotation export, save retry and overlay reuse (25–42 ms readiness in the injected-source fixture, not a claimed live desktop latency).
- Screenshots and exported PNG: `/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-长截图/`.

## Release/acceptance boundaries — do not mark these verified

- Actual signed Mac App Store sandbox execution is not tested. A standalone ad-hoc root-sandbox helper probe trapped in `libsecinit` before main; that probe is not equivalent to the signed MAS app and proves neither permission nor denial of event posting. Verify the shipped app identity/permission path in the next TF before release.
- Physical trackpad/mouse takeover still needs human-device acceptance. Native injected-event exclusion is checked; the renderer smoke simulates the physical counter change.
- Windows real native input is verified, but live DesktopCapturer exclusion of the control window and a full packaged MSVC-built screenshot session remain a Windows acceptance gate. x64 is compiled, not run on a separate x64 machine.
- New long capture currently requires macOS 14+ for ScreenCaptureKit window exclusion. macOS 13 retains ordinary screenshots and receives an explicit unsupported-version message for long capture.
- Sticky headers/footers or animated/repeated content are conservatively rejected; crop to the scrollable content. This first version does not remove fixed elements, stitch horizontally or edit annotations on the final long image.

## Acceptance actions

1. Select a scrollable content region, click long screenshot: it scrolls downward and grows the captured-height count.
2. Pause or physically scroll: automation stops; slowly scrolling still adds content. Resume restores automation.
3. Move onto another window or leave the selection: no wheel injection into that window.
4. Finish midway, inspect row continuity, copy or save PNG. Cancelling a save leaves the preview; a successful save remembers its directory.
5. Reach the bottom or encounter a sticky footer: stop/pause feedback, not a silently corrupted join. Cancel closes all capture controls.

## Installed MAS failure investigation (2026-12-02)

User reports immediate `Move back to the selected window to continue` after starting against a browser; no successful installed capture. Prior successes above were a non-sandboxed Electron document and Windows EDIT control, not a signed MAS-to-browser flow.

- System TCC log for installed `/Applications/Synca.app` 1.2.1 (118.1), responsible PID 7517, helper PID 7767: request `7767.36` at 01:22:40 is `kTCCServicePostEvent`, result `authValue=1, authReason=5` (denied). This is actual user-session evidence, not a fresh successful reproduction.
- Native `resume` only activates/warps to the selection when event posting is allowed. With posting denied, the pointer can remain on the toolbar outside the selection. `ScrollSession.step` previously tested `valid` first and replaced the actual permission failure with the target warning indefinitely.
- Regression added for `allowed:false, valid:false`, including recovery of manual capture once the pointer returns. Failed before the fix, passes afterwards. 18 scrolling tests and six toolbar/browser scaling cases pass.
- Replaced the long-capture toolbar glyph with rounded page outline/text strokes and an external downward arrow.
- Apple documents that posting mouse/keyboard events to another app with CGEventPost is incompatible with App Sandbox: https://developer.apple.com/library/archive/documentation/Security/Conceptual/AppSandboxDesignGuide/DesigningYourSandbox/DesigningYourSandbox.html . Current helper inherits the MAS app sandbox. Do not suggest that enabling Accessibility alone makes this MAS implementation support automatic scrolling.
- Product decision requested: Mac MAS manual scrolling with automatic stitching, Windows automatic; alternatively evaluate separate Mac distribution. The diagnostic fix does NOT make signed MAS automatic scrolling work. No replacement/TF/production release of this fix yet.
