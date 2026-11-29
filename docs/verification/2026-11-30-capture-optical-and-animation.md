# Screenshot optical center and macOS presentation animation

User rejected previous centering / jitter acceptance; arrow remains unchanged. On 2026-11-30 user selected the comparison with the reticle 4 CSS px below mathematical image-pane center. User reports desktop-wide zoom/reveal sensation even with all windows minimized.

## Changes
- 430698d: optical center (60,53) inside 120×98 image area. CSS shared offset moves sampling, grid, white target and horizontal crosshair together. Vertical line retains full image-area coverage. Coordinate footer remains separate and complete lens remains square.
- 03ae2b8: disable AppKit automatic animation on capture panels only, through public NSWindow.animationBehavior=None. Node-API 8 bridge, universal arm64/x86_64, compiled by both Mac packaging paths. No extra renderer or network permissions. No app-wide animation preference changes.
- Handle bridge/overlay initialization failure through existing error report; destroy the unusable window instead of silently ignoring the error.

## Diagnosis evidence
- Temporary installed tracing (no content/credentials) showed unchanged workspace / overlay bounds and no app-activate / restore-main event during measured capture start/cancel. This does not prove every user context follows identical events; no speculative activation guard was added.
- Separate actual Electron NSPanel comparison: default show 31 ms, hide 275 ms; animationBehavior=None show 21 ms, hide 6 ms. Native readback changed 0→2 (None). This isolates an actual AppKit orderOut animation matching the reported whole-desktop effect, rather than a selection geometry change.
- Apple documents this property as controlling orderFront/orderOut automatic animations: https://developer.apple.com/documentation/appkit/nswindow/animationbehavior-swift.property?language=objc
- Electron native handle is NSView*: https://www.electronjs.org/docs/latest/api/browser-window#wingetnativewindowhandle

## Verification
- Desktop suite before final initialization-error test: 64/64 passed. Affected capture suite after regression test/fix: 9/9 passed (new regression was observed failing first).
- capture-ux.browser.mjs: macOS/Windows fixture × DPR 1/1.25/2 passed, including exact source pixel readback at corrected reticle, complete 98px vertical line, square lens, resize and export dimensions.
- capture.smoke.mjs: actual Mac Electron native bridge readback, first presentation and pooled reuse; copy retry, system clipboard PNG readback, save/cancel/failure, double-click completion, Dock preservation all passed. Native configuration test failed before integration and passed after.
- Code review caught initialization-error reporting gap; fixed with failing-first regression test.
- Final signed /Applications/Synca.app replaced and launched, version 1.2.1 (109), localRevision 03ae2b8. Deep strict code signature + bridge signature verified; universal architectures verified.
- Installed ASAR SHA256 e49e4850ba072493b83960831a01124a9fb42f89b0d0e11de62ee8fa466343d0 matches staged artifact.
- Final installed app menu Capture Screen displayed overlay successfully; Esc returned to workspace; account and 18 pending records still visible. lsof confirmed the running app actually loaded Resources/native/synca-capture-window.node and the new ASAR. Temporary diagnostic code is absent from final package.

## Evidence and remaining acceptance
Visual artifacts: /Users/haer/Documents/ChatGPT/Synca/artifacts/2026-11-30-capture-investigation/fixed/

Installed-app start/cancel validates real signed loading, not frame-by-frame proof of every desktop/fullscreen animation. User should verify their original desktop-only and other-foreground-app cases with Option-Q, Esc, Done and double-click. Windows renderer fixture passed; no Windows VM installation or physical Windows regression performed this turn. No arrow changes, Web Preview deployment or TF release in this scope.
